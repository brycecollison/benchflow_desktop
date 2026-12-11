"""Protocol templates: create, versioned edit, history, delete.

Run:  pytest backend/tests/test_protocols.py
"""
import sys
from pathlib import Path

import pytest

_backend = Path(__file__).resolve().parent.parent
if str(_backend) not in sys.path:
    sys.path.insert(0, str(_backend))


@pytest.fixture(scope="module")
def client():
    from fastapi.testclient import TestClient

    from app.main import app

    return TestClient(app)


PHASES = [
    {"key": "experimentalProtocol", "name": "Experimental Protocol", "content": "Step 1", "duration": "1 day"},
    {"key": "", "name": "Staining", "content": "", "duration": ""},
]


def test_protocol_crud_and_version_history(client) -> None:
    created = client.post("/api/protocols", json={"name": "WB Protocol", "description": "d", "phases": PHASES})
    assert created.status_code == 200, created.text
    pid = created.json()["id"]
    assert created.json()["current_version"] == 1

    listing = client.get("/api/protocols").json()
    assert [p["id"] for p in listing] == [pid]
    assert listing[0]["phases"] == PHASES

    # An edit appends a version instead of overwriting the first.
    updated = client.put(f"/api/protocols/{pid}", json={
        "name": "WB Protocol", "phases": [{"key": "dataAnalysis", "name": "Data Analysis", "content": "", "duration": ""}],
        "note": "dropped staining",
    })
    assert updated.status_code == 200, updated.text
    assert updated.json()["current_version"] == 2

    detail = client.get(f"/api/protocols/{pid}").json()
    assert [v["version"] for v in detail["versions"]] == [2, 1]  # newest first
    assert detail["versions"][1]["phases"] == PHASES
    assert detail["versions"][0]["note"] == "dropped staining"
    # A rename-only edit keeps the phases of the latest version.
    client.put(f"/api/protocols/{pid}", json={"name": "WB Protocol v2"})
    detail = client.get(f"/api/protocols/{pid}").json()
    assert detail["versions"][0]["phases"] == detail["versions"][1]["phases"]
    assert detail["current_version"] == 3

    assert client.delete(f"/api/protocols/{pid}").status_code == 200
    assert client.get("/api/protocols").json() == []
    assert client.get(f"/api/protocols/{pid}").status_code == 404


def test_protocol_validation(client) -> None:
    assert client.post("/api/protocols", json={"name": "  "}).status_code == 400
    bad = client.post("/api/protocols", json={"name": "x", "phases": [{"key": "", "name": " "}]})
    assert bad.status_code == 400
    unknown = client.post("/api/protocols", json={"name": "x", "phases": [{"key": "nope", "name": ""}]})
    assert unknown.status_code == 400