from datetime import date, datetime
from decimal import Decimal
from typing import Optional
import uuid

from pydantic import BaseModel, Field


class AssetCategoryCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    description: Optional[str] = None


class AssetCategoryResponse(BaseModel):
    id: uuid.UUID
    church_id: uuid.UUID
    name: str
    description: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class AssetCreate(BaseModel):
    branch_id: uuid.UUID
    category_id: Optional[uuid.UUID] = None
    department_id: Optional[uuid.UUID] = None
    assigned_member_id: Optional[uuid.UUID] = None
    name: str = Field(..., min_length=2, max_length=200)
    asset_tag: Optional[str] = Field(default=None, max_length=100)
    serial_number: Optional[str] = Field(default=None, max_length=150)
    location_detail: Optional[str] = Field(default=None, max_length=200)
    condition: str = Field(default="good", pattern="^(good|fair|needs_repair|damaged)$")
    status: str = Field(default="active", pattern="^(active|in_repair|disposed|missing|retired)$")
    quantity: int = Field(default=1, ge=1)
    purchase_date: Optional[date] = None
    purchase_cost: Optional[Decimal] = Field(default=None, ge=0)
    currency: Optional[str] = Field(default=None, max_length=3)
    warranty_expiry: Optional[date] = None
    notes: Optional[str] = None


class AssetUpdate(BaseModel):
    category_id: Optional[uuid.UUID] = None
    department_id: Optional[uuid.UUID] = None
    assigned_member_id: Optional[uuid.UUID] = None
    name: Optional[str] = Field(default=None, min_length=2, max_length=200)
    asset_tag: Optional[str] = Field(default=None, max_length=100)
    serial_number: Optional[str] = Field(default=None, max_length=150)
    location_detail: Optional[str] = Field(default=None, max_length=200)
    condition: Optional[str] = Field(default=None, pattern="^(good|fair|needs_repair|damaged)$")
    status: Optional[str] = Field(default=None, pattern="^(active|in_repair|disposed|missing|retired)$")
    quantity: Optional[int] = Field(default=None, ge=1)
    purchase_date: Optional[date] = None
    purchase_cost: Optional[Decimal] = Field(default=None, ge=0)
    currency: Optional[str] = Field(default=None, max_length=3)
    warranty_expiry: Optional[date] = None
    notes: Optional[str] = None


class AssetLogCreate(BaseModel):
    action: str = Field(..., min_length=2, max_length=50)
    condition_after: Optional[str] = Field(default=None, pattern="^(good|fair|needs_repair|damaged)$")
    status_after: Optional[str] = Field(default=None, pattern="^(active|in_repair|disposed|missing|retired)$")
    to_department_id: Optional[uuid.UUID] = None
    to_member_id: Optional[uuid.UUID] = None
    cost: Optional[Decimal] = Field(default=None, ge=0)
    notes: Optional[str] = None


class AssetLogResponse(BaseModel):
    id: uuid.UUID
    asset_id: uuid.UUID
    branch_id: uuid.UUID
    action: str
    condition_after: Optional[str] = None
    status_after: Optional[str] = None
    to_department_id: Optional[uuid.UUID] = None
    to_department_name: Optional[str] = None
    to_member_id: Optional[uuid.UUID] = None
    to_member_name: Optional[str] = None
    recorded_by_user_id: Optional[uuid.UUID] = None
    cost: Optional[Decimal] = None
    notes: Optional[str] = None
    logged_at: datetime


class AssetResponse(BaseModel):
    id: uuid.UUID
    church_id: uuid.UUID
    branch_id: uuid.UUID
    branch_name: Optional[str] = None
    category_id: Optional[uuid.UUID] = None
    category_name: Optional[str] = None
    department_id: Optional[uuid.UUID] = None
    department_name: Optional[str] = None
    assigned_member_id: Optional[uuid.UUID] = None
    assigned_member_name: Optional[str] = None
    name: str
    asset_tag: Optional[str] = None
    serial_number: Optional[str] = None
    location_detail: Optional[str] = None
    condition: str
    status: str
    quantity: int
    purchase_date: Optional[date] = None
    purchase_cost: Optional[Decimal] = None
    currency: Optional[str] = None
    warranty_expiry: Optional[date] = None
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime