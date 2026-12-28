from datetime import datetime, timedelta, timezone
import hashlib
import secrets
from typing import Any

from jose import JWTError, jwt

from app.core.config import settings

RESERVED_CLAIMS = {"sub", "type", "iat", "nbf", "exp", "church_id", "branch_id", "role_id"}


def create_access_token(
    subject: str,
    church_id: str,
    role_id: str,
    branch_id: str | None = None,
    extra_claims: dict[str, Any] | None = None,
) -> tuple[str, datetime]:
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    payload: dict[str, Any] = {}

    if extra_claims:
        for key, value in extra_claims.items():
            if key not in RESERVED_CLAIMS:
                payload[key] = value

    payload.update(
        {
            "sub": subject,
            "church_id": church_id,
            "branch_id": branch_id,
            "role_id": role_id,
            "type": "access",
            "iat": int(now.timestamp()),
            "nbf": int(now.timestamp()),
            "exp": expires_at,
        }
    )

    token = jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    return token, expires_at


def decode_access_token(token: str) -> dict[str, Any]:
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
        if payload.get("type") != "access" or not payload.get("sub"):
            raise JWTError("Invalid token payload")
        return payload
    except JWTError as exc:
        raise ValueError("Invalid or expired access token") from exc


def generate_opaque_token(nbytes: int = 32) -> tuple[str, str]:
    """Return (raw_token, sha256_hex_hash) for storing in auth_tokens.token_hash."""
    raw_token = secrets.token_urlsafe(nbytes)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    return raw_token, token_hash


def hash_opaque_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()