from typing import Literal, Optional

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "VineYard"
    ENVIRONMENT: str = "production"
    FRONTEND_URL: str = "http://localhost:5173"
    ALLOWED_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"
    ENABLE_DOCS: bool = False
    ENFORCE_COOKIE_ORIGIN_CHECK: bool = True

    DATABASE_URL: str
    JWT_SECRET_KEY: str
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # Refresh Cookie Security
    REFRESH_COOKIE_NAME: str = "vy_refresh_token"
    COOKIE_DOMAIN: Optional[str] = None
    COOKIE_SAMESITE: Literal["lax", "strict", "none"] = "none"
    COOKIE_SECURE: bool = True

    # Invites / SMS / Brevo / Arkesel
    BREVO_SMS_SENDER: Optional[str] = None
    INVITE_CHANNELS: str = "email,sms"
    SMS_PROVIDER: Optional[str] = None
    ARKESEL_API_KEY: Optional[str] = None
    ARKESEL_SENDER_ID: Optional[str] = None

    # Web Push / VAPID
    VAPID_PUBLIC_KEY: Optional[str] = None
    VAPID_PRIVATE_KEY: Optional[str] = None
    VAPID_SUBJECT: Optional[str] = None

    # WebAuthn / Passkeys (Fingerprint / Biometric Login)
    WEBAUTHN_RP_ID: str = "localhost"
    WEBAUTHN_RP_NAME: str = "The VineYard"
    WEBAUTHN_ALLOWED_ORIGINS: Optional[str] = None
    WEBAUTHN_CHALLENGE_TTL_SECONDS: int = 300
    WEBAUTHN_USER_VERIFICATION: Literal["required", "preferred", "discouraged"] = "preferred"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def allowed_origins_list(self) -> list[str]:
        origins = [
            origin.strip().rstrip("/")
            for origin in self.ALLOWED_ORIGINS.split(",")
            if origin.strip()
        ]
        return origins or ["http://localhost:5173", "http://127.0.0.1:5173"]

    @property
    def webauthn_origins_list(self) -> list[str]:
        raw = self.WEBAUTHN_ALLOWED_ORIGINS or self.ALLOWED_ORIGINS
        origins = [
            origin.strip().rstrip("/")
            for origin in raw.split(",")
            if origin.strip()
        ]
        if origins:
            return origins
        frontend = self.FRONTEND_URL.strip().rstrip("/")
        return [frontend] if frontend else ["http://localhost:5173"]

    @property
    def normalized_cookie_domain(self) -> Optional[str]:
        if not self.COOKIE_DOMAIN:
            return None
        cleaned = self.COOKIE_DOMAIN.strip()
        return cleaned or None


settings = Settings()