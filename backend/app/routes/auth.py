from datetime import date, datetime, timedelta, timezone
import hashlib
import re
import secrets
from typing import Any, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from jose import JWTError, jwt
from pydantic import BaseModel, EmailStr, Field
import pyotp
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.database.connection import get_db
from app.models.audit import AuditLog
from app.models.church import Branch, Church, Role
from app.models.contribution import ContributionCategory
from app.models.member import Department, Member, MemberDepartment
from app.models.member_invite import MemberInvite
from app.models.user import AuthToken, User, UserPasskey
from app.schemas.auth import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    LoginRequest as BaseLoginRequest,
    RefreshTokenRequest,
    ResetPasswordRequest,
    UserProfileResponse,
)
from app.security.dependencies import get_current_user
from app.security.jwt import create_access_token, generate_opaque_token, hash_opaque_token
from app.security.password import hash_password, verify_password
from app.security.password_policy import validate_strong_password
from app.security.permissions import get_user_permissions
from app.security.webauthn import (
    create_authentication_options_payload,
    create_registration_options_payload,
    verify_and_store_registration,
    verify_authentication_credential,
)
from app.services.brevo_invites import (
    send_member_invite_via_brevo,
    send_password_reset_otp_via_arkesel,
    send_password_reset_via_brevo,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])

FRONTEND_URL = settings.FRONTEND_URL.rstrip("/")
TOTP_ISSUER_NAME = getattr(settings, "APP_NAME", "The Vineyard")
TOTP_CHALLENGE_EXPIRE_MINUTES = 5
EMAIL_RESET_EXPIRE_HOURS = 1
SMS_OTP_EXPIRE_MINUTES = 15
SMS_OTP_PURPOSES = ("password_reset_otp", "password_reset")

REFRESH_COOKIE_NAME = settings.REFRESH_COOKIE_NAME
COOKIE_DOMAIN = settings.normalized_cookie_domain
COOKIE_SAMESITE = settings.COOKIE_SAMESITE
COOKIE_SECURE = settings.COOKIE_SECURE


def _set_refresh_cookie(response: Response, raw_refresh_token: str) -> None:
    max_age = int(settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400)
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=raw_refresh_token,
        max_age=max_age,
        expires=max_age,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite=COOKIE_SAMESITE,
        domain=COOKIE_DOMAIN,
        path="/api/auth",
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        domain=COOKIE_DOMAIN,
        path="/api/auth",
        samesite=COOKIE_SAMESITE,
        secure=COOKIE_SECURE,
    )


