"""Colleges people ask us to add: submitted from the Sign up page, read in Admin -> Colleges."""

import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import case
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.pagination import paginate
from app.core.ratelimit import SlidingWindowLimiter, client_ips
from app.core.security import require_admin
from app.core.timeutil import utcnow
from app.db.session import get_db
from app.models.college_request import CollegeRequest
from app.models.user import User
from app.schemas.college_request import AdminCollegeOut, AdminCollegesOut, CollegeRequestIn

router = APIRouter(prefix="/api", tags=["colleges"])

# No login here (they can't sign up yet), so limited per address. See client_ips for edge/reported.
_ip_limiter = SlidingWindowLimiter(settings.COLLEGE_REQUESTS_PER_HOUR, 3600)
_edge_limiter = SlidingWindowLimiter(settings.COLLEGE_REQUESTS_EDGE_PER_HOUR, 3600)


def _ask_again(db: Session, domain: str) -> bool:
    """Count one more ask for a domain already on the list; False if it isn't there."""
    updated = (
        db.query(CollegeRequest)
        .filter(CollegeRequest.domain == domain)
        .update(
            {CollegeRequest.times_asked: CollegeRequest.times_asked + 1, CollegeRequest.last_asked_at: utcnow()},
            synchronize_session=False,
        )
    )
    db.commit()
    return updated == 1


@router.post("/colleges/requests", status_code=201)
def request_college(payload: CollegeRequestIn, request: Request, db: Session = Depends(get_db)):
    if payload.domain in settings.ALLOWED_EMAIL_DOMAINS:
        raise HTTPException(status_code=409, detail=f"@{payload.domain} is already approved. You can sign up with it now.")
    edge, reported = client_ips(request, settings.PROXY_HOPS)
    if not (_edge_limiter.allow(edge) and _ip_limiter.allow(reported)):
        raise HTTPException(status_code=429, detail="Too many submissions. Please try again in an hour.")
    if not _ask_again(db, payload.domain):
        db.add(CollegeRequest(domain=payload.domain, college=payload.college))
        try:
            db.commit()
        except IntegrityError:  # someone else asked for the same domain at the same moment
            db.rollback()
            _ask_again(db, payload.domain)
    return {"message": "Thanks! We'll review your college."}


@router.get("/admin/colleges", response_model=AdminCollegesOut)
def list_college_requests(
    page: int = 1,
    page_size: int = 25,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    """Still waiting first, then the most asked for."""
    added = CollegeRequest.domain.in_(settings.ALLOWED_EMAIL_DOMAINS)
    query = db.query(CollegeRequest).order_by(
        case((added, 1), else_=0), CollegeRequest.times_asked.desc(), CollegeRequest.last_asked_at.desc(), CollegeRequest.id.desc()
    )
    rows, total, page, page_size, pages = paginate(query, page, page_size)
    items = [
        AdminCollegeOut(
            id=r.id, college=r.college, domain=r.domain, times_asked=r.times_asked,
            added=r.domain in settings.ALLOWED_EMAIL_DOMAINS, created_at=r.created_at, last_asked_at=r.last_asked_at,
        )
        for r in rows
    ]
    return AdminCollegesOut(
        items=items, total=total, page=page, page_size=page_size, pages=pages,
        waiting=db.query(CollegeRequest).filter(~added).count(),
    )


@router.delete("/admin/colleges/{request_id}", status_code=204)
def delete_college_request(request_id: int, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    """Clear a fake or finished one off the list. Doesn't change who can sign up."""
    if not db.query(CollegeRequest).filter(CollegeRequest.id == request_id).delete(synchronize_session=False):
        raise HTTPException(status_code=404, detail="Not found")
    db.commit()
    logging.getLogger("campusmarket.admin").info("admin=%s deleted college_request=%s", admin.id, request_id)
