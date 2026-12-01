import logging
import uuid
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.api.routes.listings import add_listing_stats, contacts_subquery, listing_files, views_subquery
from app.api.routes.resources import _owner_out, _remove_files, _resource_files, _resource_out
from app.core.moderation import SERIOUS_REASONS, item_removed, reports_cleared
from app.core.trash import existing
from app.core.config import settings
from app.core.pagination import paginate
from app.core.security import require_admin, require_owner
from app.core.storage import delete_public_urls
from app.db.session import get_db
from app.models.banned_email import BannedEmail
from app.models.contact_reveal import ContactReveal
from app.models.listing import Listing
from app.models.product_request import VISIBLE_FOR, ProductRequest
from app.models.report import Report
from app.models.resource import Resource
from app.models.user import User
from app.schemas.listing import ListingOut
from app.schemas.report import AdminReportOut, AdminReportsOut, ReportPersonOut, ReportStatusIn
from app.schemas.resource import ResourceOut
from app.core.timeutil import utcnow

# Admin dashboard: the owner(s) in OWNER_EMAILS plus the admins they approve.
router = APIRouter(prefix="/api/admin", tags=["admin"])

ADMIN_PAGE_SIZE = 25

# Audit trail of admin actions, in the server log (Render -> Logs; search "campusmarket.admin").
# Ids, not emails, so the log doesn't become a copy of student contact details.
audit = logging.getLogger("campusmarket.admin")


class AdminUserOut(BaseModel):
    id: str
    email: str
    name: str | None = None
    avatar_url: str | None = None
    college: str | None = None
    course: str | None = None
    year: str | None = None
    phone: str | None = None
    account_type: str
    is_admin: bool
    is_owner: bool
    verified: bool
    profile_completed: bool
    created_at: datetime | None = None
    listings: int = 0
    resources: int = 0
    suspended: bool = False
    suspended_at: datetime | None = None
    suspension_reason: str | None = None


class AdminUsersOut(BaseModel):
    items: list[AdminUserOut]
    total: int  # users matching the search (all pages)
    page: int
    page_size: int
    pages: int
    # Site-wide counts for the summary cards (not just this page or search).
    verified: int
    sellers: int
    admins: int
    suspended: int


class AdminRoleIn(BaseModel):
    is_admin: bool


class RemoveIn(BaseModel):
    # Sent to the seller in their notification, so they know what to fix next time.
    reason: str = Field(max_length=300)

    @field_validator("reason")
    @classmethod
    def needs_reason(cls, value: str) -> str:
        value = " ".join(value.split())
        if len(value) < 3:
            raise ValueError("Tell the seller why it's being removed")
        return value


class SuspendIn(BaseModel):
    # Shown to other admins in the Users table, so say which rule was broken.
    reason: str = Field(max_length=300)

    @field_validator("reason")
    @classmethod
    def needs_reason(cls, value: str) -> str:
        value = " ".join(value.split())
        if len(value) < 3:
            raise ValueError("Say why the account is being suspended")
        return value


class AdminListingsOut(BaseModel):
    items: list[ListingOut]
    total: int
    page: int
    page_size: int
    pages: int
    available: int  # site-wide


class AdminResourcesOut(BaseModel):
    items: list[ResourceOut]
    total: int
    page: int
    page_size: int
    pages: int
    open: int  # site-wide, status "available"


def _counts(db: Session, model) -> dict:
    return dict(db.query(model.owner_id, func.count(model.id)).filter(model.deleted_at.is_(None)).group_by(model.owner_id).all())


def _user_out(u: User, listings: dict, resources: dict) -> AdminUserOut:
    return AdminUserOut(
        id=str(u.id),
        email=u.email,
        name=u.name,
        avatar_url=u.avatar_url,
        college=u.college,
        course=u.course,
        year=u.year,
        phone=u.phone,
        account_type=u.account_type,
        is_admin=u.is_admin,
        is_owner=u.is_owner,
        verified=bool(u.verified),
        profile_completed=bool(u.profile_completed),
        created_at=u.created_at,
        listings=listings.get(u.id, 0),
        resources=resources.get(u.id, 0),
        suspended=bool(u.suspended_at),
        suspended_at=u.suspended_at,
        suspension_reason=u.suspension_reason,
    )


