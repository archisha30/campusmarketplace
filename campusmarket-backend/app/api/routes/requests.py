import logging
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.api.routes.listings import matching_listings
from app.api.routes.resources import _resource_out, matching_resources
from app.core.security import get_current_user, require_seller
from app.db.session import get_db
from app.models.product_request import VISIBLE_FOR, ProductRequest
from app.models.request_dismissal import RequestDismissal
from app.models.user import User
from app.schemas.listing import ListingOut
from app.schemas.product_request import FoundIn, ProductRequestCreate, ProductRequestCreated, ProductRequestOut
from app.core.timeutil import utcnow

router = APIRouter(prefix="/api/requests", tags=["requests"])
# Admin deletions go in the same audit log as other admin actions (ids only, no emails).
audit = logging.getLogger("campusmarket.admin")

DAILY_LIMIT = 5


@router.post("", response_model=ProductRequestCreated, status_code=201)
def create_request(
    request: Request,
    payload: ProductRequestCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if not user.verified:
        raise HTTPException(status_code=403, detail="Verify your college email first")
    since = utcnow() - timedelta(days=1)
    recent = (
        db.query(ProductRequest)
        .filter(ProductRequest.user_id == user.id, ProductRequest.created_at >= since)
        .count()
    )
    if recent >= DAILY_LIMIT:
        raise HTTPException(status_code=429, detail=f"You can post up to {DAILY_LIMIT} requests a day")

    req = ProductRequest(user_id=user.id, product=payload.product, description=payload.description)
    db.add(req)
    db.commit()
    db.refresh(req)
    out = ProductRequestOut.from_model(req, include_contact=True)  # your own request
    # Searched on what they're looking for only: the description ("need it by Friday") would
    # rule out every listing, since every word of a search has to match.
    listings = matching_listings(db, req.product, exclude_owner_id=user.id)
    resources = matching_resources(db, req.product, exclude_owner_id=user.id)
    return ProductRequestCreated(
        **out.model_dump(),
        matches=[ListingOut.from_orm_with_art(m) for m in listings],
        resource_matches=[_resource_out(r, request) for r in resources],
    )


@router.get("", response_model=list[ProductRequestOut])
def list_requests(
    db: Session = Depends(get_db),
    user: User = Depends(require_seller),
):
    """Sellers' notification feed: recent requests from other students, newest first."""
    rows = (
        db.query(ProductRequest)
        .options(joinedload(ProductRequest.user))
        .filter(
            ProductRequest.created_at >= utcnow() - VISIBLE_FOR,
            ProductRequest.found_at.is_(None),  # they already have it
            ProductRequest.user_id != user.id,
            ~ProductRequest.id.in_(  # ones this seller dismissed with the ×
                db.query(RequestDismissal.request_id).filter(RequestDismissal.user_id == user.id)
            ),
            ProductRequest.user.has(User.suspended_at.is_(None)),  # suspended students' requests disappear
        )
        .order_by(ProductRequest.created_at.desc())
        .limit(100)
        .all()
    )
    return [ProductRequestOut.from_model(r) for r in rows]


@router.get("/mine", response_model=list[ProductRequestOut])
def my_requests(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    rows = (
        db.query(ProductRequest)
        .filter(ProductRequest.user_id == user.id)
        .order_by(ProductRequest.created_at.desc())
        .all()
    )
    return [ProductRequestOut.from_model(r, include_contact=True) for r in rows]


@router.patch("/{request_id}/found", response_model=ProductRequestOut)
def set_found(
    request_id: int,
    payload: FoundIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """"Found it" (or undo): found requests leave sellers' feeds and stop matching new items."""
    req = db.query(ProductRequest).filter(ProductRequest.id == request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    if req.user_id != user.id:
        raise HTTPException(status_code=403, detail="You can only update your own requests")
    req.found_at = (req.found_at or utcnow()) if payload.found else None
    db.commit()
    db.refresh(req)
    return ProductRequestOut.from_model(req, include_contact=True)


@router.post("/{request_id}/dismiss", status_code=204)
def dismiss_request(
    request_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_seller),
):
    """Hide a request from your own feed (the × on the Seller Dashboard). Nobody else is affected."""
    if not db.query(ProductRequest.id).filter(ProductRequest.id == request_id).first():
        raise HTTPException(status_code=404, detail="Request not found")
    if not db.get(RequestDismissal, (user.id, request_id)):
        db.add(RequestDismissal(user_id=user.id, request_id=request_id))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()  # dismissed twice at once; already hidden


@router.delete("/{request_id}", status_code=204)
def delete_request(
    request_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    req = db.query(ProductRequest).filter(ProductRequest.id == request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    if req.user_id != user.id and not user.is_admin:
        raise HTTPException(status_code=403, detail="You can only delete your own requests")
    owner_id = req.user_id
    db.delete(req)
    db.commit()
    if owner_id != user.id:
        audit.info("admin %s deleted request %s (owner %s)", user.id, request_id, owner_id)
