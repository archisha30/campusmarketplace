"""Admin Requests tab: every "Looking for" request with how many sellers replied."""

from datetime import timedelta

import pytest

from app.core.config import settings
from app.core.timeutil import utcnow
from app.models.product_request import ProductRequest

URL = "/api/admin/requests"


@pytest.fixture(autouse=True)
def owner_email(monkeypatch):
    monkeypatch.setattr(settings, "OWNER_EMAILS", ["owner@campus.edu"])


def post(client, auth, product, who="buyer"):
    res = client.post("/api/requests", json={"product": product, "description": ""}, headers=auth(who))
    assert res.status_code == 201, res.text
    return res.json()["id"]


def reply(client, auth, request_id, who):
    res = client.post("/api/contact", json={"target_type": "request", "target_id": request_id, "channel": "whatsapp"},
                      headers=auth(who))
    assert res.status_code == 200, res.text


@pytest.fixture
def requests(client, auth, db_session, users):
    db, _ = db_session
    casio = post(client, auth, "Casio calculator")
    coat = post(client, auth, "Lab coat")
    drafter = post(client, auth, "Mini drafter", who="other")
    reply(client, auth, casio, "owner")
    reply(client, auth, casio, "owner")  # the same seller again: still one
    reply(client, auth, casio, "admin")
    assert client.patch(f"/api/requests/{coat}/found", json={"found": True}, headers=auth("buyer")).status_code == 200
    old = ProductRequest(user_id=users["other"].id, product="Old cycle", created_at=utcnow() - timedelta(days=40))
    db.add(old)
    db.commit()
    return {"casio": casio, "coat": coat, "drafter": drafter, "old": old.id}


def test_only_admins(client, auth):
    assert client.get(URL).status_code in (401, 403)
    assert client.get(URL, headers=auth("buyer")).status_code == 403
    for who in ("owner", "admin"):
        assert client.get(URL, headers=auth(who)).status_code == 200


def test_lists_every_request_with_status_and_contacts(client, auth, requests):
    data = client.get(URL, headers=auth("admin")).json()
    assert (data["all"], data["open"], data["found"], data["replied"]) == (4, 2, 1, 1)
    by_product = {r["product"]: r for r in data["items"]}
    assert by_product["Casio calculator"]["contacts"] == 2  # different sellers, not taps
    assert by_product["Casio calculator"]["status"] == "open"
    assert by_product["Casio calculator"]["requester"]["email"] == "buyer@campus.edu"
    assert by_product["Lab coat"]["status"] == "found" and by_product["Lab coat"]["contacts"] == 0
    assert by_product["Old cycle"]["status"] == "expired"


def test_filters_search_and_sort(client, auth, requests):
    def products(**params):
        return [r["product"] for r in client.get(URL, params=params, headers=auth("admin")).json()["items"]]

    assert sorted(products(status="open")) == ["Casio calculator", "Mini drafter"]
    assert products(status="found") == ["Lab coat"]
    assert products(status="expired") == ["Old cycle"]
    assert products(q="CASIO") == ["Casio calculator"]
    assert products(sort="contacts")[0] == "Casio calculator"
    # Newest first by default: the 40-day-old one comes last.
    assert products()[-1] == "Old cycle"


def test_suspended_requesters_are_flagged(client, auth, requests, db_session, users):
    db, _ = db_session
    users["other"].suspended_at = utcnow()
    db.commit()
    items = client.get(URL, params={"q": "drafter"}, headers=auth("owner")).json()["items"]
    assert items[0]["requester"]["suspended"] is True


def test_admin_can_delete_any_request(client, auth, requests):
    rid = requests["drafter"]  # posted by "other"
    assert client.delete(f"/api/requests/{rid}", headers=auth("buyer")).status_code == 403  # students can't
    assert client.delete(f"/api/requests/{rid}", headers=auth("admin")).status_code == 204
    data = client.get(URL, headers=auth("admin")).json()
    assert "Mini drafter" not in [r["product"] for r in data["items"]]
    assert data["all"] == 3
