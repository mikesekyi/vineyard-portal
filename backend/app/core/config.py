from typing import Optional

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "VineYard"
    DATABASE_URL: str
    JWT_SECRET_KEY: str
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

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

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()