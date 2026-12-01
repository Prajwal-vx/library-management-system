"""Regression tests for the Learnwell LMS startup and CSRF hardening."""

import importlib.util
import os
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

APP_FILE = Path(__file__).resolve().parents[1] / "lms" / "app" / "main.py"


@pytest.fixture(scope="module")
def lms():
    keys = ("LMS_SECRET_KEY", "LMS_ENVIRONMENT", "LMS_PUBLIC_URL")
    previous = {key: os.environ.get(key) for key in keys}
    os.environ["LMS_SECRET_KEY"] = "test-lms-secret-0123456789abcdef"
    os.environ["LMS_ENVIRONMENT"] = "development"
    os.environ["LMS_PUBLIC_URL"] = "https://learnwell.example"
    try:
        spec = importlib.util.spec_from_file_location("learnwell_main_test", APP_FILE)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        yield module
    finally:
        for key, value in previous.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value


def test_lms_uses_app_local_templates_and_static_files(lms):
    searchpath = lms.templates.env.loader.searchpath
    assert Path(searchpath[0]).resolve() == (APP_FILE.parent / "templates").resolve()
    client = TestClient(lms.app, base_url="https://learnwell.example")
    assert client.get("/health").status_code == 200
    assert client.get("/login").status_code == 200


def test_lms_login_requires_an_allowed_origin(lms):
    client = TestClient(lms.app, base_url="https://learnwell.example")
    form = {"email": "nobody@example.edu", "password": "not-a-real-password"}
    assert client.post("/login", data=form).status_code == 403
    assert client.post("/login", data=form, headers={"Origin": "https://evil.example"}).status_code == 403
    accepted = client.post("/login", data=form, headers={"Origin": "https://learnwell.example"})
    assert accepted.status_code == 401


def test_lms_login_attempts_are_bounded(lms):
    client = TestClient(lms.app, base_url="https://learnwell.example")
    lms.clear_login_attempts("testclient:rate-limit@example.edu")
    form = {"email": "rate-limit@example.edu", "password": "not-a-real-password"}
    statuses = [
        client.post("/login", data=form, headers={"Origin": "https://learnwell.example"}).status_code
        for _ in range(6)
    ]
    assert statuses[:5] == [401] * 5
    assert statuses[5] == 429


def test_lms_refuses_to_start_without_an_explicit_secret():
    env = {key: value for key, value in os.environ.items() if key != "LMS_SECRET_KEY"}
    code = (
        "import importlib.util; "
        f"spec = importlib.util.spec_from_file_location('lms_no_secret', r'{APP_FILE}'); "
        "module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)"
    )
    result = subprocess.run([sys.executable, "-c", code], env=env, capture_output=True, text=True)
    assert result.returncode != 0
    assert "LMS_SECRET_KEY" in result.stderr
