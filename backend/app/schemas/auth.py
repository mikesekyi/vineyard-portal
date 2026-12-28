from typing import Literal, Optional
import uuid

from pydantic import BaseModel, Field, model_validator


class LoginRequest(BaseModel):
    identifier: str = Field(..., min_length=1, description="Email or phone number")
    password: str = Field(..., min_length=1)
    church_slug: Optional[str] = Field(
        default=None,
        max_length=120,
        description="Optional church slug/code to disambiguate accounts across churches",
    )
    church_id: Optional[uuid.UUID] = Field(
        default=None,
        description="Optional church UUID to disambiguate accounts across churches",
    )


class RefreshTokenRequest(BaseModel):
    refresh_token: Optional[str] = Field(default=None, min_length=1)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=8, max_length=128)


class ForgotPasswordRequest(BaseModel):
    identifier: str = Field(..., min_length=1, description="Email or phone number")
    channel: Literal["auto", "email", "sms"] = Field(
        default="auto",
        description="Delivery channel preference; auto uses email for addresses and SMS for phones",
    )
    church_slug: Optional[str] = Field(
        default=None,
        max_length=120,
        description="Optional church slug/code to disambiguate accounts across churches",
    )
    church_id: Optional[uuid.UUID] = Field(
        default=None,
        description="Optional church UUID to disambiguate accounts across churches",
    )


class ForgotPasswordResponse(BaseModel):
    message: str
    delivery_channel: Optional[Literal["email", "sms"]] = None


class ResetPasswordRequest(BaseModel):
    token: Optional[str] = Field(
        default=None,
        min_length=1,
        description="Long opaque reset token from a Brevo email link",
    )
    identifier: Optional[str] = Field(
        default=None,
        min_length=1,
        description="Email or phone number (required when resetting with an SMS OTP code)",
    )
    code: Optional[str] = Field(
        default=None,
        min_length=4,
        max_length=12,
        description="Short OTP/reset code delivered via Arkesel SMS",
    )
    new_password: str = Field(..., min_length=8, max_length=128)
    church_slug: Optional[str] = Field(
        default=None,
        max_length=120,
        description="Optional church slug/code to disambiguate accounts across churches",
    )
    church_id: Optional[uuid.UUID] = Field(
        default=None,
        description="Optional church UUID to disambiguate accounts across churches",
    )

    @model_validator(mode="after")
    def validate_reset_credential(self) -> "ResetPasswordRequest":
        has_token = bool(self.token and self.token.strip())
        has_code_pair = bool(
            self.code and self.code.strip() and self.identifier and self.identifier.strip()
        )
        if not has_token and not has_code_pair:
            raise ValueError(
                "Provide either a reset token (email link) or both identifier and code (SMS OTP)."
            )
        return self


class UserProfileResponse(BaseModel):
    id: uuid.UUID
    church_id: uuid.UUID
    church_name: Optional[str] = None
    church_slug: Optional[str] = None
    branch_id: Optional[uuid.UUID] = None
    role_id: uuid.UUID
    full_name: str
    email: Optional[str] = None
    phone: Optional[str] = None
    must_change_password: bool
    status: str

    model_config = {"from_attributes": True}


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: Optional[str] = None
    token_type: str = "bearer"
    expires_in: int
    user: UserProfileResponse