from datetime import datetime
from typing import Optional
import uuid

from pydantic import BaseModel, EmailStr, Field


class RoleResponse(BaseModel):
    id: uuid.UUID
    church_id: Optional[uuid.UUID] = None
    name: str
    description: Optional[str] = None
    permissions: list[str] = Field(default_factory=list)
    is_system: bool = False

    model_config = {"from_attributes": True}


class BranchCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    address: Optional[str] = None
    phone: Optional[str] = Field(default=None, max_length=20)
    currency: Optional[str] = Field(default="GHS", min_length=2, max_length=10)
    timezone: Optional[str] = Field(default=None, max_length=100)
    is_main: bool = False


class BranchUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=150)
    address: Optional[str] = None
    phone: Optional[str] = Field(default=None, max_length=20)
    currency: Optional[str] = Field(default=None, min_length=2, max_length=10)
    timezone: Optional[str] = Field(default=None, max_length=100)
    is_main: Optional[bool] = None
    status: Optional[str] = Field(default=None, pattern="^(active|inactive)$")


class BranchResponse(BaseModel):
    id: uuid.UUID
    church_id: uuid.UUID
    name: str
    address: Optional[str] = None
    phone: Optional[str] = None
    currency: str
    timezone: Optional[str] = None
    is_main: bool
    status: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class UserCreate(BaseModel):
    full_name: str = Field(..., min_length=1, max_length=255)
    email: Optional[EmailStr] = None
    phone: Optional[str] = Field(default=None, max_length=20)
    password: str = Field(..., min_length=8, max_length=128)
    role_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    must_change_password: bool = True


class UserUpdate(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    email: Optional[EmailStr] = None
    phone: Optional[str] = Field(default=None, max_length=20)
    role_id: Optional[uuid.UUID] = None
    branch_id: Optional[uuid.UUID] = None
    status: Optional[str] = Field(default=None, pattern="^(active|inactive|suspended)$")


class UserAdminResponse(BaseModel):
    id: uuid.UUID
    church_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    role_id: uuid.UUID
    full_name: str
    email: Optional[str] = None
    phone: Optional[str] = None
    must_change_password: bool
    status: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}