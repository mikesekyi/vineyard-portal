from datetime import datetime, timedelta, timezone
import json
from typing import Any, Optional
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from app.core.config import settings
from app.models.user import User, UserPasskey, WebAuthnChallenge


def _uv_requirement() -> UserVerificationRequirement:
    value = (settings.WEBAUTHN_USER_VERIFICATION or "preferred").lower()
    if value == "required":
        return UserVerificationRequirement.REQUIRED
    if value == "discouraged":
        return UserVerificationRequirement.DISCOURAGED
    return UserVerificationRequirement.PREFERRED


def _challenge_expiry() -> datetime:
    ttl = max(30, int(settings.WEBAUTHN_CHALLENGE_TTL_SECONDS or 300))
    return datetime.now(timezone.utc) + timedelta(seconds=ttl)


def create_registration_options_payload(
    db: Session,
    user: User,
) -> dict[str, Any]:
    existing = list(
        db.scalars(
            select(UserPasskey).where(
                UserPasskey.user_id == user.id,
                UserPasskey.church_id == user.church_id,
                UserPasskey.revoked_at.is_(None),
            )
        )
    )
    exclude_credentials = [
        PublicKeyCredentialDescriptor(id=base64url_to_bytes(pk.credential_id))
        for pk in existing
    ]

    user_name = (user.email or user.phone or str(user.id)).strip()
    options = generate_registration_options(
        rp_id=settings.WEBAUTHN_RP_ID,
        rp_name=settings.WEBAUTHN_RP_NAME,
        user_id=user.id.bytes,
        user_name=user_name,
        user_display_name=user.full_name or user_name,
        exclude_credentials=exclude_credentials,
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.PREFERRED,
            user_verification=_uv_requirement(),
        ),
    )

    challenge_b64 = bytes_to_base64url(options.challenge)
    record = WebAuthnChallenge(
        church_id=user.church_id,
        user_id=user.id,
        purpose="registration",
        challenge=challenge_b64,
        expires_at=_challenge_expiry(),
    )
    db.add(record)
    db.flush()

    payload = json.loads(options_to_json(options))
    payload["challenge_id"] = str(record.id)
    return payload


def verify_and_store_registration(
    db: Session,
    user: User,
    credential: dict[str, Any],
    challenge_id: Optional[str] = None,
    device_label: Optional[str] = None,
) -> UserPasskey:
    now = datetime.now(timezone.utc)
    challenge_row = _consume_challenge(
        db=db,
        purpose="registration",
        challenge_id=challenge_id,
        user_id=user.id,
        now=now,
    )

    verification = verify_registration_response(
        credential=credential,
        expected_challenge=base64url_to_bytes(challenge_row.challenge),
        expected_origin=settings.webauthn_origins_list,
        expected_rp_id=settings.WEBAUTHN_RP_ID,
        require_user_verification=(_uv_requirement() == UserVerificationRequirement.REQUIRED),
    )

    credential_id_b64 = bytes_to_base64url(verification.credential_id)
    public_key_b64 = bytes_to_base64url(verification.credential_public_key)

    existing = db.scalar(
        select(UserPasskey).where(UserPasskey.credential_id == credential_id_b64)
    )
    if existing is not None:
        if existing.user_id != user.id or existing.church_id != user.church_id:
            raise ValueError("Passkey credential is already registered to another account.")
        existing.public_key = public_key_b64
        existing.sign_count = verification.sign_count
        existing.revoked_at = None
        if device_label:
            existing.device_label = device_label[:120]
        passkey = existing
    else:
        transports = None
        resp = credential.get("response") if isinstance(credential, dict) else None
        if isinstance(resp, dict) and isinstance(resp.get("transports"), list):
            transports = [str(t) for t in resp["transports"]]

        attachment = (
            credential.get("authenticatorAttachment")
            if isinstance(credential, dict)
            else None
        )
        passkey = UserPasskey(
            church_id=user.church_id,
            user_id=user.id,
            credential_id=credential_id_b64,
            public_key=public_key_b64,
            sign_count=verification.sign_count,
            transports=transports,
            device_label=(device_label or "").strip()[:120] or None,
            authenticator_attachment=str(attachment)[:32] if attachment else None,
        )
        db.add(passkey)

    db.flush()
    return passkey


