from fastapi.testclient import TestClient


def _login(client: TestClient, identifier: str, password: str) -> dict:
    res = client.post(
        "/api/auth/login",
        json={"identifier": identifier, "password": password},
    )
    assert res.status_code == 200, res.text
    return res.json()


def test_token_rotation_and_logout(client: TestClient):
    tokens = _login(client, "admin@vineyard.local", "Test@123")
    refresh_1 = tokens["refresh_token"]

    # First refresh succeeds and rotates token
    rot_res = client.post("/api/auth/refresh", json={"refresh_token": refresh_1})
    assert rot_res.status_code == 200, rot_res.text
    refresh_2 = rot_res.json()["refresh_token"]
    assert refresh_2 != refresh_1

    # Reusing rotated token is rejected
    replay_res = client.post("/api/auth/refresh", json={"refresh_token": refresh_1})
    assert replay_res.status_code == 401

    # Logout revokes refresh_2
    logout_res = client.post("/api/auth/logout", json={"refresh_token": refresh_2})
    assert logout_res.status_code == 204

    after_logout = client.post("/api/auth/refresh", json={"refresh_token": refresh_2})
    assert after_logout.status_code == 401


def test_member_portal_and_rbac_boundaries(client: TestClient):
    admin_tokens = _login(client, "admin@vineyard.local", "Test@123")
    admin_headers = {"Authorization": f"Bearer {admin_tokens['access_token']}"}

    roles = client.get("/api/roles", headers=admin_headers).json()
    role_by_name = {r["name"]: r["id"] for r in roles}

    branch_id = client.get("/api/branches", headers=admin_headers).json()[0]["id"]
    category_id = client.get("/api/contribution-categories", headers=admin_headers).json()[0]["id"]

    # Create a user with 'member' role
    member_user_res = client.post(
        "/api/users",
        headers=admin_headers,
        json={
            "full_name": "Kofi Boateng",
            "email": "kofi.member@example.com",
            "password": "MemberPass123!",
            "role_id": role_by_name["member"],
            "branch_id": branch_id,
            "must_change_password": False,
        },
    )
    assert member_user_res.status_code == 201, member_user_res.text
    member_user_id = member_user_res.json()["id"]

    # Link a Member directory profile to that user
    member_profile_res = client.post(
        "/api/members",
        headers=admin_headers,
        json={
            "branch_id": branch_id,
            "user_id": member_user_id,
            "first_name": "Kofi",
            "last_name": "Boateng",
            "phone": "+233240000099",
            "email": "kofi.member@example.com",
        },
    )
    assert member_profile_res.status_code == 201, member_profile_res.text
    member_id = member_profile_res.json()["id"]

    # Record a contribution for Kofi
    contrib_res = client.post(
        "/api/contributions",
        headers=admin_headers,
        json={
            "branch_id": branch_id,
            "contributor_type": "member",
            "member_id": member_id,
            "category_id": category_id,
            "amount": "320.00",
            "payment_method": "bank_transfer",
            "transaction_date": "2026-11-29",
        },
    )
    assert contrib_res.status_code == 201, contrib_res.text

    # Log in as the member
    member_tokens = _login(client, "kofi.member@example.com", "MemberPass123!")
    member_headers = {"Authorization": f"Bearer {member_tokens['access_token']}"}

    # Member can access /api/me/* endpoints
    assert client.get("/api/me/member", headers=member_headers).status_code == 200
    summary = client.get("/api/me/summary", headers=member_headers)
    assert summary.status_code == 200
    assert summary.json()["posted_total"] == "320.00"
    assert len(client.get("/api/me/contributions", headers=member_headers).json()) == 1
    assert len(client.get("/api/me/receipts", headers=member_headers).json()) == 1

    # Member is blocked from staff & ledger endpoints
    assert client.get("/api/users", headers=member_headers).status_code == 403
    assert client.get("/api/contributions", headers=member_headers).status_code == 403
    assert client.get("/api/audit-logs", headers=member_headers).status_code == 403
    assert client.get("/api/exports/contributions.csv", headers=member_headers).status_code == 403