def _hash_invite_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _slugify_church(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-")
    return base[:80] or "church"


def _normalize_slug(slug: Optional[str]) -> Optional[str]:
    if not slug:
        return None
    cleaned = re.sub(r"[^a-z0-9-]+", "-", slug.strip().lower()).strip("-")
    return cleaned or None


def _phone_lookup_candidates(raw_identifier: str) -> set[str]:
    cleaned = raw_identifier.strip()
    candidates = {cleaned}
    digits = re.sub(r"\D+", "", cleaned)
    if not digits:
        return candidates

    candidates.add(digits)
    if digits.startswith("233") and len(digits) == 12:
        local = f"0{digits[3:]}"
        candidates.update({f"+{digits}", local, digits[3:]})
    elif len(digits) == 10 and digits.startswith("0"):
        intl = f"233{digits[1:]}"
        candidates.update({f"+{intl}", intl})
    elif len(digits) == 9 and digits[0] in ("2", "5"):
        intl = f"233{digits}"
        candidates.update({f"+{intl}", intl, f"0{digits}"})
    else:
        candidates.add(f"+{digits}")

    return {c for c in candidates if c}


def _generate_numeric_otp(length: int = 6) -> str:
    upper = 10**length
    return f"{secrets.randbelow(upper):0{length}d}"


def _get_global_role(db: Session, *role_names: str) -> Optional[Role]:
    for role_name in role_names:
        role = db.scalar(
            select(Role).where(Role.name == role_name, Role.church_id.is_(None))
        )
        if role is not None:
            return role
    for role_name in role_names:
        role = db.scalar(select(Role).where(Role.name == role_name))
        if role is not None:
            return role
    return None


def create_member_invite_link(
    db: Session,
    *,
    church_id: uuid.UUID,
    user_id: uuid.UUID,
    member_id: uuid.UUID,
    expires_hours: int = 48,
) -> str:
    now = datetime.now(timezone.utc)
    existing_invites = db.scalars(
        select(MemberInvite).where(
            MemberInvite.church_id == church_id,
            MemberInvite.user_id == user_id,
            MemberInvite.member_id == member_id,
            MemberInvite.used_at.is_(None),
            MemberInvite.expires_at > now,
        )
    ).all()
    for old_invite in existing_invites:
        old_invite.expires_at = now

    raw_token = secrets.token_urlsafe(32)
    invite = MemberInvite(
        church_id=church_id,
        user_id=user_id,
        member_id=member_id,
        token_hash=_hash_invite_token(raw_token),
        expires_at=now + timedelta(hours=expires_hours),
    )
    db.add(invite)
    db.flush()
    return f"{FRONTEND_URL}/set-password?token={raw_token}"


def _create_2fa_challenge_token(user_id: str) -> str:
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": user_id,
        "type": "2fa_challenge",
        "iat": int(now.timestamp()),
        "exp": now + timedelta(minutes=TOTP_CHALLENGE_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def _decode_2fa_challenge_token(token: str) -> str:
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
        if payload.get("type") != "2fa_challenge" or not payload.get("sub"):
            raise JWTError("Invalid challenge payload")
        return str(payload["sub"])
    except JWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired two-factor challenge token",
        ) from exc


def _generate_recovery_codes(count: int = 6) -> tuple[list[str], list[str]]:
    plain_codes: list[str] = []
    hashed_codes: list[str] = []
    for _ in range(count):
        code = f"{secrets.token_hex(2)}-{secrets.token_hex(2)}".upper()
        plain_codes.append(code)
        hashed_codes.append(hashlib.sha256(code.encode("utf-8")).hexdigest())
    return plain_codes, hashed_codes


def _verify_totp_or_recovery(user: User, code: str) -> bool:
    cleaned = code.strip()
    if not cleaned:
        return False

    if user.totp_secret:
        totp = pyotp.TOTP(user.totp_secret)
        if totp.verify(cleaned, valid_window=1):
            return True

    stored_hashes = list(getattr(user, "totp_recovery_codes", None) or [])
    if stored_hashes:
        candidate_hash = hashlib.sha256(cleaned.upper().encode("utf-8")).hexdigest()
        if candidate_hash in stored_hashes:
            stored_hashes.remove(candidate_hash)
            user.totp_recovery_codes = stored_hashes
            return True

    return False


class LoginRequest(BaseLoginRequest):
    church_slug: Optional[str] = Field(default=None, max_length=120)
    church_id: Optional[uuid.UUID] = None


class MemberSelfSignupRequest(BaseModel):
    church_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    department_id: Optional[uuid.UUID] = None
    first_name: str = Field(..., min_length=1, max_length=100)
    last_name: str = Field(..., min_length=1, max_length=100)
    phone: str = Field(..., min_length=4, max_length=20)
    email: Optional[EmailStr] = None
    gender: Optional[str] = Field(default=None, max_length=20)
    date_of_birth: Optional[date] = None
    address: Optional[str] = None


class AcceptInviteRequest(BaseModel):
    token: str = Field(..., min_length=16)
    new_password: str = Field(..., min_length=8, max_length=128)


class TotpCodeRequest(BaseModel):
    code: str = Field(..., min_length=6, max_length=16)


class LoginTwoFactorRequest(BaseModel):
    challenge_token: str = Field(..., min_length=10)
    code: str = Field(..., min_length=6, max_length=16)


class PasskeyRegisterOptionsRequest(BaseModel):
    device_label: Optional[str] = Field(default=None, max_length=120)


class PasskeyRegisterVerifyRequest(BaseModel):
    challenge_id: Optional[str] = Field(default=None, max_length=120)
    device_label: Optional[str] = Field(default=None, max_length=120)
    credential: dict[str, Any]


class PasskeyLoginOptionsRequest(BaseModel):
    identifier: Optional[str] = Field(default=None, max_length=255)
    church_slug: Optional[str] = Field(default=None, max_length=120)
    church_id: Optional[uuid.UUID] = None


class PasskeyLoginVerifyRequest(BaseModel):
    challenge_id: Optional[str] = Field(default=None, max_length=120)
    church_slug: Optional[str] = Field(default=None, max_length=120)
    church_id: Optional[uuid.UUID] = None
    credential: dict[str, Any]


class ChurchSignupRequest(BaseModel):
    church_name: str = Field(..., min_length=2, max_length=200)
    main_branch_name: str = Field(default="Main Branch", min_length=1, max_length=150)
    branch_address: Optional[str] = None
    branch_phone: Optional[str] = Field(default=None, max_length=20)
    admin_full_name: str = Field(..., min_length=1, max_length=255)
    admin_email: Optional[EmailStr] = None
    admin_phone: Optional[str] = Field(default=None, max_length=20)
    password: str = Field(..., min_length=8, max_length=128)


def _serialize_passkey(pk: UserPasskey) -> dict[str, Any]:
    return {
        "id": str(pk.id),
        "device_label": pk.device_label,
        "authenticator_attachment": pk.authenticator_attachment,
        "transports": pk.transports or [],
        "created_at": pk.created_at.isoformat() if pk.created_at else None,
        "last_used_at": pk.last_used_at.isoformat() if pk.last_used_at else None,
    }


def _resolve_church_for_auth(
    db: Session,
    *,
    church_id: Optional[uuid.UUID] = None,
    church_slug: Optional[str] = None,
) -> Optional[Church]:
    normalized_slug = _normalize_slug(church_slug)
    if church_id is not None:
        return db.scalar(select(Church).where(Church.id == church_id))
    if normalized_slug:
        return db.scalar(select(Church).where(Church.slug == normalized_slug))
    return None


def _resolve_church_and_branch_names_for_user(
    db: Session,
    user: User,
) -> tuple[Optional[str], Optional[str]]:
    church = db.scalar(select(Church).where(Church.id == user.church_id))
    branch = (
        db.scalar(
            select(Branch).where(
                Branch.id == user.branch_id,
                Branch.church_id == user.church_id,
            )
        )
        if user.branch_id is not None
        else None
    )
    return (
        church.name if church and church.name else None,
        branch.name if branch and branch.name else None,
    )


def _find_users_by_identifier(
    db: Session,
    identifier: str,
    *,
    church_id: Optional[uuid.UUID] = None,
) -> list[User]:
    normalized = identifier.strip()
    normalized_email = normalized.lower()
    phone_candidates = sorted(_phone_lookup_candidates(normalized))

    conditions = [User.email == normalized_email]
    if phone_candidates:
        conditions.append(User.phone.in_(phone_candidates))

    stmt = select(User).where(or_(*conditions))
    if church_id is not None:
        stmt = stmt.where(User.church_id == church_id)
    return list(db.scalars(stmt).all())


def _select_reset_channel(
    requested_channel: str,
    identifier: str,
    user: User,
) -> Optional[str]:
    if requested_channel == "email":
        return "email" if user.email else None
    if requested_channel == "sms":
        return "sms" if user.phone else None
    if "@" in identifier:
        return "email" if user.email else ("sms" if user.phone else None)
    return "sms" if user.phone else ("email" if user.email else None)


def _build_profile_payload(db: Session, user: User) -> dict:
    role_name, perms = get_user_permissions(db, user)
    church = db.scalar(select(Church).where(Church.id == user.church_id))
    base = UserProfileResponse.model_validate(user).model_dump()
    base["role_name"] = role_name
    base["permissions"] = sorted(perms)
    base["church_name"] = church.name if church else None
    base["church_slug"] = church.slug if church else None
    base["totp_enabled"] = bool(getattr(user, "totp_enabled", False))
    return base


def _issue_session_tokens(db: Session, user: User) -> dict:
    access_token, _ = create_access_token(
        subject=str(user.id),
        church_id=str(user.church_id),
        role_id=str(user.role_id),
        branch_id=str(user.branch_id) if user.branch_id else None,
    )

    raw_refresh, refresh_hash = generate_opaque_token()
    now = datetime.now(timezone.utc)
    refresh_expires_at = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)

    auth_token_row = AuthToken(
        church_id=user.church_id,
        user_id=user.id,
        purpose="refresh",
        token_hash=refresh_hash,
        expires_at=refresh_expires_at,
        revoked_at=None,
    )
    db.add(auth_token_row)

    profile = _build_profile_payload(db, user)
    return {
        "access_token": access_token,
        "refresh_token": raw_refresh,
        "token_type": "bearer",
        "expires_in": settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        "role_name": profile["role_name"],
        "permissions": profile["permissions"],
        "user": profile,
    }


