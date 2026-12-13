from datetime import date, datetime
from decimal import Decimal
from typing import Optional
import uuid

from pydantic import BaseModel, Field, model_validator


class ContributionCategoryCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = None
    is_active: bool = True
    show_on_member_dashboard: bool = True


class ContributionCategoryUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    description: Optional[str] = None
    is_active: Optional[bool] = None
    show_on_member_dashboard: Optional[bool] = None


class ContributionCategoryResponse(BaseModel):
    id: uuid.UUID
    church_id: uuid.UUID
    name: str
    description: Optional[str] = None
    is_active: bool
    show_on_member_dashboard: bool = True
    created_at: datetime

    model_config = {"from_attributes": True}


class ReceiptResponse(BaseModel):
    id: uuid.UUID
    church_id: uuid.UUID
    contribution_id: uuid.UUID
    receipt_number: str
    pdf_url: Optional[str] = None
    issued_date: date
    created_at: datetime

    model_config = {"from_attributes": True}


class ContributionCreate(BaseModel):
    branch_id: uuid.UUID
    contributor_type: str = Field(..., pattern="^(member|anonymous|external)$")
    member_id: Optional[uuid.UUID] = None
    contributor_name: Optional[str] = Field(default=None, max_length=255)
    department_id: Optional[uuid.UUID] = None
    category_id: uuid.UUID
    amount: Decimal = Field(..., gt=Decimal("0.00"), max_digits=12, decimal_places=2)
    payment_method: str = Field(..., min_length=1, max_length=50)
    transaction_date: date
    reference_number: Optional[str] = Field(default=None, max_length=100)
    notes: Optional[str] = None
    replaces_contribution_id: Optional[uuid.UUID] = None

    @model_validator(mode="after")
    def validate_contributor(self) -> "ContributionCreate":
        if self.contributor_type == "member" and self.member_id is None:
            raise ValueError("member_id is required when contributor_type is 'member'")
        if self.contributor_type == "external" and not (
            self.contributor_name and self.contributor_name.strip()
        ):
            raise ValueError(
                "contributor_name is required when contributor_type is 'external'"
            )
        return self


class ContributionVoidRequest(BaseModel):
    void_reason: str = Field(..., min_length=3, max_length=1000)


class ContributionReplaceRequest(BaseModel):
    void_reason: str = Field(..., min_length=3, max_length=1000)
    branch_id: Optional[uuid.UUID] = None
    contributor_type: Optional[str] = Field(
        default=None, pattern="^(member|anonymous|external)$"
    )
    member_id: Optional[uuid.UUID] = None
    contributor_name: Optional[str] = Field(default=None, max_length=255)
    department_id: Optional[uuid.UUID] = None
    category_id: Optional[uuid.UUID] = None
    amount: Optional[Decimal] = Field(
        default=None, gt=Decimal("0.00"), max_digits=12, decimal_places=2
    )
    payment_method: Optional[str] = Field(default=None, min_length=1, max_length=50)
    transaction_date: Optional[date] = None
    reference_number: Optional[str] = Field(default=None, max_length=100)
    notes: Optional[str] = None


class ContributionResponse(BaseModel):
    id: uuid.UUID
    church_id: uuid.UUID
    branch_id: uuid.UUID
    contributor_type: str
    member_id: Optional[uuid.UUID] = None
    contributor_name: Optional[str] = None
    department_id: Optional[uuid.UUID] = None
    category_id: uuid.UUID
    amount: Decimal
    payment_method: str
    transaction_date: date
    reference_number: Optional[str] = None
    notes: Optional[str] = None
    recorded_by: uuid.UUID
    status: str
    voided_by: Optional[uuid.UUID] = None
    voided_at: Optional[datetime] = None
    void_reason: Optional[str] = None
    replaces_contribution_id: Optional[uuid.UUID] = None
    created_at: datetime
    receipt: Optional[ReceiptResponse] = None

    model_config = {"from_attributes": True}