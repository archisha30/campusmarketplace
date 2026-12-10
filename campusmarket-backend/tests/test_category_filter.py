"""Marketplace category filter: one category, or several at once (comma-separated)."""

import pytest

from app.models.listing import Listing


@pytest.fixture
def listings(db_session, users):
    db, _ = db_session
    for title, category in (("Atlas", "Textbooks"), ("Racket", "Sports"), ("Brownies", "F&B"), ("Lamp", "Dorm Essentials")):
        db.add(Listing(owner_id=users["owner"].id, title=title, category=category, listing_type="sale",
                       price=100, condition="Good", description="Nice", pickup_spot="Gate", images=[]))
    db.commit()


def titles(client, auth, **params):
    res = client.get("/api/listings", params=params, headers=auth("buyer"))
    assert res.status_code == 200, res.text
    assert res.json()["total"] == len(res.json()["items"])
    return sorted(l["title"] for l in res.json()["items"])


def test_one_category(client, auth, listings):
    assert titles(client, auth, category="Sports") == ["Racket"]


def test_several_categories_show_listings_from_any_of_them(client, auth, listings):
    assert titles(client, auth, category="Textbooks,F&B") == ["Atlas", "Brownies"]


def test_all_shows_everything(client, auth, listings):
    assert titles(client, auth, category="All") == titles(client, auth) == ["Atlas", "Brownies", "Lamp", "Racket"]


def test_several_categories_combine_with_search(client, auth, listings):
    assert titles(client, auth, category="Textbooks,Sports", q="racket") == ["Racket"]
    assert titles(client, auth, category="Textbooks,F&B", q="racket") == []