@router.get("/public/departments")
def list_public_member_signup_departments(
    church_id: uuid.UUID = Query(...),
    branch_id: Optional[uuid.UUID] = Query(default=None),
    db: Session = Depends(get_db),
) -> list[dict]:
    church = db.scalar(select(Church).where(Church.id == church_id, Church.status == "active"))
    if church is None:
        return []

    target_branch_id = branch_id
    if target_branch_id is None:
        default_branch = db.scalar(
            select(Branch)
            .where(Branch.church_id == church.id, Branch.status == "active")
            .order_by(Branch.is_main.desc(), Branch.created_at.asc(), Branch.name.asc())
        )
        if default_branch is not None:
            target_branch_id = default_branch.id

    stmt = select(Department).where(Department.church_id == church.id)
    if target_branch_id is not None:
        stmt = stmt.where(Department.branch_id == target_branch_id)
    depts = list(db.scalars(stmt.order_by(Department.name.asc())).all())
    return [
        {
            "id": str(d.id),
            "name": d.name,
            "branch_id": str(d.branch_id),
        }
        for d in depts
    ]


@router.post("/member-signup", status_code=status.HTTP_201_CREATED)
def member_self_signup(payload: MemberSelfSignupRequest, db: Session = Depends(get_db)) -> dict:
    church = db.scalar(select(Church).where(Church.id == payload.church_id))
    if church is None or church.status != "active":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Church not found or inactive",
        )

    branch: Optional[Branch] = None
    if payload.branch_id is not None:
        branch = db.scalar(
            select(Branch).where(
                Branch.id == payload.branch_id,
                Branch.church_id == church.id,
                Branch.status == "active",
            )
        )
        if branch is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Selected branch does not belong to this church",
            )
    else:
        branch = db.scalar(
            select(Branch)
            .where(Branch.church_id == church.id, Branch.status == "active")
            .order_by(Branch.is_main.desc(), Branch.created_at.asc(), Branch.name.asc())
        )
        if branch is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No active branch configured for this church",
            )

    selected_dept: Optional[Department] = None
    if payload.department_id is not None:
        selected_dept = db.scalar(
            select(Department).where(
                Department.id == payload.department_id,
                Department.church_id == church.id,
                Department.branch_id == branch.id,
            )
        )
        if selected_dept is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Selected department does not belong to this branch",
            )

    clean_email = payload.email.lower().strip() if payload.email else None
    clean_phone = payload.phone.strip()

    existing_conditions = [User.phone.in_(sorted(_phone_lookup_candidates(clean_phone)))]
    if clean_email:
        existing_conditions.append(User.email == clean_email)

    if db.scalar(select(User).where(User.church_id == church.id, or_(*existing_conditions))) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email or phone already exists in this church",
        )

    member_role = _get_global_role(db, "member")
    if member_role is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Default 'member' role is not initialized",
        )

    member = Member(
        church_id=church.id,
        branch_id=branch.id,
        first_name=payload.first_name.strip(),
        last_name=payload.last_name.strip(),
        phone=clean_phone,
        email=clean_email,
        gender=payload.gender.strip() if payload.gender else None,
        date_of_birth=payload.date_of_birth,
        address=payload.address.strip() if payload.address else None,
        membership_status="active",
    )
    db.add(member)
    db.flush()

    if selected_dept is not None:
        db.add(
            MemberDepartment(
                church_id=church.id,
                member_id=member.id,
                department_id=selected_dept.id,
                role="member",
                is_primary=True,
            )
        )

    user = User(
        church_id=church.id,
        branch_id=branch.id,
        role_id=member_role.id,
        full_name=f"{member.first_name} {member.last_name}".strip(),
        email=clean_email,
        phone=clean_phone,
        password_hash=hash_password(secrets.token_urlsafe(24)),
        must_change_password=True,
        status="active",
    )
    db.add(user)
    db.flush()

    member.user_id = user.id

    invite_url = create_member_invite_link(
        db,
        church_id=church.id,
        user_id=user.id,
        member_id=member.id,
    )

    db.add(
        AuditLog(
            church_id=church.id,
            branch_id=branch.id,
            user_id=user.id,
            action="member.self_signed_up",
            table_name="members",
            record_id=member.id,
            new_value={
                "member_id": str(member.id),
                "user_id": str(user.id),
                "branch_id": str(branch.id),
                "department_id": str(selected_dept.id) if selected_dept else None,
                "role": "member",
            },
        )
    )
    db.commit()
    db.refresh(member)

    send_member_invite_via_brevo(
        member_name=f"{member.first_name} {member.last_name}".strip(),
        invite_url=invite_url,
        email=member.email,
        phone=member.phone,
        church_name=church.name,
        branch_name=branch.name,
    )

    return {
        "member_id": str(member.id),
        "church_id": str(church.id),
        "branch_id": str(branch.id),
        "department_id": str(selected_dept.id) if selected_dept else None,
        "full_name": f"{member.first_name} {member.last_name}".strip(),
        "invite_url": invite_url,
        "message": "Registration complete. Use the login link below to set your password and access your profile.",
    }


