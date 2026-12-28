import html
import logging
import os
import re
from typing import Any, Optional

import httpx

logger = logging.getLogger(__name__)

BREVO_EMAIL_URL = "https://api.brevo.com/v3/smtp/email"
BREVO_SMS_URL = "https://api.brevo.com/v3/transactionalSMS/sms"
BREVO_WHATSAPP_URL = "https://api.brevo.com/v3/whatsapp/sendMessage"
ARKESEL_SMS_URL = "https://sms.arkesel.com/api/v2/sms/send"


def _normalize_gh_e164(phone: Optional[str]) -> Optional[str]:
    if not phone:
        return None
    raw = phone.strip()
    digits = re.sub(r"\D+", "", raw)
    if not digits:
        return None
    if digits.startswith("233") and len(digits) == 12:
        return f"+{digits}"
    if len(digits) == 10 and digits.startswith("0"):
        return f"+233{digits[1:]}"
    if len(digits) == 9 and digits[0] in ("2", "5"):
        return f"+233{digits}"
    return f"+{digits}" if not raw.startswith("+") else raw


def _parse_enabled_channels() -> set[str]:
    raw = os.getenv("INVITE_CHANNELS", "email,sms")
    return {c.strip().lower() for c in raw.split(",") if c.strip()}


def _parse_whatsapp_template_id(raw_value: str) -> Optional[int]:
    cleaned = (raw_value or "").strip()
    if not cleaned:
        return None
    try:
        return int(cleaned)
    except ValueError:
        logger.warning("Invalid BREVO_WHATSAPP_TEMPLATE_ID '%s'; expected integer", cleaned)
        return None


def _format_portal_label(
    church_name: Optional[str] = None,
    branch_name: Optional[str] = None,
) -> str:
    clean_church = (church_name or "").strip()
    clean_branch = (branch_name or "").strip()
    if clean_church and clean_branch:
        return f"{clean_church} ({clean_branch})"
    if clean_church:
        return clean_church
    if clean_branch:
        return clean_branch
    return "VineYard"


def _post_json(
    client: httpx.Client,
    *,
    url: str,
    headers: dict[str, str],
    payload: dict[str, Any],
    provider: str,
    channel: str,
    purpose: str,
    target: str,
) -> bool:
    try:
        resp = client.post(url, headers=headers, json=payload)
    except Exception as exc:
        logger.warning(
            "%s %s (%s) request error for %s: %s",
            provider,
            channel,
            purpose,
            target,
            exc,
        )
        return False

    if resp.is_success:
        logger.info(
            "%s %s (%s) accepted for %s (status=%s, body=%s)",
            provider,
            channel,
            purpose,
            target,
            resp.status_code,
            resp.text[:500],
        )
        return True

    logger.warning(
        "%s %s (%s) rejected for %s (status=%s, body=%s)",
        provider,
        channel,
        purpose,
        target,
        resp.status_code,
        resp.text[:1000],
    )
    return False


