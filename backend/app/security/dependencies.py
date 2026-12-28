from datetime import date
from typing import Callable
import uuid

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.church import Church, Role
from app.models.user import User
from app.security.jwt import decode_access_token
from app.security.permissions import get_user_permissions

bearer_scheme = HTTPBearer(auto_error=False)

READ_ONLY_METHODS = {"GET", "HEAD", "OPTIONS"}


def _parse_iso_date(raw: str | None) -> date | None:
    if not raw:
        return None
    cleaned = str(raw).strip()[:10]
    try:
        return date.fromisoformat(cleaned)
    except ValueError:
        return None


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid authentication credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        payload = decode_access_token(credentials.credentials)
        if not isinstance(payload, dict):
            raise ValueError("Invalid token payload")
        if payload.get("type") not in (None, "access"):
            raise ValueError("Invalid token type")
        user_id = uuid.UUID(str(payload["sub"]))
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = db.scalar(select(User).where(User.id == user_id))
    if user is None or user.status != "active":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is inactive or not found",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return user


def require_writable_church_subscription(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Church | None:
    if request.method.upper() in READ_ONLY_METHODS:
        return None

    church = db.scalar(select(Church).where(Church.id == current_user.church_id))
    if church is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Church not found",
        )

    if getattr(church, "status", "active") != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Church account is inactive.",
        )

    if bool(getattr(church, "is_exempt", False)):
        return church

    billing_status = (getattr(church, "billing_status", "") or "").strip().lower()
    if billing_status == "suspended":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Church subscription is suspended. Please settle outstanding invoices with VineYard billing.",
        )

    cycle_end = _parse_iso_date(getattr(church, "billing_cycle_end", None))
    if (
        cycle_end is not None
        and date.today() > cycle_end
        and billing_status in {"trialing", "past_due"}
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Trial or billing cycle has ended without payment. Subscription requires renewal.",
        )

    return church


def require_roles(*allowed_role_names: str) -> Callable[..., User]:
    normalized = {name.strip().lower() for name in allowed_role_names if name and name.strip()}

    def _check_role(
        current_user: User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ) -> User:
        role = db.scalar(select(Role).where(Role.id == current_user.role_id))
        if role is None or role.name.strip().lower() not in normalized:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions for this action",
            )
        return current_user

    return _check_role


def require_permissions(*required_permissions: str) -> Callable[..., User]:
    required = {perm.strip() for perm in required_permissions if perm and perm.strip()}

    def _check_permissions(
        current_user: User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ) -> User:
        _, granted = get_user_permissions(db, current_user)
        if not required.issubset(granted):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions for this action",
            )
        return current_user

    return _check_permissions