@router.post("/signup", status_code=status.HTTP_201_CREATED)
def signup_church(
    response: Response,
    payload: ChurchSignupRequest,
    db: Session = Depends(get_db),
) -> dict:
    clean_email = payload.admin_email.lower().strip() if payload.admin_email else None
    clean_phone = payload.admin_phone.strip() if payload.admin_phone else None

    if not clean_email and not clean_phone:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Either admin email or phone number is required",
        )

    validate_strong_password(
        payload.password,
        hints=[
            payload.church_name,
            payload.main_branch_name,
            payload.admin_full_name,
            clean_email,
            clean_phone,
        ],
    )

    admin_role = _get_global_role(db, "church_admin", "super_admin")
    if admin_role is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="System roles are not initialized",
        )

    slug_base = _slugify_church(payload.church_name)
    slug = slug_base
    suffix = 2
    while db.scalar(select(Church).where(Church.slug == slug)) is not None:
        slug = f"{slug_base}-{suffix}"
        suffix += 1

    church = Church(
        name=payload.church_name.strip(),
        slug=slug,
    )
    db.add(church)
    db.flush()

    main_branch = Branch(
        church_id=church.id,
        name=payload.main_branch_name.strip(),
        address=payload.branch_address.strip() if payload.branch_address else None,
        phone=payload.branch_phone.strip() if payload.branch_phone else None,
        currency="GHS",
        is_main=True,
        status="active",
    )
    db.add(main_branch)
    db.flush()

    for cat_name in ("Tithe", "Offering", "Seed / Thanksgiving", "Building / Project"):
        db.add(
            ContributionCategory(
                church_id=church.id,
                name=cat_name,
                is_active=True,
            )
        )

    admin_user = User(
        church_id=church.id,
        branch_id=main_branch.id,
        role_id=admin_role.id,
        full_name=payload.admin_full_name.strip(),
        email=clean_email,
        phone=clean_phone,
        password_hash=hash_password(payload.password),
        must_change_password=False,
        status="active",
    )
    db.add(admin_user)
    db.flush()

    tokens = _issue_session_tokens(db, admin_user)
    db.add(
        AuditLog(
            church_id=church.id,
            branch_id=main_branch.id,
            user_id=admin_user.id,
            action="church.signed_up",
            table_name="churches",
            record_id=church.id,
            new_value={
                "church_name": church.name,
                "church_slug": church.slug,
                "main_branch_id": str(main_branch.id),
                "admin_user_id": str(admin_user.id),
            },
        )
    )
    db.commit()
    _set_refresh_cookie(response, tokens["refresh_token"])
    return tokens


