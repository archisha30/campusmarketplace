import re
from datetime import datetime

from pydantic import BaseModel, Field, field_validator

DOMAIN = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}")
# Anyone can get an address here, so it can never prove someone is a student.
PERSONAL_EMAIL_DOMAINS = {
    "gmail.com", "googlemail.com", "yahoo.com", "yahoo.in", "yahoo.co.in", "outlook.com", "hotmail.com", "live.com",
    "icloud.com", "me.com", "proton.me", "protonmail.com", "rediffmail.com", "zoho.com", "aol.com",
}


def clean_domain(value: str) -> str:
    """"@CMRIT.ac.in", "me@cmrit.ac.in" and "https://www.cmrit.ac.in/admissions" -> "cmrit.ac.in"."""
    value = re.sub(r"^https?://", "", value.strip().lower())
    value = value.split("/")[0].split("@")[-1].removeprefix("www.").rstrip(".")
    if len(value) > 253 or not DOMAIN.fullmatch(value):
        raise ValueError("Enter the part after @ in your college email, like college.edu.in")
    if value in PERSONAL_EMAIL_DOMAINS:
        raise ValueError("That's a personal email. Enter the domain of your college email, like college.edu.in")
    return value


class CollegeRequestIn(BaseModel):
    college: str = Field(max_length=120)
    domain: str = Field(max_length=300)

    @field_validator("college")
    @classmethod
    def _college(cls, value: str) -> str:
        value = " ".join(value.split())
        if len(value) < 3:
            raise ValueError("Enter your college's full name")
        return value

    _domain = field_validator("domain")(classmethod(lambda cls, v: clean_domain(v)))


class AdminCollegeOut(BaseModel):
    id: int
    college: str
    domain: str
    times_asked: int
    added: bool  # the domain is in ALLOWED_EMAIL_DOMAINS, so its students can sign up
    created_at: datetime
    last_asked_at: datetime


class AdminCollegesOut(BaseModel):
    items: list[AdminCollegeOut]
    total: int
    page: int
    page_size: int
    pages: int
    waiting: int  # not added yet (all pages)
