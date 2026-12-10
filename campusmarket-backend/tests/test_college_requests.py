"""Sign up page -> "Submit your college" -> Admin -> Colleges."""

import pytest

from app.api.routes import colleges
from app.core.config import settings

URL, ADMIN = "/api/colleges/requests", "/api/admin/colleges"


@pytest.fixture(autouse=True)
def setup(monkeypatch):
    monkeypatch.setattr(settings, "ALLOWED_EMAIL_DOMAINS", ["campus.edu"])
    colleges._ip_limiter.reset()
    colleges._edge_limiter.reset()


def ask(client, domain="rvce.edu.in", college="RV College of Engineering"):
    return client.post(URL, json={"college": college, "domain": domain})


def listed(client, auth):
    res = client.get(ADMIN, headers=auth("admin"))
    assert res.status_code == 200, res.text
    return res.json()


def test_anyone_can_submit_and_admins_see_it(client, auth):
    assert ask(client, college="  RV College  of Engineering ").status_code == 201
    data = listed(client, auth)
    assert (data["total"], data["waiting"]) == (1, 1)
    item = data["items"][0]
    assert (item["college"], item["domain"], item["times_asked"], item["added"]) == ("RV College of Engineering", "rvce.edu.in", 1, False)


@pytest.mark.parametrize("typed", ["@RVCE.edu.in", "me@rvce.edu.in", "https://www.rvce.edu.in/about", " rvce.edu.in "])
def test_domain_is_tidied_and_repeats_are_counted(client, auth, typed):
    assert ask(client).status_code == 201
    assert ask(client, typed).status_code == 201
    data = listed(client, auth)
    assert [(i["domain"], i["times_asked"]) for i in data["items"]] == [("rvce.edu.in", 2)]


@pytest.mark.parametrize("domain", ["", "rvce", "gmail.com", "me@gmail.com", "rv ce.in", "<b>.in", "-x.in", "a" * 400])
def test_bad_domains_are_refused(client, auth, domain):
    assert ask(client, domain).status_code == 422
    assert listed(client, auth)["total"] == 0


def test_college_name_is_required(client):
    assert ask(client, college="  ").status_code == 422


def test_approved_domain_says_just_sign_up(client, auth):
    res = ask(client, "campus.edu")
    assert res.status_code == 409 and "already approved" in res.json()["detail"]
    assert listed(client, auth)["total"] == 0


def test_submitting_does_not_let_anyone_sign_up(client):
    ask(client)
    res = client.post("/api/auth/signup", json={"email": "me@rvce.edu.in", "account_type": "buyer"})
    assert res.status_code == 400


def test_shows_added_once_the_domain_is_allowed(client, auth, monkeypatch):
    ask(client)
    ask(client)
    ask(client, "pes.edu", "PES University")
    monkeypatch.setattr(settings, "ALLOWED_EMAIL_DOMAINS", ["campus.edu", "rvce.edu.in"])
    data = listed(client, auth)
    assert [(i["domain"], i["added"]) for i in data["items"]] == [("pes.edu", False), ("rvce.edu.in", True)]
    assert data["waiting"] == 1


def test_only_admins_can_read_or_delete(client, auth):
    ask(client)
    rid = listed(client, auth)["items"][0]["id"]
    assert client.get(ADMIN).status_code in (401, 403)
    assert client.get(ADMIN, headers=auth("buyer")).status_code == 403
    assert client.delete(f"{ADMIN}/{rid}", headers=auth("buyer")).status_code == 403
    assert client.delete(f"{ADMIN}/{rid}", headers=auth("admin")).status_code == 204
    assert client.delete(f"{ADMIN}/{rid}", headers=auth("admin")).status_code == 404
    assert listed(client, auth)["total"] == 0


def test_submissions_are_rate_limited(client):
    codes = [ask(client, f"college{i}.edu.in").status_code for i in range(settings.COLLEGE_REQUESTS_PER_HOUR + 1)]
    assert codes[:-1] == [201] * settings.COLLEGE_REQUESTS_PER_HOUR and codes[-1] == 429