@router.post("/login")
def login(
    response: Response,
    payload: LoginRequest,
    db: Session = Depends(get_db),
) -> dict:
    identifier = payload.identifier.strip()
    church = _resolve_church_for_auth(
        db,
        church_id=payload.church_id,
        church_slug=payload.church_slug,
    )
    if (payload.church_id is not None or _normalize_slug(payload.church_slug)) and church is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials or church code",
        )

    matches = _find_users_by_identifier(
        db,
        identifier,
        church_id=church.id if church is not None else None,
    )

    if church is None and len(matches) > 1:
        active_matches = [u for u in matches if u.status == "active"]
        if len(active_matches) > 1:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Account matches multiple churches. Provide your church code to sign in.",
            )
        user = active_matches[0] if active_matches else matches[0]
    else:
        user = matches[0] if matches else None

    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials",
        )

    if user.status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is not active",
        )

    if getattr(user, "totp_enabled", False) and getattr(user, "totp_secret", None):
        challenge_token = _create_2fa_challenge_token(str(user.id))
        return {
            "requires_2fa": True,
            "challenge_token": challenge_token,
            "message": "Enter the 6-digit code from your authenticator app to complete sign-in.",
        }

    tokens = _issue_session_tokens(db, user)
    db.add(
        AuditLog(
            church_id=user.church_id,
            branch_id=user.branch_id,
            user_id=user.id,
            action="auth.login",
            table_name="users",
            record_id=user.id,
            new_value={"identifier": identifier, "church_id": str(user.church_id)},
        )
    )
    db.commit()
    _set_refresh_cookie(response, tokens["refresh_token"])
    return tokens


@router.post("/2fa/login-verify")
def verify_login_2fa(
    response: Response,
    payload: LoginTwoFactorRequest,
    db: Session = Depends(get_db),
) -> dict:
    user_id_str = _decode_2fa_challenge_token(payload.challenge_token)
    try:
        user_uuid = uuid.UUID(user_id_str)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid two-factor challenge token",
        ) from exc

    user = db.scalar(select(User).where(User.id == user_uuid))
    if user is None or user.status != "active":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is inactive or not found",
        )

    if not getattr(user, "totp_enabled", False) or not getattr(user, "totp_secret", None):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Authenticator 2FA is not enabled for this account",
        )

    if not _verify_totp_or_recovery(user, payload.code):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authenticator or recovery code",
        )

    tokens = _issue_session_tokens(db, user)
    db.add(
        AuditLog(
            church_id=user.church_id,
            branch_id=user.branch_id,
            user_id=user.id,
            action="auth.2fa_login_verified",
            table_name="users",
            record_id=user.id,
        )
    )
    db.commit()
    _set_refresh_cookie(response, tokens["refresh_token"])
    return tokens


@router.get("/passkeys")
def list_passkeys(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = list(
        db.scalars(
            select(UserPasskey)
            .where(
                UserPasskey.user_id == current_user.id,
                UserPasskey.church_id == current_user.church_id,
                UserPasskey.revoked_at.is_(None),
            )
            .order_by(UserPasskey.created_at.desc())
        ).all()
    )
    return [_serialize_passkey(pk) for pk in rows]


@router.post("/passkey/register/options")
def passkey_register_options(
    payload: Optional[PasskeyRegisterOptionsRequest] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _ = payload
    try:
        options = create_registration_options_payload(db, current_user)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    db.commit()
    return options


@router.post("/passkey/register/verify", status_code=status.HTTP_201_CREATED)
def passkey_register_verify(
    payload: PasskeyRegisterVerifyRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        passkey = verify_and_store_registration(
            db=db,
            user=current_user,
            credential=payload.credential,
            challenge_id=payload.challenge_id,
            device_label=payload.device_label,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=current_user.branch_id,
            user_id=current_user.id,
            action="auth.passkey_registered",
            table_name="user_passkeys",
            record_id=passkey.id,
            new_value={"device_label": passkey.device_label},
        )
    )
    db.commit()
    return _serialize_passkey(passkey)


@router.delete("/passkeys/{passkey_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_passkey(
    passkey_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    passkey = db.scalar(
        select(UserPasskey).where(
            UserPasskey.id == passkey_id,
            UserPasskey.user_id == current_user.id,
            UserPasskey.church_id == current_user.church_id,
            UserPasskey.revoked_at.is_(None),
        )
    )
    if passkey is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Passkey not found",
        )

    passkey.revoked_at = datetime.now(timezone.utc)
    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=current_user.branch_id,
            user_id=current_user.id,
            action="auth.passkey_revoked",
            table_name="user_passkeys",
            record_id=passkey.id,
        )
    )
    db.commit()


