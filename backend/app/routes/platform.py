from calendar import monthrange
from datetime import date, datetime, timezone
from decimal import Decimal
import os
import secrets
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.audit import AuditLog
from app.models.church import Branch, Church

router = APIRouter(
    prefix="/api/platform",
    tags=["VineYard Platform Owner"],
)

_INVOICES: list[dict] = []

EXTRA_BRANCH_FEE = Decimal("50.00")

PLAN_CONFIG = {
    "pilot": {
        "label": "Pilot",
        "included_branches": 1,
        "cycle_prices": {
            "monthly": Decimal("0.00"),
            "quarterly": Decimal("0.00"),
            "annually": Decimal("0.00"),
        },
        "default_trial_days": 30,
    },
    "trial": {
        "label": "Trial",
        "included_branches": 1,
        "cycle_prices": {
            "monthly": Decimal("0.00"),
            "quarterly": Decimal("0.00"),
            "annually": Decimal("0.00"),
        },
        "default_trial_days": 14,
    },
    "growth": {
        "label": "Growth (1-4 branches)",
        "included_branches": 4,
        "cycle_prices": {
            "monthly": Decimal("150.00"),
            "quarterly": Decimal("400.00"),
            "annually": Decimal("1500.00"),
        },
        "default_trial_days": 14,
    },
    "enterprise": {
        "label": "Enterprise (5-10 branches)",
        "included_branches": 10,
        "cycle_prices": {
            "monthly": Decimal("200.00"),
            "quarterly": Decimal("500.00"),
            "annually": Decimal("2000.00"),
        },
        "default_trial_days": 14,
    },
}

CYCLE_MONTHS = {
    "monthly": 1,
    "quarterly": 3,
    "annually": 12,
}


def _require_platform_admin(
    x_platform_admin_key: str = Header(default="", alias="X-Platform-Admin-Key"),
) -> None:
    expected = os.getenv("PLATFORM_ADMIN_KEY", "").strip()
    if not expected or not secrets.compare_digest(x_platform_admin_key or "", expected):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid or missing X-Platform-Admin-Key",
        )


def _add_months_safe(start_d: date, months: int) -> date:
    month_idx = (start_d.month - 1) + months
    year = start_d.year + (month_idx // 12)
    month = (month_idx % 12) + 1
    max_day = monthrange(year, month)[1]
    day = min(start_d.day, max_day)
    return date(year, month, day)


def _parse_iso_date(raw: Optional[str]) -> date | None:
    if not raw:
        return None
    try:
        return date.fromisoformat(str(raw).strip()[:10])
    except ValueError:
        return None


def _compute_cycle_dates(
    church: Church,
    billing_cycle: str,
    explicit_start: Optional[str] = None,
    explicit_end: Optional[str] = None,
) -> tuple[date, date]:
    plan_key = (church.plan_name or "pilot").strip().lower()
    cycle_key = (billing_cycle or "monthly").strip().lower()

    created_d = (
        church.created_at.date()
        if getattr(church, "created_at", None) is not None
        else date.today()
    )
    start_d = (
        _parse_iso_date(explicit_start)
        or _parse_iso_date(getattr(church, "billing_cycle_start", None))
        or created_d
    )

    if explicit_end:
        parsed_end = _parse_iso_date(explicit_end)
        if parsed_end is not None:
            return start_d, parsed_end

    if plan_key == "trial":
        trial_days = PLAN_CONFIG["trial"]["default_trial_days"]
        return start_d, date.fromordinal(start_d.toordinal() + trial_days)

    months = CYCLE_MONTHS.get(cycle_key, 1)
    end_d = _add_months_safe(start_d, months)
    return start_d, end_d


def _calculate_estimated_amount(plan_name: str, billing_cycle: str, branch_count: int) -> Decimal:
    plan_key = (plan_name or "pilot").strip().lower()
    cycle_key = (billing_cycle or "monthly").strip().lower()
    cfg = PLAN_CONFIG.get(plan_key, PLAN_CONFIG["pilot"])

    base_price = Decimal(cfg["cycle_prices"].get(cycle_key, Decimal("0.00")))
    extra_branches = max(0, int(branch_count) - int(cfg["included_branches"]))
    extra_total = Decimal(extra_branches) * EXTRA_BRANCH_FEE
    return (base_price + extra_total).quantize(Decimal("0.01"))


def _resolve_effective_status(church: Church, cycle_end: date) -> str:
    if bool(getattr(church, "is_exempt", False)):
        return "exempt"
    stored = (church.billing_status or "trialing").strip().lower()
    if stored == "suspended":
        return "suspended"
    if date.today() > cycle_end and stored in {"trialing", "active"}:
        return "past_due"
    return stored


class PlatformSubscriptionUpdate(BaseModel):
    plan_name: Optional[str] = Field(
        default=None, pattern="^(pilot|trial|growth|enterprise)$"
    )
    billing_status: Optional[str] = Field(
        default=None, pattern="^(trialing|active|past_due|suspended|exempt)$"
    )
    billing_cycle: Optional[str] = Field(
        default=None, pattern="^(monthly|quarterly|annually)$"
    )
    billing_cycle_start: Optional[str] = Field(default=None, max_length=30)
    billing_cycle_end: Optional[str] = Field(default=None, max_length=30)
    auto_calculate_cycle: bool = True
    is_exempt: Optional[bool] = None
    exemption_reason: Optional[str] = None


class PlatformInvoiceCreate(BaseModel):
    church_id: uuid.UUID
    invoice_number: Optional[str] = Field(default=None, max_length=60)
    plan_name: Optional[str] = Field(
        default=None, pattern="^(pilot|trial|growth|enterprise)$"
    )
    billing_cycle: Optional[str] = Field(
        default=None, pattern="^(monthly|quarterly|annually)$"
    )
    amount: Optional[Decimal] = Field(
        default=None, ge=Decimal("0.00"), max_digits=12, decimal_places=2
    )
    currency: str = Field(default="GHS", min_length=2, max_length=10)
    period_start: Optional[date] = None
    period_end: Optional[date] = None
    due_date: Optional[date] = None
    notes: Optional[str] = None


class PlatformInvoiceStatusUpdate(BaseModel):
    status: str = Field(..., pattern="^(issued|paid|overdue|void)$")
    advance_billing_cycle: bool = True


def _serialize_platform_church(db: Session, church: Church) -> dict:
    branch_count = int(
        db.scalar(
            select(func.count(Branch.id)).where(
                Branch.church_id == church.id,
                Branch.status == "active",
            )
        )
        or 0
    )
    cycle_type = (getattr(church, "billing_cycle", None) or "monthly").strip().lower()
    if cycle_type not in CYCLE_MONTHS:
        cycle_type = "monthly"

    start_d, end_d = _compute_cycle_dates(church, cycle_type)
    effective_status = _resolve_effective_status(church, end_d)
    plan_key = (church.plan_name or "pilot").strip().lower()
    cfg = PLAN_CONFIG.get(plan_key, PLAN_CONFIG["pilot"])
    extra_branches = max(0, branch_count - int(cfg["included_branches"]))
    estimated_amount = _calculate_estimated_amount(plan_key, cycle_type, branch_count)

    return {
        "id": str(church.id),
        "name": church.name,
        "currency": church.currency,
        "timezone": church.timezone,
        "plan_name": plan_key,
        "plan_label": cfg["label"],
        "billing_cycle": cycle_type,
        "billing_status": effective_status,
        "stored_billing_status": church.billing_status,
        "is_exempt": bool(church.is_exempt),
        "exemption_reason": church.exemption_reason,
        "billing_cycle_start": start_d.isoformat(),
        "billing_cycle_end": end_d.isoformat(),
        "active_branch_count": branch_count,
        "included_branches": cfg["included_branches"],
        "extra_branches": extra_branches,
        "extra_branch_fee": str(EXTRA_BRANCH_FEE),
        "estimated_cycle_amount": str(estimated_amount),
    }


@router.get("/churches", dependencies=[Depends(_require_platform_admin)])
def list_platform_churches(db: Session = Depends(get_db)) -> list[dict]:
    churches = list(db.scalars(select(Church).order_by(Church.name.asc())).all())
    return [_serialize_platform_church(db, c) for c in churches]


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

    old_snap = _serialize_platform_church(db, church)

    if payload.plan_name is not None:
        church.plan_name = payload.plan_name.strip().lower()

    cycle_type = (
        payload.billing_cycle.strip().lower()
        if payload.billing_cycle is not None
        else (getattr(church, "billing_cycle", None) or "monthly").strip().lower()
    )
    if hasattr(church, "billing_cycle"):
        setattr(church, "billing_cycle", cycle_type)

    start_d, end_d = _compute_cycle_dates(
        church,
        cycle_type,
        explicit_start=payload.billing_cycle_start,
        explicit_end=(
            None
            if payload.auto_calculate_cycle and payload.billing_cycle_end is None
            else payload.billing_cycle_end
        ),
    )
    if hasattr(church, "billing_cycle_start"):
        setattr(church, "billing_cycle_start", start_d.isoformat())
    church.billing_cycle_end = end_d.isoformat()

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
            new_value=_serialize_platform_church(db, church),
        )
    )
    db.commit()
    db.refresh(church)
    return _serialize_platform_church(db, church)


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

    serialized = _serialize_platform_church(db, church)
    plan_key = (payload.plan_name or serialized["plan_name"]).strip().lower()
    cycle_key = (payload.billing_cycle or serialized["billing_cycle"]).strip().lower()

    start_d, default_end = _compute_cycle_dates(
        church,
        cycle_key,
        explicit_start=payload.period_start.isoformat() if payload.period_start else None,
        explicit_end=payload.period_end.isoformat() if payload.period_end else None,
    )
    period_start_d = payload.period_start or start_d
    period_end_d = payload.period_end or default_end
    due_d = payload.due_date or date.fromordinal(period_start_d.toordinal() + 7)

    computed_amount = (
        payload.amount
        if payload.amount is not None
        else _calculate_estimated_amount(plan_key, cycle_key, serialized["active_branch_count"])
    )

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
        "plan_name": plan_key,
        "billing_cycle": cycle_key,
        "active_branch_count": serialized["active_branch_count"],
        "extra_branches": serialized["extra_branches"],
        "amount": str(Decimal(computed_amount).quantize(Decimal("0.01"))),
        "currency": payload.currency.strip().upper(),
        "period_start": period_start_d.isoformat(),
        "period_end": period_end_d.isoformat(),
        "due_date": due_d.isoformat(),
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
                cycle_key = matched.get("billing_cycle") or "monthly"
                next_start = _parse_iso_date(matched["period_end"]) or date.today()
                start_d, end_d = _compute_cycle_dates(
                    church,
                    cycle_key,
                    explicit_start=next_start.isoformat(),
                )
                if hasattr(church, "billing_cycle_start"):
                    setattr(church, "billing_cycle_start", start_d.isoformat())
                church.billing_cycle_end = end_d.isoformat()
            db.commit()

    return matched