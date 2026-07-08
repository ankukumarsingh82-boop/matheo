import base64

import pytest

from app.auth import _credentials_valid
from app.llm import settings


def test_missing_auth_returns_401(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(settings, "site_auth_username", "teacher")
    monkeypatch.setattr(settings, "site_auth_password", "secret")

    assert not _credentials_valid(None)


def test_valid_basic_auth(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(settings, "site_auth_username", "teacher")
    monkeypatch.setattr(settings, "site_auth_password", "secret")
    token = base64.b64encode(b"teacher:secret").decode()
    assert _credentials_valid(f"Basic {token}")


def test_invalid_password(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(settings, "site_auth_username", "teacher")
    monkeypatch.setattr(settings, "site_auth_password", "secret")
    token = base64.b64encode(b"teacher:wrong").decode()
    assert not _credentials_valid(f"Basic {token}")
