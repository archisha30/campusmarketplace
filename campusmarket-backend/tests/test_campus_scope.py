"""Marketplace "Your Campus" (sellers from your college) vs "Nearby Campuses" (everyone)."""

import pytest

from app.models.listing import Listing
from conftest import _user

POLARIS = "Polaris School Of Technology"
CMRIT = "CMR Institute of Technology (CMRIT)"


@pytest.fixture
def campuses(db_session, users):
    db, _ = db_session
    users["owner"].college = POLARIS
    users["buyer"].college = POLARIS
    users["other"].college = CMRIT
    cmrit_seller = _user(db, "seller@cmrit.ac.in", account_type="seller", college=f"  {CMRIT.lower()} ")
    db.commit()
    for owner, title in ((users["owner"], "Polaris lamp"), (cmrit_seller, "CMRIT drafter")):
        db.add(Listing(owner_id=owner.id, title=title, category="Dorm Essentials", listing_type="sale",
                       price=100, condition="Good", description="Works", pickup_spot="Gate", images=[]))
    db.commit()


def titles(client, auth, who, **params):
    res = client.get("/api/listings", params=params, headers=auth(who))
    assert res.status_code == 200, res.text
    return sorted(l["title"] for l in res.json()["items"])


def test_your_campus_shows_your_college_only(client, auth, campuses):
    assert titles(client, auth, "buyer", scope="campus") == ["Polaris lamp"]
    # College names match ignoring case and stray spaces.
    assert titles(client, auth, "other", scope="campus") == ["CMRIT drafter"]


def test_nearby_campuses_shows_everyone(client, auth, campuses):
    assert titles(client, auth, "other") == ["CMRIT drafter", "Polaris lamp"]
    assert titles(client, auth, "other", scope="all") == ["CMRIT drafter", "Polaris lamp"]


def test_no_college_yet_means_an_empty_campus(client, auth, campuses, users, db_session):
    db, _ = db_session
    users["buyer"].college = None
    db.commit()
    assert titles(client, auth, "buyer", scope="campus") == []


def test_campus_scope_combines_with_search(client, auth, campuses):
    assert titles(client, auth, "buyer", scope="campus", q="drafter") == []
    assert titles(client, auth, "buyer", q="drafter") == ["CMRIT drafter"]
