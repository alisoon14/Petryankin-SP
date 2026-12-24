from datetime import datetime, timedelta
from unittest.mock import patch

from fastapi.testclient import TestClient

import pybot
from database import AccessKey, SessionLocal

client = TestClient(pybot.app)


def register(email, password="correct-horse-42"):
    response = client.post("/api/auth/register", json={"email": email, "password": password})
    assert response.status_code == 201
    return response.json()


def test_health():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_get_key_rejects_invalid_email():
    res = client.post("/get-key", json={"email": "not-an-email"})
    assert res.status_code == 200
    assert "error" in res.json()


def test_get_key_never_exposes_key_in_response():
    # Ключ должен уходить только на почту — в JSON-ответе его быть не должно,
    # иначе любой, кто знает чужой email, мог бы получить чужой ключ доступа.
    with patch.object(pybot, "send_email") as mocked_send:
        first = client.post("/get-key", json={"email": "user@example.com"})
        assert first.status_code == 200
        body = first.json()
        assert body["email_sent"] is True
        assert "accesskey" not in body
        assert mocked_send.called
        sent_email, sent_key = mocked_send.call_args[0]
        assert sent_email == "user@example.com"

        # повторный запрос — тот же ключ переиспользуется и высылается снова
        mocked_send.reset_mock()
        second = client.post("/get-key", json={"email": "user@example.com"})
        assert second.json()["email_sent"] is True
        assert mocked_send.called
        _, resent_key = mocked_send.call_args[0]
        assert resent_key == sent_key


def test_validate_key_flow():
    captured_key = {}

    def fake_send_email(email, key):
        captured_key["value"] = key

    with patch.object(pybot, "send_email", side_effect=fake_send_email):
        client.post("/get-key", json={"email": "valid@example.com"})

    key = captured_key["value"]

    valid = client.post("/validate-key", json={"email": "valid@example.com", "access_key": key})
    assert valid.json() == {"valid": True}

    invalid = client.post("/validate-key", json={"email": "valid@example.com", "access_key": "wrong-key"})
    assert invalid.json() == {"valid": False}


def test_validate_key_rejects_expired_key():
    captured_key = {}

    def fake_send_email(email, key):
        captured_key["value"] = key

    with patch.object(pybot, "send_email", side_effect=fake_send_email):
        client.post("/get-key", json={"email": "expired@example.com"})

    key = captured_key["value"]

    # Искусственно "состариваем" ключ напрямую через БД
    db = SessionLocal()
    try:
        record = db.query(AccessKey).filter(AccessKey.email == "expired@example.com").first()
        record.expires_at = datetime.utcnow() - timedelta(days=1)
        db.commit()
    finally:
        db.close()

    expired = client.post("/validate-key", json={"email": "expired@example.com", "access_key": key})
    assert expired.json()["valid"] is False
    assert "error" in expired.json()


def test_project_crud():
    auth = register("project-owner@example.com")
    headers = {"Authorization": f"Bearer {auth['access_token']}"}
    created = client.post("/api/projects", json={
        "name": "Жилой квартал",
        "location": "Казань",
        "status": "Проектирование",
        "description": "Учебный проект"
    }, headers=headers)
    assert created.status_code == 201
    project = created.json()
    assert project["id"] > 0
    assert project["name"] == "Жилой квартал"

    listed = client.get("/api/projects", headers=headers)
    assert listed.status_code == 200
    assert any(item["id"] == project["id"] for item in listed.json())

    deleted = client.delete(f"/api/projects/{project['id']}", headers=headers)
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True


def test_project_rejects_empty_required_fields():
    auth = register("invalid-project@example.com")
    response = client.post("/api/projects", json={
        "name": " ",
        "location": "",
        "status": "Планирование",
        "description": ""
    }, headers={"Authorization": f"Bearer {auth['access_token']}"})
    assert response.status_code == 422


