from typing import Optional
import uuid

from pydantic import BaseModel, Field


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
    refresh_token: str = Field(..., min_length=1)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=8, max_length=128)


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
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserProfileResponse