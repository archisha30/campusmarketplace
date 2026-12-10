from sqlalchemy import Column, DateTime, Integer, String

from app.db.base import Base
from app.core.timeutil import utcnow


class CollegeRequest(Base):
    """A college someone asked us to add, from the Sign up page (no account needed). One row per
    email domain: asking again adds to `times_asked`. Nothing about who asked is stored. Approving
    one means adding its domain to ALLOWED_EMAIL_DOMAINS; nothing here lets anyone sign up."""

    __tablename__ = "college_requests"

    id = Column(Integer, primary_key=True, autoincrement=True)
    domain = Column(String(253), nullable=False, unique=True)  # always lowercase, e.g. "cmrit.ac.in"
    college = Column(String(120), nullable=False)  # as typed by the first person who asked
    times_asked = Column(Integer, nullable=False, default=1)
    created_at = Column(DateTime, default=utcnow, nullable=False)
    last_asked_at = Column(DateTime, default=utcnow, nullable=False)