def _target_user(db: Session, user_id: str) -> User:
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="User not found")
    target = db.query(User).filter(User.id == uid).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    return target


@router.get("/users", response_model=AdminUsersOut)
def list_users(
    q: Optional[str] = None,
    page: int = 1,
    page_size: int = ADMIN_PAGE_SIZE,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    query = db.query(User)
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(or_(User.email.ilike(like), User.name.ilike(like)))
    users, total, page, page_size, pages = paginate(query.order_by(User.created_at.desc(), User.id), page, page_size)
    listings, resources = _counts(db, Listing), _counts(db, Resource)
    owner_emails = [e.lower() for e in settings.OWNER_EMAILS]
    return AdminUsersOut(
        items=[_user_out(u, listings, resources) for u in users],
        total=total, page=page, page_size=page_size, pages=pages,
        verified=db.query(User).filter(User.verified.is_(True)).count(),
        sellers=db.query(User).filter(User.account_type == "seller").count(),
        admins=db.query(User).filter(or_(User.role == "admin", func.lower(User.email).in_(owner_emails))).count(),
        suspended=db.query(User).filter(User.suspended_at.is_not(None)).count(),
    )


@router.patch("/users/{user_id}/admin", response_model=AdminUserOut)
def set_admin(
    user_id: str,
    payload: AdminRoleIn,
    db: Session = Depends(get_db),
    _owner: User = Depends(require_owner),
):
    """Approve or remove an admin. Owners are admins through OWNER_EMAILS and can't be changed here."""
    target = _target_user(db, user_id)
    if target.is_owner:
        raise HTTPException(status_code=400, detail="Owners are always admins")
    if payload.is_admin and not target.verified:
        raise HTTPException(status_code=400, detail="Only verified students can be made admins")
    if payload.is_admin and target.suspended_at:
        raise HTTPException(status_code=400, detail="Suspended accounts can't be made admins")
    target.role = "admin" if payload.is_admin else "student"
    db.commit()
    audit.info("owner %s %s admin rights for user %s", _owner.id, "granted" if payload.is_admin else "removed", target.id)
    db.refresh(target)
    return _user_out(target, _counts(db, Listing), _counts(db, Resource))


@router.post("/users/{user_id}/suspend", response_model=AdminUserOut)
def suspend_user(
    user_id: str,
    payload: SuspendIn,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Suspend an account for breaking the rules. Its sessions stop working at once, its
    listings, resources and requests disappear, and the email is banned from signing up,
    logging in or using Google sign-in again. Only the owner can suspend another admin."""
    target = _target_user(db, user_id)
    if target.id == admin.id:
        raise HTTPException(status_code=400, detail="You can't suspend your own account")
    if target.is_owner:
        raise HTTPException(status_code=400, detail="Owners can't be suspended")
    if target.is_admin and not admin.is_owner:
        raise HTTPException(status_code=403, detail="Only the owner can suspend an admin")
    if not target.suspended_at:
        target.suspended_at = utcnow()
    target.suspension_reason = payload.reason
    target.role = "student"  # loses admin access too
    email = target.email.strip().lower()
    ban = db.query(BannedEmail).filter(BannedEmail.email == email).first()
    if ban:
        ban.reason = payload.reason
    else:
        db.add(BannedEmail(email=email, reason=payload.reason, banned_by=admin.id))
    db.commit()
    audit.info("admin %s suspended user %s: %s", admin.id, target.id, payload.reason)
    db.refresh(target)
    return _user_out(target, _counts(db, Listing), _counts(db, Resource))


@router.post("/users/{user_id}/reinstate", response_model=AdminUserOut)
def reinstate_user(
    user_id: str,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    """Undo a suspension made by mistake: the account, its content and its email work again.
    A suspension the owner made can only be undone by an owner (as only the owner can suspend
    an admin, an admin can't undo that either)."""
    target = _target_user(db, user_id)
    ban = db.query(BannedEmail).filter(BannedEmail.email == target.email.strip().lower()).first()
    banned_by = db.get(User, ban.banned_by) if ban and ban.banned_by else None
    if banned_by and banned_by.is_owner and not _admin.is_owner:
        raise HTTPException(status_code=403, detail="The owner suspended this account; only the owner can reinstate it")
    target.suspended_at = None
    target.suspension_reason = None
    db.query(BannedEmail).filter(BannedEmail.email == target.email.strip().lower()).delete(synchronize_session=False)
    db.commit()
    audit.info("admin %s reinstated user %s", _admin.id, target.id)
    db.refresh(target)
    return _user_out(target, _counts(db, Listing), _counts(db, Resource))


@router.get("/listings", response_model=AdminListingsOut)
def list_all_listings(
    q: Optional[str] = None,
    sort: str = "newest",  # newest | views | contacts
    page: int = 1,
    page_size: int = ADMIN_PAGE_SIZE,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    """Every listing, including reserved and sold ones, with how many students viewed and
    contacted each (most viewed / most contacted first with `sort`)."""
    query = db.query(Listing).options(joinedload(Listing.owner)).filter(Listing.deleted_at.is_(None))
    if q and q.strip():
        query = query.filter(Listing.title.ilike(f"%{q.strip()}%"))
    newest = (Listing.created_at.desc(), Listing.id.desc())
    if sort in ("views", "contacts"):
        counts = views_subquery() if sort == "views" else contacts_subquery()
        query = query.outerjoin(counts, counts.c.listing_id == Listing.id).order_by(func.coalesce(counts.c.n, 0).desc(), *newest)
    else:
        query = query.order_by(*newest)
    items, total, page, page_size, pages = paginate(query, page, page_size)
    out = [ListingOut.from_orm_with_art(i, include_contact=True) for i in items]
    add_listing_stats(db, out)
    return AdminListingsOut(
        items=out,
        total=total, page=page, page_size=page_size, pages=pages,
        available=db.query(Listing).filter(Listing.status == "available", Listing.deleted_at.is_(None)).count(),
    )


@router.post("/listings/{listing_id}/remove", status_code=204)
def remove_listing(
    listing_id: int,
    payload: RemoveIn,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Moderation: remove someone's listing for good, with its photos. The seller is told why,
    and the item's open reports are resolved."""
    listing = db.query(Listing).filter(Listing.id == listing_id).first()
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found")
    photos = listing_files(listing)
    item_removed(db, owner_id=listing.owner_id, target_type="listing", target_id=listing.id,
                 title=listing.title, reason=payload.reason, admin=admin)
    owner_id = listing.owner_id
    db.delete(listing)
    db.commit()
    audit.info("admin %s removed listing %s (owner %s): %s", admin.id, listing_id, owner_id, payload.reason)
    delete_public_urls(photos)


@router.post("/resources/{resource_id}/remove", status_code=204)
def remove_resource(
    resource_id: int,
    payload: RemoveIn,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Moderation: remove someone's resource for good, with its files. The owner is told why."""
    r = db.query(Resource).filter(Resource.id == resource_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Resource not found")
    files = _resource_files(r)
    item_removed(db, owner_id=r.owner_id, target_type="resource", target_id=r.id,
                 title=r.title, reason=payload.reason, admin=admin)
    owner_id = r.owner_id
    db.delete(r)
    db.commit()
    audit.info("admin %s removed resource %s (owner %s): %s", admin.id, resource_id, owner_id, payload.reason)
    _remove_files(files)


@router.get("/resources", response_model=AdminResourcesOut)
def list_all_resources(
    request: Request,
    q: Optional[str] = None,
    page: int = 1,
    page_size: int = ADMIN_PAGE_SIZE,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    """Every resource, including closed ones, with the owner's contact details.
    Deleting one uses the normal DELETE /api/resources/{id}, which already allows admins."""
    query = db.query(Resource).options(joinedload(Resource.owner)).filter(Resource.deleted_at.is_(None))
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(or_(Resource.title.ilike(like), Resource.subject.ilike(like)))
    rows, total, page, page_size, pages = paginate(query.order_by(Resource.created_at.desc(), Resource.id.desc()), page, page_size)
    items = []
    for r in rows:
        out = _resource_out(r, request)
        out.owner = _owner_out(r.owner, with_contact=True)
        items.append(out)
    return AdminResourcesOut(
        items=items, total=total, page=page, page_size=page_size, pages=pages,
        open=db.query(Resource).filter(Resource.status == "available", Resource.deleted_at.is_(None)).count(),
    )


class AdminRequesterOut(BaseModel):
    id: str
    name: str
    email: str
    suspended: bool = False


class AdminRequestOut(BaseModel):
    id: int
    product: str
    description: str | None = None
    created_at: datetime
    status: str  # open | found | expired (older than VISIBLE_FOR: sellers no longer see it)
    found_at: datetime | None = None
    requester: AdminRequesterOut
    contacts: int = 0  # different sellers who tapped Reply (never who)


class AdminRequestsOut(BaseModel):
    items: list[AdminRequestOut]
    total: int  # requests matching the search and filter (all pages)
    page: int
    page_size: int
    pages: int
    # Site-wide counts for the summary cards.
    all: int
    open: int
    found: int
    replied: int  # requests at least one seller replied to


def _request_contacts_subquery():
    """request_id -> how many different sellers tapped Reply on it."""
    return (
        select(ContactReveal.target_id.label("request_id"), func.count(func.distinct(ContactReveal.user_id)).label("n"))
        .where(ContactReveal.target_type == "request")
        .group_by(ContactReveal.target_id)
        .subquery()
    )


@router.get("/requests", response_model=AdminRequestsOut)
def list_all_requests(
    q: Optional[str] = None,
    status: Optional[str] = None,  # open | found | expired; omit for all
    sort: str = "newest",  # newest | contacts
    page: int = 1,
    page_size: int = ADMIN_PAGE_SIZE,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    """Every "Looking for" request, including found and expired ones, with who asked and how
    many different sellers replied (most replied first with `sort`)."""
    cutoff = utcnow() - VISIBLE_FOR
    is_open = and_(ProductRequest.found_at.is_(None), ProductRequest.created_at >= cutoff)
    is_expired = and_(ProductRequest.found_at.is_(None), ProductRequest.created_at < cutoff)
    contacts = _request_contacts_subquery()
    n = func.coalesce(contacts.c.n, 0)

    query = (
        db.query(ProductRequest, n)
        .options(joinedload(ProductRequest.user))
        .outerjoin(contacts, contacts.c.request_id == ProductRequest.id)
    )
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(or_(ProductRequest.product.ilike(like), ProductRequest.description.ilike(like)))
    if status == "open":
        query = query.filter(is_open)
    elif status == "found":
        query = query.filter(ProductRequest.found_at.is_not(None))
    elif status == "expired":
        query = query.filter(is_expired)
    newest = (ProductRequest.created_at.desc(), ProductRequest.id.desc())
    query = query.order_by(n.desc(), *newest) if sort == "contacts" else query.order_by(*newest)
    rows, total, page, page_size, pages = paginate(query, page, page_size)

    items = [
        AdminRequestOut(
            id=r.id,
            product=r.product,
            description=r.description,
            created_at=r.created_at,
            status="found" if r.found_at else ("open" if r.created_at >= cutoff else "expired"),
            found_at=r.found_at,
            requester=AdminRequesterOut(
                id=str(r.user.id), name=r.user.display_name, email=r.user.email, suspended=bool(r.user.suspended_at),
            ),
            contacts=count,
        )
        for r, count in rows
    ]
    return AdminRequestsOut(
        items=items, total=total, page=page, page_size=page_size, pages=pages,
        all=db.query(func.count(ProductRequest.id)).scalar(),
        open=db.query(func.count(ProductRequest.id)).filter(is_open).scalar(),
        found=db.query(func.count(ProductRequest.id)).filter(ProductRequest.found_at.is_not(None)).scalar(),
        replied=db.query(func.count(ProductRequest.id)).filter(ProductRequest.id.in_(select(contacts.c.request_id))).scalar(),
    )


def _person(u: User) -> ReportPersonOut:
    return ReportPersonOut(id=str(u.id), name=u.name or u.email.split("@")[0], email=u.email)


class ReportSummaryOut(BaseModel):
    open: int  # open reports
    serious_open: int  # open reports for a SERIOUS_REASONS reason (the seller hasn't been told yet)
    held: int  # listings + resources hidden for review after a pile-up of reports


@router.get("/reports/summary", response_model=ReportSummaryOut)
def report_summary(
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    """Three counts for the Admin badge and the pop-up on /admin, polled every minute, so they
    stay cheap. This is how admins hear about reports: in-app only, never by email."""
    open_reports = db.query(func.count(Report.id)).filter(Report.status == "open")
    return ReportSummaryOut(
        open=open_reports.scalar(),
        serious_open=open_reports.filter(Report.reason.in_(SERIOUS_REASONS)).scalar(),
        held=sum(
            db.query(func.count(model.id)).filter(model.held_at.is_not(None), existing(model)).scalar()
            for model in (Listing, Resource)
        ),
    )


def _held_ids(model):
    return select(model.id).where(model.held_at.is_not(None), model.deleted_at.is_(None))


@router.get("/reports", response_model=AdminReportsOut)
def list_reports(
    status: Optional[str] = None,  # "open" | "resolved"; omit for all
    page: int = 1,
    page_size: int = ADMIN_PAGE_SIZE,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    """Every report, newest first, with who reported what (admins only). Reports on items held
    for review come first: they're hidden from students until someone decides."""
    query = db.query(Report).options(joinedload(Report.reporter), joinedload(Report.owner))
    if status in ("open", "resolved"):
        query = query.filter(Report.status == status)
    on_held = or_(
        and_(Report.target_type == "listing", Report.target_id.in_(_held_ids(Listing))),
        and_(Report.target_type == "resource", Report.target_id.in_(_held_ids(Resource))),
    )
    held_first = case((on_held, 0), else_=1)
    rows, total, page, page_size, pages = paginate(query.order_by(held_first, Report.created_at.desc(), Report.id.desc()), page, page_size)

    per_item = dict(
        ((t, i), n)
        for t, i, n in db.query(Report.target_type, Report.target_id, func.count(Report.id))
        .group_by(Report.target_type, Report.target_id)
        .all()
    )
    targets = {}  # (type, id) -> held? for items that still exist
    for target_type, model in (("listing", Listing), ("resource", Resource)):
        ids = [r.target_id for r in rows if r.target_type == target_type]
        for id_, held_at in db.query(model.id, model.held_at).filter(model.deleted_at.is_(None), model.id.in_(ids)):
            targets[(target_type, id_)] = held_at is not None

    items = [
        AdminReportOut(
            id=r.id,
            target_type=r.target_type,
            target_id=r.target_id,
            target_title=r.target_title,
            target_exists=(r.target_type, r.target_id) in targets,
            target_held=targets.get((r.target_type, r.target_id), False),
            reason=r.reason,
            details=r.details,
            status=r.status,
            created_at=r.created_at,
            resolved_at=r.resolved_at,
            reporter=_person(r.reporter),
            owner=_person(r.owner),
            reports_on_item=per_item.get((r.target_type, r.target_id), 1),
        )
        for r in rows
    ]
    open_count = db.query(Report).filter(Report.status == "open").count()
    return AdminReportsOut(items=items, open=open_count, total=total, page=page, page_size=page_size, pages=pages)


@router.patch("/reports/{report_id}", status_code=204)
def set_report_status(
    report_id: int,
    payload: ReportStatusIn,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Resolve (no action needed) or reopen a report. Resolving the last open report on an
    item that's still up tells the seller it was reviewed and stays."""
    report = db.query(Report).filter(Report.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    resolving = report.status == "open" and payload.status == "resolved"
    report.status = payload.status
    report.resolved_at = utcnow() if payload.status == "resolved" else None
    model = Listing if report.target_type == "listing" else Resource
    if resolving and db.query(model.id).filter(model.id == report.target_id, model.deleted_at.is_(None)).first():
        reports_cleared(db, report, admin)
    db.commit()
    audit.info("admin %s set report %s to %s", admin.id, report_id, payload.status)