@router.post("/passkey/login/options")
def passkey_login_options(
    payload: Optional[PasskeyLoginOptionsRequest] = None,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    req = payload or PasskeyLoginOptionsRequest()
    church = _resolve_church_for_auth(
        db,
        church_id=req.church_id,
        church_slug=req.church_slug,
    )
    if (req.church_id is not None or _normalize_slug(req.church_slug)) and church is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid church code",
        )

    candidate_users: Optional[list[User]] = None
    if req.identifier and req.identifier.strip():
        matches = _find_users_by_identifier(
            db,
            req.identifier.strip(),
            church_id=church.id if church is not None else None,
        )
        active_matches = [u for u in matches if u.status == "active"]
        if church is None and len(active_matches) > 1:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Account matches multiple churches. Provide your church code to sign in.",
            )
        candidate_users = active_matches or matches

    try:
        options = create_authentication_options_payload(
            db=db,
            candidate_users=candidate_users,
            church_id=church.id if church is not None else None,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    db.commit()
    return options


@router.post("/passkey/login/verify")
def passkey_login_verify(
    response: Response,
    payload: PasskeyLoginVerifyRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    church = _resolve_church_for_auth(
        db,
        church_id=payload.church_id,
        church_slug=payload.church_slug,
    )
    if (payload.church_id is not None or _normalize_slug(payload.church_slug)) and church is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid church code",
        )

    try:
        passkey = verify_authentication_credential(
            db=db,
            credential=payload.credential,
            challenge_id=payload.challenge_id,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
        ) from exc

    if church is not None and passkey.church_id != church.id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Passkey does not belong to the selected church",
        )

    user = db.scalar(
        select(User).where(
            User.id == passkey.user_id,
            User.church_id == passkey.church_id,
        )
    )
    if user is None or user.status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is not active",
        )

    tokens = _issue_session_tokens(db, user)
    db.add(
        AuditLog(
            church_id=user.church_id,
            branch_id=user.branch_id,
            user_id=user.id,
            action="auth.passkey_login",
            table_name="user_passkeys",
            record_id=passkey.id,
            new_value={"device_label": passkey.device_label},
        )
    )
    db.commit()
    _set_refresh_cookie(response, tokens["refresh_token"])
    return tokens


@router.post("/2fa/setup")
def setup_totp_2fa(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    secret = pyotp.random_base32()
    account_label = current_user.email or current_user.phone or str(current_user.id)
    otpauth_url = pyotp.totp.TOTP(secret).provisioning_uri(
        name=account_label,
        issuer_name=TOTP_ISSUER_NAME,
    )

    current_user.totp_secret = secret
    current_user.totp_enabled = False
    db.commit()

    return {
        "secret": secret,
        "manualKey": secret,
        "otpauthUrl": otpauth_url,
    }


@router.post("/2fa/verify")
def verify_totp_2fa(
    payload: TotpCodeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if not current_user.totp_secret:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Start authenticator setup before verifying a code",
        )

    totp = pyotp.TOTP(current_user.totp_secret)
    if not totp.verify(payload.code.strip(), valid_window=1):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid 6-digit authenticator code",
        )

    plain_codes, hashed_codes = _generate_recovery_codes()
    current_user.totp_enabled = True
    current_user.totp_recovery_codes = hashed_codes

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=current_user.branch_id,
            user_id=current_user.id,
            action="auth.2fa_enabled",
            table_name="users",
            record_id=current_user.id,
        )
    )
    db.commit()

    return {
        "enabled": True,
        "recoveryCodes": plain_codes,
    }


@router.post("/2fa/disable")
def disable_totp_2fa(
    payload: TotpCodeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if not current_user.totp_enabled or not current_user.totp_secret:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Authenticator 2FA is not currently enabled",
        )

    if not _verify_totp_or_recovery(current_user, payload.code):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid authenticator or recovery code",
        )

    current_user.totp_enabled = False
    current_user.totp_secret = None
    current_user.totp_recovery_codes = None

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=current_user.branch_id,
            user_id=current_user.id,
            action="auth.2fa_disabled",
            table_name="users",
            record_id=current_user.id,
        )
    )
    db.commit()

    return {"enabled": False}