def test_registration_login_and_logout():
    registered = register("  User@Example.com ")
    assert registered["user"]["email"] == "user@example.com"
    headers = {"Authorization": f"Bearer {registered['access_token']}"}

    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json() == registered["user"]

    login_response = client.post("/api/auth/login", json={
        "email": "USER@example.com",
        "password": "correct-horse-42"
    })
    assert login_response.status_code == 200
    assert login_response.json()["user"] == registered["user"]

    logged_out = client.post("/api/auth/logout", headers=headers)
    assert logged_out.json() == {"logged_out": True}
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_registration_rejects_duplicate_email_and_short_password():
    register("duplicate@example.com")
    duplicate = client.post("/api/auth/register", json={
        "email": "DUPLICATE@example.com",
        "password": "correct-horse-42"
    })
    assert duplicate.status_code == 409

    short_password = client.post("/api/auth/register", json={
        "email": "short@example.com",
        "password": "short"
    })
    assert short_password.status_code == 422


def test_projects_are_isolated_by_owner_and_scene_can_be_updated():
    first = register("first-owner@example.com")
    second = register("second-owner@example.com")
    first_headers = {"Authorization": f"Bearer {first['access_token']}"}
    second_headers = {"Authorization": f"Bearer {second['access_token']}"}
    scene = {
        "polygon": [{"x": 1, "z": 2}, {"x": 20, "z": 2}, {"x": 10, "z": 20}],
        "buildings": [{
            "type": "HOUSE",
            "position": {"x": 5, "y": 0, "z": 7},
            "totalFloors": 1,
            "baseWidth": 12,
            "baseDepth": 14,
            "roofType": "SLOPED",
            "rotationY": 0,
            "floors": [{
                "height": 3.5,
                "geometryType": "RECTANGULAR",
                "material": "BRICK",
                "windowType": "RESIDENTIAL",
                "hasBalcony": False
            }]
        }]
    }

    created = client.post("/api/projects", headers=first_headers, json={
        "name": "Мой проект",
        "location": "Москва",
        "scene": scene
    })
    assert created.status_code == 201
    project_id = created.json()["id"]

    assert client.get("/api/projects", headers=second_headers).json() == []
    assert client.get(f"/api/projects/{project_id}", headers=second_headers).status_code == 404
    assert client.put(f"/api/projects/{project_id}", headers=second_headers, json={
        "name": "Чужой проект"
    }).status_code == 404
    assert client.delete(f"/api/projects/{project_id}", headers=second_headers).status_code == 404

    updated = client.put(f"/api/projects/{project_id}", headers=first_headers, json={
        "name": "Обновлённый проект",
        "scene": scene
    })
    assert updated.status_code == 200
    assert updated.json()["name"] == "Обновлённый проект"
    assert updated.json()["scene"] == scene


def test_scene_rejects_polygon_with_too_few_points():
    auth = register("bad-scene@example.com")
    response = client.post("/api/projects", headers={
        "Authorization": f"Bearer {auth['access_token']}"
    }, json={
        "name": "Плохая схема",
        "location": "Москва",
        "scene": {"polygon": [{"x": 0, "z": 0}, {"x": 1, "z": 1}], "buildings": []}
    })
    assert response.status_code == 422


def test_projects_require_authentication():
    assert client.get("/api/projects").status_code == 401
    assert client.post("/api/projects", json={
        "name": "Без владельца",
        "location": "Нигде"
    }).status_code == 401


def test_public_auth_requires_https():
    response = client.post(
        "/api/auth/register",
        headers={"host": "projects.example.com", "x-forwarded-proto": "http"},
        json={"email": "insecure@example.com", "password": "correct-horse-42"}
    )
    assert response.status_code == 426

    secure_response = client.post(
        "/api/auth/register",
        headers={"host": "projects.example.com", "x-forwarded-proto": "https"},
        json={"email": "secure@example.com", "password": "correct-horse-42"}
    )
    assert secure_response.status_code == 201
