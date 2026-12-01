from datetime import date, datetime
from decimal import Decimal
from typing import Optional
import uuid

from pydantic import BaseModel

from app.schemas.contributions import ReceiptResponse
from app.schemas.members import MemberResponse


class MyContributionResponse(BaseModel):
    id: uuid.UUID
    church_id: uuid.UUID
    branch_id: uuid.UUID
    category_id: uuid.UUID
    category_name: Optional[str] = None
    amount: Decimal
    payment_method: str
    transaction_date: date
    reference_number: Optional[str] = None
    notes: Optional[str] = None
    status: str
    created_at: datetime
    receipt: Optional[ReceiptResponse] = None

    model_config = {"from_attributes": True}


class MyPortalSummaryResponse(BaseModel):
    member: MemberResponse
    posted_total: Decimal
    posted_count: int
    receipt_count: int