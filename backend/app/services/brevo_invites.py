def send_password_reset_otp_via_arkesel(
    *,
    phone: Optional[str],
    code: str,
    expires_minutes: int = 15,
    member_name: str = "Member",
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
    message = (
        f"VineYard: Hi {member_name}, your password reset code is {code}. "
        f"It expires in {expires_minutes} minutes."
    )

    with httpx.Client(timeout=10.0) as client:
        if sms_provider == "brevo":
            api_key = os.getenv("BREVO_API_KEY", "").strip()
            if not api_key:
                logger.info("BREVO_API_KEY not set; password reset OTP SMS skipped for %s", e164_phone)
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
            logger.info("ARKESEL_API_KEY not set; password reset OTP generated for %s", e164_phone)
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