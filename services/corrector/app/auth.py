from __future__ import annotations

import base64
import secrets
from typing import Callable

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from app.llm import settings

PUBLIC_PATHS = {"/health"}


def _unauthorized() -> Response:
    return Response(
        status_code=401,
        headers={"WWW-Authenticate": 'Basic realm="AI Math Corrector"'},
        content="Authentication required",
        media_type="text/plain",
    )


def _credentials_valid(auth_header: str | None) -> bool:
    if not auth_header or not auth_header.startswith("Basic "):
        return False

    password = settings.site_auth_password
    if not password:
        return True

    try:
        decoded = base64.b64decode(auth_header[6:]).decode("utf-8")
    except (ValueError, UnicodeDecodeError):
        return False

    username, sep, provided_password = decoded.partition(":")
    if not sep:
        return False

    username_ok = secrets.compare_digest(username, settings.site_auth_username)
    password_ok = secrets.compare_digest(provided_password, password)
    return username_ok and password_ok


class BasicAuthMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: Callable) -> Response:
        if request.url.path in PUBLIC_PATHS:
            return await call_next(request)

        if not settings.site_auth_password:
            return await call_next(request)

        if not _credentials_valid(request.headers.get("Authorization")):
            return _unauthorized()

        return await call_next(request)
