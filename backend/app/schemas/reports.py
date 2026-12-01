from datetime import date, datetime
from decimal import Decimal
from typing import Any, Optional
import uuid

from pydantic import BaseModel, EmailStr, Field


class ChurchResponse(BaseModel):
    id: uuid.UUID
    name: str
    address: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    logo_url: Optional[str] = None
    currency: str
    timezone: str
    receipt_sequence: int
    status: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class ChurchUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    address: Optional[str] = None
    phone: Optional[str] = Field(default=None, max_length=20)
    email: Optional[EmailStr] = None
    logo_url: Optional[str] = None
    currency: Optional[str] = Field(default=None, min_length=3, max_length=3)
    timezone: Optional[str] = Field(default=None, min_length=1, max_length=50)
    status: Optional[str] = Field(default=None, pattern="^(active|inactive)$")


class CategoryBreakdownItem(BaseModel):
    category_id: uuid.UUID
    category_name: str
    posted_total: Decimal
    posted_count: int
    voided_total: Decimal
    voided_count: int


class BranchBreakdownItem(BaseModel):
    branch_id: uuid.UUID
    branch_name: str
    posted_total: Decimal
    posted_count: int


class PaymentMethodBreakdownItem(BaseModel):
    payment_method: str
    posted_total: Decimal
    posted_count: int


class ContributionSummaryResponse(BaseModel):
    church_id: uuid.UUID
    currency: str
    date_from: Optional[date] = None
    date_to: Optional[date] = None
    posted_total: Decimal
    posted_count: int
    voided_total: Decimal
    voided_count: int
    by_category: list[CategoryBreakdownItem]
    by_branch: list[BranchBreakdownItem]
    by_payment_method: list[PaymentMethodBreakdownItem]


class AuditLogResponse(BaseModel):
    id: uuid.UUID
    church_id: Optional[uuid.UUID] = None
    branch_id: Optional[uuid.UUID] = None
    user_id: Optional[uuid.UUID] = None
    action: str
    table_name: Optional[str] = None
    record_id: Optional[uuid.UUID] = None
    old_value: Optional[dict[str, Any]] = None
    new_value: Optional[dict[str, Any]] = None
    created_at: datetime

    model_config = {"from_attributes": True}