from datetime import date, datetime, timezone
from decimal import Decimal
import os
import secrets
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.audit import AuditLog
from app.models.church import Church

router = APIRouter(
    prefix="/api/platform",
    tags=["VineYard Platform Owner"],
)

# In-memory invoice store fallback if you haven't created a dedicated subscription_invoices table yet;
# replace/back with a SQLAlchemy model once you add the subscription_invoices table.
_INVOICES: list[dict] = []


def _require_platform_admin(
    x_platform_admin_key: str = Header(default="", alias="X-Platform-Admin-Key"),
) -> None:
    expected = os.getenv("PLATFORM_ADMIN_KEY", "").strip()
    if not expected or not secrets.compare_digest(x_platform_admin_key or "", expected):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid or missing X-Platform-Admin-Key",
        )


class PlatformSubscriptionUpdate(BaseModel):
    plan_name: Optional[str] = Field(default=None, min_length=2, max_length=50)
    billing_status: Optional[str] = Field(
        default=None, pattern="^(active|trialing|past_due|suspended|exempt)$"
    )
    billing_cycle_start: Optional[str] = Field(default=None, max_length=30)
    billing_cycle_end: Optional[str] = Field(default=None, max_length=30)
    is_exempt: Optional[bool] = None
    exemption_reason: Optional[str] = None


class PlatformInvoiceCreate(BaseModel):
    church_id: uuid.UUID
    invoice_number: Optional[str] = Field(default=None, max_length=60)
    plan_name: str = Field(default="pilot", min_length=2, max_length=50)
    amount: Decimal = Field(..., gt=Decimal("0.00"), max_digits=12, decimal_places=2)
    currency: str = Field(default="GHS", min_length=2, max_length=10)
    period_start: date
    period_end: date
    due_date: date
    notes: Optional[str] = None


class PlatformInvoiceStatusUpdate(BaseModel):
    status: str = Field(..., pattern="^(issued|paid|overdue|void)$")
    advance_billing_cycle: bool = True


def _serialize_platform_church(church: Church) -> dict:
    return {
        "id": str(church.id),
        "name": church.name,
        "currency": church.currency,
        "timezone": church.timezone,
        "plan_name": church.plan_name,
        "billing_status": "exempt" if church.is_exempt else church.billing_status,
        "is_exempt": bool(church.is_exempt),
        "exemption_reason": church.exemption_reason,
        "billing_cycle_start": getattr(church, "billing_cycle_start", None),
        "billing_cycle_end": church.billing_cycle_end,
    }


@router.get("/churches", dependencies=[Depends(_require_platform_admin)])
def list_platform_churches(db: Session = Depends(get_db)) -> list[dict]:
    churches = list(db.scalars(select(Church).order_by(Church.name.asc())).all())
    return [_serialize_platform_church(c) for c in churches]


@router.patch(
    "/churches/{church_id}/subscription",
    dependencies=[Depends(_require_platform_admin)],
)
def update_platform_church_subscription(
    church_id: uuid.UUID,
    payload: PlatformSubscriptionUpdate,
    db: Session = Depends(get_db),
) -> dict:
    church = db.scalar(select(Church).where(Church.id == church_id))
    if church is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Church not found")

    old_snap = _serialize_platform_church(church)
    if payload.plan_name is not None:
        church.plan_name = payload.plan_name.strip().lower()
    if payload.billing_cycle_start is not None and hasattr(church, "billing_cycle_start"):
        setattr(church, "billing_cycle_start", payload.billing_cycle_start.strip() or None)
    if payload.billing_cycle_end is not None:
        church.billing_cycle_end = payload.billing_cycle_end.strip() or None
    if payload.is_exempt is not None:
        church.is_exempt = payload.is_exempt
        if not payload.is_exempt:
            church.exemption_reason = None
    if payload.exemption_reason is not None and church.is_exempt:
        church.exemption_reason = payload.exemption_reason.strip() or None
    if payload.billing_status is not None:
        church.billing_status = payload.billing_status.strip().lower()
        if payload.billing_status == "suspended":
            church.is_exempt = False

    db.add(
        AuditLog(
            church_id=church.id,
            branch_id=None,
            user_id=None,
            action="platform.subscription_updated",
            table_name="churches",
            record_id=church.id,
            old_value=old_snap,
            new_value=_serialize_platform_church(church),
        )
    )
    db.commit()
    db.refresh(church)
    return _serialize_platform_church(church)


@router.get("/invoices", dependencies=[Depends(_require_platform_admin)])
def list_platform_invoices(church_id: uuid.UUID | None = Query(default=None)) -> list[dict]:
    if church_id is None:
        return list(_INVOICES)
    return [inv for inv in _INVOICES if inv["church_id"] == str(church_id)]


@router.post(
    "/invoices",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(_require_platform_admin)],
)
def create_platform_invoice(
    payload: PlatformInvoiceCreate,
    db: Session = Depends(get_db),
) -> dict:
    church = db.scalar(select(Church).where(Church.id == payload.church_id))
    if church is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Church not found")

    inv_num = (
        payload.invoice_number.strip()
        if payload.invoice_number and payload.invoice_number.strip()
        else f"INV-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{secrets.token_hex(2).upper()}"
    )
    record = {
        "id": str(uuid.uuid4()),
        "church_id": str(church.id),
        "church_name": church.name,
        "invoice_number": inv_num,
        "plan_name": payload.plan_name.strip().lower(),
        "amount": str(payload.amount.quantize(Decimal("0.01"))),
        "currency": payload.currency.strip().upper(),
        "period_start": payload.period_start.isoformat(),
        "period_end": payload.period_end.isoformat(),
        "due_date": payload.due_date.isoformat(),
        "status": "issued",
        "notes": payload.notes.strip() if payload.notes else None,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "paid_at": None,
    }
    _INVOICES.insert(0, record)
    return record


@router.patch(
    "/invoices/{invoice_id}/status",
    dependencies=[Depends(_require_platform_admin)],
)
def update_platform_invoice_status(
    invoice_id: str,
    payload: PlatformInvoiceStatusUpdate,
    db: Session = Depends(get_db),
) -> dict:
    matched = next((inv for inv in _INVOICES if inv["id"] == invoice_id), None)
    if matched is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found")

    matched["status"] = payload.status
    if payload.status == "paid":
        matched["paid_at"] = datetime.now(timezone.utc).isoformat()
        church = db.scalar(select(Church).where(Church.id == uuid.UUID(matched["church_id"])))
        if church is not None and not church.is_exempt:
            church.billing_status = "active"
            if payload.advance_billing_cycle:
                if hasattr(church, "billing_cycle_start"):
                    setattr(church, "billing_cycle_start", matched["period_start"])
                church.billing_cycle_end = matched["period_end"]
            db.commit()

    return matched