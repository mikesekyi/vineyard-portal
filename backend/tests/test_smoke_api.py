from fastapi.testclient import TestClient


def _auth_headers(client: TestClient) -> dict[str, str]:
    res = client.post(
        "/api/auth/login",
        json={"identifier": "admin@vineyard.local", "password": "Test@123"},
    )
    assert res.status_code == 200, res.text
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_health_and_auth_me(client: TestClient):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    headers = _auth_headers(client)
    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["email"] == "admin@vineyard.local"


def test_contribution_receipt_replace_and_export(client: TestClient):
    headers = _auth_headers(client)

    branches = client.get("/api/branches", headers=headers)
    assert branches.status_code == 200 and len(branches.json()) > 0
    branch_id = branches.json()[0]["id"]

    categories = client.get("/api/contribution-categories", headers=headers)
    assert categories.status_code == 200 and len(categories.json()) > 0
    category_id = categories.json()[0]["id"]

    member_res = client.post(
        "/api/members",
        headers=headers,
        json={
            "branch_id": branch_id,
            "first_name": "Ama",
            "last_name": "Mensah",
            "phone": "+233240000001",
            "membership_status": "active",
        },
    )
    assert member_res.status_code == 201, member_res.text
    member_id = member_res.json()["id"]

    contrib_res = client.post(
        "/api/contributions",
        headers=headers,
        json={
            "branch_id": branch_id,
            "contributor_type": "member",
            "member_id": member_id,
            "category_id": category_id,
            "amount": "150.00",
            "payment_method": "cash",
            "transaction_date": "2026-11-29",
            "notes": "Pytest initial giving",
        },
    )
    assert contrib_res.status_code == 201, contrib_res.text
    contrib_data = contrib_res.json()
    assert contrib_data["status"] == "posted"
    assert contrib_data["receipt"] is not None
    assert contrib_data["receipt"]["receipt_number"].startswith("VY-2026-")

    replace_res = client.post(
        f"/api/contributions/{contrib_data['id']}/replace",
        headers=headers,
        json={
            "void_reason": "Amount correction in test",
            "amount": "200.00",
        },
    )
    assert replace_res.status_code == 201, replace_res.text
    assert replace_res.json()["replaces_contribution_id"] == contrib_data["id"]

    summary_res = client.get("/api/reports/contributions-summary", headers=headers)
    assert summary_res.status_code == 200

    csv_res = client.get("/api/exports/contributions.csv", headers=headers)
    assert csv_res.status_code == 200
    assert "text/csv" in csv_res.headers["content-type"]