@router.post("/forgot-password", response_model=ForgotPasswordResponse)
def forgot_password(
    payload: ForgotPasswordRequest,
    db: Session = Depends(get_db),
) -> ForgotPasswordResponse:
    identifier = payload.identifier.strip()
    church = _resolve_church_for_auth(
        db,
        church_id=payload.church_id,
        church_slug=payload.church_slug,
    )
    matches = _find_users_by_identifier(
        db,
        identifier,
        church_id=church.id if church is not None else None,
    )
    active_matches = [u for u in matches if u.status == "active"]

    if church is None and len(active_matches) > 1:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Account matches multiple churches. Provide your church code to reset password.",
        )

    user = active_matches[0] if active_matches else None
    delivered_channel: Optional[str] = None

    if user is not None:
        channel = _select_reset_channel(payload.channel, identifier, user)
        now = datetime.now(timezone.utc)
        church_name, branch_name = _resolve_church_and_branch_names_for_user(db, user)

        if channel == "sms" and user.phone:
            otp_code = _generate_numeric_otp(6)
            otp_hash = hash_opaque_token(f"{user.id}:{otp_code}")

            prior_otps = db.scalars(
                select(AuthToken).where(
                    AuthToken.user_id == user.id,
                    AuthToken.purpose.in_(SMS_OTP_PURPOSES),
                    AuthToken.revoked_at.is_(None),
                )
            ).all()
            for row in prior_otps:
                row.revoked_at = now

            db.add(
                AuthToken(
                    church_id=user.church_id,
                    user_id=user.id,
                    purpose="password_reset_otp",
                    token_hash=otp_hash,
                    expires_at=now + timedelta(minutes=SMS_OTP_EXPIRE_MINUTES),
                    revoked_at=None,
                )
            )
            db.add(
                AuditLog(
                    church_id=user.church_id,
                    branch_id=user.branch_id,
                    user_id=user.id,
                    action="auth.password_reset_otp_requested",
                    table_name="users",
                    record_id=user.id,
                    new_value={"channel": "sms"},
                )
            )
            db.commit()

            try:
                sent = send_password_reset_otp_via_arkesel(
                    phone=user.phone,
                    code=otp_code,
                    expires_minutes=SMS_OTP_EXPIRE_MINUTES,
                    member_name=user.full_name or "Member",
                    church_name=church_name,
                    branch_name=branch_name,
                )
                if sent:
                    delivered_channel = "sms"
            except Exception:
                delivered_channel = None
        elif channel == "email" and user.email:
            raw_reset, token_hash = generate_opaque_token()

            prior_links = db.scalars(
                select(AuthToken).where(
                    AuthToken.user_id == user.id,
                    AuthToken.purpose == "password_reset",
                    AuthToken.revoked_at.is_(None),
                )
            ).all()
            for row in prior_links:
                row.revoked_at = now

            db.add(
                AuthToken(
                    church_id=user.church_id,
                    user_id=user.id,
                    purpose="password_reset",
                    token_hash=token_hash,
                    expires_at=now + timedelta(hours=EMAIL_RESET_EXPIRE_HOURS),
                    revoked_at=None,
                )
            )
            db.add(
                AuditLog(
                    church_id=user.church_id,
                    branch_id=user.branch_id,
                    user_id=user.id,
                    action="auth.password_reset_requested",
                    table_name="users",
                    record_id=user.id,
                    new_value={"channel": "email"},
                )
            )
            db.commit()

            reset_url = f"{FRONTEND_URL}/reset-password?token={raw_reset}"
            try:
                delivery = send_password_reset_via_brevo(
                    member_name=user.full_name or "Member",
                    reset_url=reset_url,
                    email=user.email,
                    phone=None,
                    church_name=church_name,
                    branch_name=branch_name,
                )
                if isinstance(delivery, dict) and delivery.get("email"):
                    delivered_channel = "email"
            except Exception:
                delivered_channel = None

    return ForgotPasswordResponse(
        message="If an active account matches that email or phone, password reset instructions have been sent.",
        delivery_channel=delivered_channel,
    )