def send_auth_link_via_brevo(
    *,
    purpose: str,
    recipient_name: str,
    action_url: str,
    email: Optional[str] = None,
    phone: Optional[str] = None,
    church_name: Optional[str] = None,
    branch_name: Optional[str] = None,
) -> dict[str, bool]:
    api_key = os.getenv("BREVO_API_KEY", "").strip()
    sender_email = os.getenv("BREVO_SENDER_EMAIL", "").strip()
    sender_name = os.getenv("BREVO_SENDER_NAME", "The VineYard").strip()

    sms_provider = os.getenv("SMS_PROVIDER", "arkesel").strip().lower()
    arkesel_api_key = os.getenv("ARKESEL_API_KEY", "").strip()
    arkesel_sender = (
        os.getenv("ARKESEL_SENDER_ID")
        or os.getenv("BREVO_SMS_SENDER")
        or "VineYard"
    ).strip()[:11]

    whatsapp_sender = os.getenv("BREVO_WHATSAPP_SENDER", "").strip()
    whatsapp_template_id = _parse_whatsapp_template_id(
        os.getenv("BREVO_WHATSAPP_TEMPLATE_ID", "")
    )

    enabled = _parse_enabled_channels()
    sent = {"email": False, "sms": False, "whatsapp": False}

    portal_label = _format_portal_label(church_name, branch_name)
    display_name = (recipient_name or "Member").strip()
    is_reset = purpose == "password_reset"

    subject = (
        f"Reset Your {portal_label} Member Portal Password"
        if is_reset
        else f"Activate Your {portal_label} Member Portal Account"
    )
    cta_label = "Reset Your Password" if is_reset else "Set Your Portal Password"
    intro_line = (
        f"We received a request to reset the password for your {portal_label} member portal."
        if is_reset
        else f"set your password to access your {portal_label} member portal:"
    )
    sms_text = (
        f"VineYard: Reset your {portal_label} member portal password here: {action_url}"
        if is_reset
        else (
            f"Hi {display_name}, set your password to access your "
            f"{portal_label} member portal: {action_url}"
        )
    )

    e164_phone = _normalize_gh_e164(phone)
    safe_name = html.escape(display_name)
    safe_portal_label = html.escape(portal_label)
    safe_url = html.escape(action_url, quote=True)

    with httpx.Client(timeout=10.0) as client:
        # 1. Email via Brevo
        if "email" in enabled and email:
            if not api_key:
                logger.info("BREVO_API_KEY not set; %s email skipped for %s", purpose, email)
            elif not sender_email:
                logger.warning("BREVO_SENDER_EMAIL not set; skipping Brevo email for %s", email)
            else:
                email_headers = {
                    "api-key": api_key,
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                }
                email_body_line = (
                    f"<p>{html.escape(intro_line)}</p>"
                    if is_reset
                    else (
                        f"<p>Hi {safe_name}, set your password to access your "
                        f"<strong>{safe_portal_label}</strong> member portal:</p>"
                    )
                )
                email_greeting = "" if not is_reset else f"<p>Hello {safe_name},</p>"
                email_payload = {
                    "sender": {
                        "name": (church_name or sender_name or "The VineYard").strip(),
                        "email": sender_email,
                    },
                    "to": [{"email": email.strip(), "name": display_name}],
                    "subject": subject,
                    "htmlContent": (
                        f"{email_greeting}"
                        f"{email_body_line}"
                        f'<p><a href="{safe_url}">{html.escape(cta_label)}</a></p>'
                    ),
                }
                sent["email"] = _post_json(
                    client,
                    url=BREVO_EMAIL_URL,
                    headers=email_headers,
                    payload=email_payload,
                    provider="Brevo",
                    channel="email",
                    purpose=purpose,
                    target=email.strip(),
                )

        # 2. SMS via Arkesel (default) or Brevo
        if "sms" in enabled and e164_phone:
            if sms_provider == "brevo":
                if not api_key:
                    logger.info("BREVO_API_KEY not set; %s SMS skipped for %s", purpose, e164_phone)
                else:
                    brevo_headers = {
                        "api-key": api_key,
                        "Content-Type": "application/json",
                        "Accept": "application/json",
                    }
                    sms_payload = {
                        "sender": arkesel_sender,
                        "recipient": e164_phone,
                        "content": sms_text,
                        "type": "transactional",
                    }
                    sent["sms"] = _post_json(
                        client,
                        url=BREVO_SMS_URL,
                        headers=brevo_headers,
                        payload=sms_payload,
                        provider="Brevo",
                        channel="sms",
                        purpose=purpose,
                        target=e164_phone,
                    )
            else:
                if not arkesel_api_key:
                    logger.info(
                        "ARKESEL_API_KEY not set; %s link generated: %s",
                        purpose,
                        action_url,
                    )
                else:
                    arkesel_headers = {
                        "api-key": arkesel_api_key,
                        "Content-Type": "application/json",
                        "Accept": "application/json",
                    }
                    arkesel_payload = {
                        "sender": arkesel_sender,
                        "message": sms_text,
                        "recipients": [e164_phone],
                    }
                    sent["sms"] = _post_json(
                        client,
                        url=ARKESEL_SMS_URL,
                        headers=arkesel_headers,
                        payload=arkesel_payload,
                        provider="Arkesel",
                        channel="sms",
                        purpose=purpose,
                        target=e164_phone,
                    )

        # 3. WhatsApp via Brevo (when sender & template are configured)
        if "whatsapp" in enabled and e164_phone and whatsapp_sender and whatsapp_template_id:
            if not api_key:
                logger.info("BREVO_API_KEY not set; %s WhatsApp skipped for %s", purpose, e164_phone)
            else:
                wa_headers = {
                    "api-key": api_key,
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                }
                wa_payload = {
                    "senderNumber": whatsapp_sender,
                    "contactNumbers": [e164_phone.lstrip("+")],
                    "templateId": whatsapp_template_id,
                    "params": {
                        "NAME": display_name,
                        "CHURCH_NAME": (church_name or "").strip(),
                        "BRANCH_NAME": (branch_name or "").strip(),
                        "PORTAL_LABEL": portal_label,
                        "INVITE_URL": action_url,
                        "ACTION_URL": action_url,
                        "PURPOSE": purpose,
                    },
                }
                sent["whatsapp"] = _post_json(
                    client,
                    url=BREVO_WHATSAPP_URL,
                    headers=wa_headers,
                    payload=wa_payload,
                    provider="Brevo",
                    channel="whatsapp",
                    purpose=purpose,
                    target=e164_phone,
                )

    return sent


