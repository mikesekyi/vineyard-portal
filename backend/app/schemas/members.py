from datetime import date, datetime
from typing import Literal, Optional
import uuid

from pydantic import BaseModel, ConfigDict, Field, model_validator

MembershipStatus = Literal["active", "inactive", "deactivated"]
FamilyRole = Literal["head", "spouse", "child", "dependent", "other"]


class FamilyGroupCreate(BaseModel):
    branch_id: uuid.UUID
    family_name: str = Field(..., min_length=1, max_length=150)
    notes: Optional[str] = None


class FamilyGroupResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    church_id: uuid.UUID
    branch_id: uuid.UUID
    family_name: str
    notes: Optional[str] = None


class FamilyMemberSummary(BaseModel):
    id: uuid.UUID
    first_name: str
    other_names: Optional[str] = None
    last_name: str
    full_name: str
    family_role: Optional[str] = None
    date_of_birth: Optional[date] = None
    gender: Optional[str] = None
    country_code: str = "+233"
    phone: Optional[str] = None
    membership_status: str = "active"
    has_login: bool = False


class DepartmentCreate(BaseModel):
    branch_id: uuid.UUID
    name: str = Field(..., min_length=2, max_length=150)
    description: Optional[str] = None


class DepartmentUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    description: Optional[str] = None


class DepartmentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    church_id: uuid.UUID
    branch_id: uuid.UUID
    name: str
    description: Optional[str] = None


class MemberCreate(BaseModel):
    branch_id: uuid.UUID
    user_id: Optional[uuid.UUID] = None
    family_id: Optional[uuid.UUID] = None
    family_role: Optional[FamilyRole] = None
    first_name: str = Field(..., min_length=1, max_length=100)
    other_names: Optional[str] = Field(default=None, max_length=150)
    last_name: str = Field(..., min_length=1, max_length=100)
    country_code: str = Field(default="+233", min_length=2, max_length=8)
    phone: Optional[str] = Field(default=None, max_length=20)
    email: Optional[str] = Field(default=None, max_length=255)
    gender: Optional[str] = Field(default=None, max_length=20)
    date_of_birth: Optional[date] = None
    address: Optional[str] = None
    emergency_contact_name: Optional[str] = Field(default=None, max_length=200)
    emergency_contact_country_code: Optional[str] = Field(default="+233", max_length=8)
    emergency_contact_phone: Optional[str] = Field(default=None, max_length=20)
    membership_status: MembershipStatus = "active"
    inactive_reason: Optional[str] = Field(default=None, max_length=500)


class MemberUpdate(BaseModel):
    branch_id: Optional[uuid.UUID] = None
    user_id: Optional[uuid.UUID] = None
    family_id: Optional[uuid.UUID] = None
    family_role: Optional[FamilyRole] = None
    first_name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    other_names: Optional[str] = Field(default=None, max_length=150)
    last_name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    country_code: Optional[str] = Field(default=None, min_length=2, max_length=8)
    phone: Optional[str] = Field(default=None, max_length=20)
    email: Optional[str] = Field(default=None, max_length=255)
    gender: Optional[str] = Field(default=None, max_length=20)
    date_of_birth: Optional[date] = None
    address: Optional[str] = None
    emergency_contact_name: Optional[str] = Field(default=None, max_length=200)
    emergency_contact_country_code: Optional[str] = Field(default=None, max_length=8)
    emergency_contact_phone: Optional[str] = Field(default=None, max_length=20)
    membership_status: Optional[MembershipStatus] = None
    inactive_reason: Optional[str] = Field(default=None, max_length=500)


class MemberResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    church_id: uuid.UUID
    branch_id: uuid.UUID
    user_id: Optional[uuid.UUID] = None
    family_id: Optional[uuid.UUID] = None
    family_role: Optional[str] = None
    family_name: Optional[str] = None
    family_members: list[FamilyMemberSummary] = []
    first_name: str
    other_names: Optional[str] = None
    last_name: str
    country_code: str = "+233"
    phone: Optional[str] = None
    email: Optional[str] = None
    gender: Optional[str] = None
    date_of_birth: Optional[date] = None
    address: Optional[str] = None
    emergency_contact_name: Optional[str] = None
    emergency_contact_country_code: Optional[str] = None
    emergency_contact_phone: Optional[str] = None
    membership_status: str
    inactive_reason: Optional[str] = None
    qr_token: Optional[str] = None
    qr_payload: Optional[str] = None
    invite_url: Optional[str] = None
    invite_delivery: Optional[dict[str, bool]] = None
    invite_status: str = "no_account"
    password_set: bool = False
    invited_at: Optional[datetime] = None
    invite_expires_at: Optional[datetime] = None
    invite_accepted_at: Optional[datetime] = None
    created_at: Optional[datetime] = None

    @model_validator(mode="after")
    def populate_qr_payload(self) -> "MemberResponse":
        if not self.qr_payload and self.qr_token:
            self.qr_payload = f"VY-MEM:{self.id}:{self.qr_token}"
        return self


class MemberDepartmentAssign(BaseModel):
    department_id: uuid.UUID
    role: str = Field(default="member", pattern="^(hod|assistant_hod|coordinator|member)$")
    is_primary: bool = False


class MemberDepartmentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    church_id: uuid.UUID
    member_id: uuid.UUID
    department_id: uuid.UUID
    department_name: Optional[str] = None
    branch_id: Optional[uuid.UUID] = None
    role: str = "member"
    is_primary: bool = False
    created_at: Optional[datetime] = None