def create_authentication_options_payload(
    db: Session,
    candidate_users: Optional[list[User]] = None,
    church_id: Optional[uuid.UUID] = None,
) -> dict[str, Any]:
    allow_credentials: Optional[list[PublicKeyCredentialDescriptor]] = None
    target_user_id: Optional[uuid.UUID] = None

    if candidate_users:
        user_ids = [u.id for u in candidate_users]
        if len(candidate_users) == 1:
            target_user_id = candidate_users[0].id
        passkeys = list(
            db.scalars(
                select(UserPasskey).where(
                    UserPasskey.user_id.in_(user_ids),
                    UserPasskey.revoked_at.is_(None),
                )
            )
        )
        allow_credentials = [
            PublicKeyCredentialDescriptor(id=base64url_to_bytes(pk.credential_id))
            for pk in passkeys
        ]

    options = generate_authentication_options(
        rp_id=settings.WEBAUTHN_RP_ID,
        allow_credentials=allow_credentials,
        user_verification=_uv_requirement(),
    )

    challenge_b64 = bytes_to_base64url(options.challenge)
    record = WebAuthnChallenge(
        church_id=church_id,
        user_id=target_user_id,
        purpose="authentication",
        challenge=challenge_b64,
        expires_at=_challenge_expiry(),
    )
    db.add(record)
    db.flush()

    payload = json.loads(options_to_json(options))
    payload["challenge_id"] = str(record.id)
    return payload


def verify_authentication_credential(
    db: Session,
    credential: dict[str, Any],
    challenge_id: Optional[str] = None,
) -> UserPasskey:
    now = datetime.now(timezone.utc)
    challenge_row = _consume_challenge(
        db=db,
        purpose="authentication",
        challenge_id=challenge_id,
        user_id=None,
        now=now,
    )

    cred_id = str(credential.get("id") or credential.get("rawId") or "").strip()
    if not cred_id:
        raise ValueError("Missing passkey credential ID.")

    passkey = db.scalar(
        select(UserPasskey).where(
            UserPasskey.credential_id == cred_id,
            UserPasskey.revoked_at.is_(None),
        )
    )
    if passkey is None:
        raise ValueError("Passkey credential not found or revoked.")

    verification = verify_authentication_response(
        credential=credential,
        expected_challenge=base64url_to_bytes(challenge_row.challenge),
        expected_origin=settings.webauthn_origins_list,
        expected_rp_id=settings.WEBAUTHN_RP_ID,
        credential_public_key=base64url_to_bytes(passkey.public_key),
        credential_current_sign_count=int(passkey.sign_count),
        require_user_verification=(_uv_requirement() == UserVerificationRequirement.REQUIRED),
    )

    passkey.sign_count = verification.new_sign_count
    passkey.last_used_at = now
    db.flush()
    return passkey


def _consume_challenge(
    db: Session,
    purpose: str,
    challenge_id: Optional[str],
    user_id: Optional[uuid.UUID],
    now: datetime,
) -> WebAuthnChallenge:
    if not challenge_id:
        raise ValueError("Missing WebAuthn challenge_id.")
    try:
        parsed_id = uuid.UUID(challenge_id)
    except ValueError as exc:
        raise ValueError("Invalid WebAuthn challenge_id.") from exc

    stmt = select(WebAuthnChallenge).where(
        WebAuthnChallenge.id == parsed_id,
        WebAuthnChallenge.purpose == purpose,
    )
    if user_id is not None:
        stmt = stmt.where(WebAuthnChallenge.user_id == user_id)

    row = db.scalar(stmt)
    if row is None or row.used_at is not None:
        raise ValueError("WebAuthn challenge is invalid or already used.")
    if row.expires_at <= now:
        raise ValueError("WebAuthn challenge has expired.")

    row.used_at = now
    return row