import logging
import os
import re
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

BREVO_EMAIL_URL = "https://api.brevo.com/v3/smtp/email"
BREVO_SMS_URL = "https://api.brevo.com/v3/transactionalSMS/sms"


def _normalize_phone_e164(phone: Optional[str]) -> Optional[str]:
    if not phone:
        return None
    cleaned = re.sub(r"[^\d+]", "", phone.strip())
    if not cleaned:
        return None
    if not cleaned.startswith("+"):
        # Adjust default country code if local numbers are entered without '+'
        cleaned = f"+{cleaned}"
    return cleaned


def send_member_invite_via_brevo(
    *,
    member_name: str,
    invite_url: str,
    email: Optional[str] = None,
    phone: Optional[str] = None,
) -> dict[str, bool]:
    api_key = os.getenv("BREVO_API_KEY", "").strip()
    sender_email = os.getenv("BREVO_SENDER_EMAIL", "").strip()
    sender_name = os.getenv("BREVO_SENDER_NAME", "VineYard Church").strip()
    sms_sender = os.getenv("BREVO_SMS_SENDER", "VineYard").strip()

    sent = {"email": False, "sms": False}
    if not api_key:
        logger.info("BREVO_API_KEY not set; invite link generated: %s", invite_url)
        return sent

    headers = {
        "api-key": api_key,
        "Content-Type": "application/json",
        "Accept": "application/json",
    }

    with httpx.Client(timeout=10.0) as client:
        if email:
            email_payload = {
                "sender": {"name": sender_name, "email": sender_email or "noreply@vineyard.local"},
                "to": [{"email": email.strip(), "name": member_name}],
                "subject": "Activate Your VineYard Member Portal Account",
                "htmlContent": (
                    f"<p>Hello {member_name},</p>"
                    f"<p>Your VineYard member portal account has been created. "
                    f"Click the link below to set your password and access your portal and check-in QR pass:</p>"
                    f'<p><a href="{invite_url}">Set Your Portal Password</a></p>'
                    f"<p>This link expires in 48 hours and can only be used once.</p>"
                ),
            }
            try:
                resp = client.post(BREVO_EMAIL_URL, headers=headers, json=email_payload)
                resp.raise_for_status()
                sent["email"] = True
            except Exception as exc:
                logger.warning("Brevo email invite failed for %s: %s", email, exc)

        e164_phone = _normalize_phone_e164(phone)
        if e164_phone:
            sms_payload = {
                "sender": sms_sender,
                "recipient": e164_phone,
                "content": f"VineYard: Hi {member_name}, set your portal password here: {invite_url}",
                "type": "transactional",
            }
            try:
                resp = client.post(BREVO_SMS_URL, headers=headers, json=sms_payload)
                resp.raise_for_status()
                sent["sms"] = True
            except Exception as exc:
                logger.warning("Brevo SMS invite failed for %s: %s", e164_phone, exc)

    return sent