@router.post("/reset-password", status_code=status.HTTP_204_NO_CONTENT)
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)) -> None:
    now = datetime.now(timezone.utc)
    stored_token: Optional[AuthToken] = None
    user: Optional[User] = None

    if payload.token and payload.token.strip():
        token_hash = hash_opaque_token(payload.token.strip())
        stored_token = db.scalar(
            select(AuthToken).where(
                AuthToken.token_hash == token_hash,
                AuthToken.purpose == "password_reset",
                AuthToken.revoked_at.is_(None),
            )
        )
        if stored_token is None or stored_token.expires_at <= now:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid or expired reset token",
            )
        user = db.scalar(select(User).where(User.id == stored_token.user_id))
    else:
        identifier = (payload.identifier or "").strip()
        code = (payload.code or "").strip()
        church = _resolve_church_for_auth(
            db,
            church_id=payload.church_id,
            church_slug=payload.church_slug,
        )
        matches = _find_users_by_identifier(
            db,
            identifier,
            church_id=church.id if church is not None else None,
        )
        active_matches = [u for u in matches if u.status == "active"]
        if church is None and len(active_matches) > 1:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Account matches multiple churches. Provide your church code to reset password.",
            )
        user = active_matches[0] if active_matches else None
        if user is not None:
            otp_hash = hash_opaque_token(f"{user.id}:{code}")
            stored_token = db.scalar(
                select(AuthToken).where(
                    AuthToken.user_id == user.id,
                    AuthToken.token_hash == otp_hash,
                    AuthToken.purpose.in_(SMS_OTP_PURPOSES),
                    AuthToken.revoked_at.is_(None),
                )
            )
        if stored_token is None or stored_token.expires_at <= now:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid or expired reset code",
            )

    if user is None or user.status != "active":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User account is inactive or not found",
        )

    validate_strong_password(
        payload.new_password,
        hints=[user.full_name, user.email, user.phone],
    )

    user.password_hash = hash_password(payload.new_password)
    user.must_change_password = False

    active_resets = db.scalars(
        select(AuthToken).where(
            AuthToken.user_id == user.id,
            AuthToken.purpose.in_(("password_reset", "password_reset_otp")),
            AuthToken.revoked_at.is_(None),
        )
    ).all()
    for row in active_resets:
        row.revoked_at = now
    stored_token.revoked_at = now

    db.add(
        AuditLog(
            church_id=user.church_id,
            branch_id=user.branch_id,
            user_id=user.id,
            action="auth.password_reset_completed",
            table_name="users",
            record_id=user.id,
        )
    )
    db.commit()


@router.post("/refresh")
def refresh_tokens(
    response: Response,
    request: Request,
    payload: Optional[RefreshTokenRequest] = None,
    db: Session = Depends(get_db),
) -> dict:
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME) or (
        payload.refresh_token if payload else None
    )
    if not raw_refresh:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing refresh token",
        )

    token_hash = hash_opaque_token(raw_refresh.strip())
    now = datetime.now(timezone.utc)

    stored_token = db.scalar(
        select(AuthToken).where(
            AuthToken.token_hash == token_hash,
            AuthToken.purpose == "refresh",
        )
    )
    if (
        stored_token is None
        or stored_token.revoked_at is not None
        or stored_token.expires_at <= now
    ):
        _clear_refresh_cookie(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid, expired, or revoked refresh token",
        )

    user = db.scalar(select(User).where(User.id == stored_token.user_id))
    if user is None or user.status != "active":
        _clear_refresh_cookie(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is inactive or not found",
        )

    stored_token.revoked_at = now
    tokens = _issue_session_tokens(db, user)
    db.commit()
    _set_refresh_cookie(response, tokens["refresh_token"])
    return tokens


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    response: Response,
    request: Request,
    payload: Optional[RefreshTokenRequest] = None,
    db: Session = Depends(get_db),
) -> None:
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME) or (
        payload.refresh_token if payload else None
    )
    if raw_refresh:
        token_hash = hash_opaque_token(raw_refresh.strip())
        stored_token = db.scalar(
            select(AuthToken).where(
                AuthToken.token_hash == token_hash,
                AuthToken.purpose == "refresh",
                AuthToken.revoked_at.is_(None),
            )
        )
        if stored_token is not None:
            stored_token.revoked_at = datetime.now(timezone.utc)
            db.commit()
    _clear_refresh_cookie(response)


@router.get("/me")
def get_me(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return _build_profile_payload(db, current_user)


@router.post("/accept-invite")
def accept_member_invite(
    response: Response,
    payload: AcceptInviteRequest,
    db: Session = Depends(get_db),
) -> dict:
    token_hash = _hash_invite_token(payload.token.strip())
    invite = db.scalar(select(MemberInvite).where(MemberInvite.token_hash == token_hash))
    if invite is None or not invite.is_valid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This invite link is invalid or has expired",
        )

    user = db.scalar(select(User).where(User.id == invite.user_id))
    if user is None or user.status != "active":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User account is inactive or not found",
        )

    validate_strong_password(
        payload.new_password,
        hints=[user.full_name, user.email, user.phone],
    )

    now = datetime.now(timezone.utc)
    user.password_hash = hash_password(payload.new_password)
    user.must_change_password = False
    invite.used_at = now

    tokens = _issue_session_tokens(db, user)
    db.add(
        AuditLog(
            church_id=user.church_id,
            branch_id=user.branch_id,
            user_id=user.id,
            action="auth.invite_accepted",
            table_name="users",
            record_id=user.id,
            new_value={"member_id": str(invite.member_id)},
        )
    )
    db.commit()
    _set_refresh_cookie(response, tokens["refresh_token"])
    return tokens


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect",
        )

    validate_strong_password(
        payload.new_password,
        hints=[current_user.full_name, current_user.email, current_user.phone],
    )

    current_user.password_hash = hash_password(payload.new_password)
    current_user.must_change_password = False
    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=current_user.branch_id,
            user_id=current_user.id,
            action="auth.password_changed",
            table_name="users",
            record_id=current_user.id,
        )
    )
    db.commit()