def send_member_invite_via_brevo(
    *,
    member_name: str,
    invite_url: str,
    email: Optional[str] = None,
    phone: Optional[str] = None,
    church_name: Optional[str] = None,
    branch_name: Optional[str] = None,
) -> dict[str, bool]:
    return send_auth_link_via_brevo(
        purpose="member_invite",
        recipient_name=member_name,
        action_url=invite_url,
        email=email,
        phone=phone,
        church_name=church_name,
        branch_name=branch_name,
    )


def send_password_reset_via_brevo(
    *,
    member_name: str,
    reset_url: str,
    email: Optional[str] = None,
    phone: Optional[str] = None,
    church_name: Optional[str] = None,
    branch_name: Optional[str] = None,
) -> dict[str, bool]:
    return send_auth_link_via_brevo(
        purpose="password_reset",
        recipient_name=member_name,
        action_url=reset_url,
        email=email,
        phone=phone,
        church_name=church_name,
        branch_name=branch_name,
    )


def send_password_reset_otp_via_arkesel(
    *,
    phone: Optional[str],
    code: str,
    expires_minutes: int = 15,
    member_name: str = "Member",
    church_name: Optional[str] = None,
    branch_name: Optional[str] = None,
) -> bool:
    e164_phone = _normalize_gh_e164(phone)
    if not e164_phone:
        return False

    enabled = _parse_enabled_channels()
    if "sms" not in enabled:
        logger.info("SMS disabled in INVITE_CHANNELS; password reset OTP skipped for %s", e164_phone)
        return False

    sms_provider = os.getenv("SMS_PROVIDER", "arkesel").strip().lower()
    sender = (
        os.getenv("ARKESEL_SENDER_ID")
        or os.getenv("BREVO_SMS_SENDER")
        or "VineYard"
    ).strip()[:11]
    portal_label = _format_portal_label(church_name, branch_name)
    message = (
        f"{portal_label}: Hi {member_name}, your password reset code is {code}. "
        f"It expires in {expires_minutes} minutes."
    )

    try:
        with httpx.Client(timeout=10.0) as client:
            if sms_provider == "brevo":
                api_key = os.getenv("BREVO_API_KEY", "").strip()
                if not api_key:
                    logger.info(
                        "BREVO_API_KEY not set; password reset OTP SMS skipped for %s",
                        e164_phone,
                    )
                    return False
                return _post_json(
                    client,
                    url=BREVO_SMS_URL,
                    headers={
                        "api-key": api_key,
                        "Content-Type": "application/json",
                        "Accept": "application/json",
                    },
                    payload={
                        "sender": sender,
                        "recipient": e164_phone,
                        "content": message,
                        "type": "transactional",
                    },
                    provider="Brevo",
                    channel="sms",
                    purpose="password_reset_otp",
                    target=e164_phone,
                )

            arkesel_api_key = os.getenv("ARKESEL_API_KEY", "").strip()
            if not arkesel_api_key:
                logger.info(
                    "ARKESEL_API_KEY not set; password reset OTP generated for %s",
                    e164_phone,
                )
                return False

            return _post_json(
                client,
                url=ARKESEL_SMS_URL,
                headers={
                    "api-key": arkesel_api_key,
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                },
                payload={
                    "sender": sender,
                    "message": message,
                    "recipients": [e164_phone],
                },
                provider="Arkesel",
                channel="sms",
                purpose="password_reset_otp",
                target=e164_phone,
            )
    except httpx.HTTPError as exc:
        logger.warning(
            "Password reset OTP SMS request failed (%s) for %s: %s",
            sms_provider,
            e164_phone,
            exc,
        )
        return False