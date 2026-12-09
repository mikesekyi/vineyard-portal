from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.audit import AuditLog
from app.models.church import Branch, Church
from app.models.contribution import Contribution, ContributionCategory, Receipt
from app.models.member import Department, Member, MemberDepartment
from app.models.user import User
from app.security.dependencies import require_roles, require_writable_church_subscription

router = APIRouter(
    prefix="/api/reports",
    tags=["Reports & Statements"],
    dependencies=[Depends(require_writable_church_subscription)],
)
audit_router = APIRouter(
    prefix="/api",
    tags=["Audit Logs"],
    dependencies=[Depends(require_writable_church_subscription)],
)

REPORT_ROLES = ("super_admin", "church_admin", "branch_admin", "treasurer", "auditor")
AUDIT_ROLES = ("super_admin", "church_admin", "branch_admin", "auditor")


def _week_bounds_sun_sat(anchor: date) -> tuple[date, date]:
    """Return (sunday, saturday) for the week containing `anchor`."""
    days_since_sunday = (anchor.weekday() + 1) % 7
    week_start = anchor - timedelta(days=days_since_sunday)
    week_end = week_start + timedelta(days=6)
    return week_start, week_end


def _period_bounds(period: str, anchor: date) -> tuple[date, date]:
    if period == "daily":
        return anchor, anchor
    if period == "weekly":
        return _week_bounds_sun_sat(anchor)
    if period == "monthly":
        start = anchor.replace(day=1)
        if anchor.month == 12:
            end = date(anchor.year, 12, 31)
        else:
            end = date(anchor.year, anchor.month + 1, 1) - timedelta(days=1)
        return start, end
    if period == "yearly":
        return date(anchor.year, 1, 1), date(anchor.year, 12, 31)
    raise ValueError(f"Unsupported period: {period}")


def _resolve_report_currency(
    db: Session,
    *,
    church_id: uuid.UUID,
    branch_id: Optional[uuid.UUID] = None,
) -> tuple[str, Optional[str]]:
    church = db.scalar(select(Church).where(Church.id == church_id))
    fallback_currency = (
        church.currency.strip().upper()
        if church and getattr(church, "currency", None)
        else "GHS"
    )
    if branch_id is not None:
        branch = db.scalar(
            select(Branch).where(Branch.id == branch_id, Branch.church_id == church_id)
        )
        if branch is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Branch not found",
            )
        branch_curr = (branch.currency or fallback_currency).strip().upper()
        return branch_curr, branch.name
    return fallback_currency, None


@router.get("/contributions-summary")
def contributions_summary(
    branch_id: Optional[uuid.UUID] = Query(default=None),
    date_from: Optional[date] = Query(default=None),
    date_to: Optional[date] = Query(default=None),
    current_user: User = Depends(require_roles(*REPORT_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    currency, branch_name = _resolve_report_currency(
        db, church_id=current_user.church_id, branch_id=branch_id
    )

    base_filters = [Contribution.church_id == current_user.church_id]
    if branch_id is not None:
        base_filters.append(Contribution.branch_id == branch_id)
    if date_from is not None:
        base_filters.append(Contribution.transaction_date >= date_from)
    if date_to is not None:
        base_filters.append(Contribution.transaction_date <= date_to)

    posted_total, posted_count = db.execute(
        select(
            func.coalesce(func.sum(Contribution.amount), Decimal("0.00")),
            func.count(Contribution.id),
        ).where(*base_filters, Contribution.status == "posted")
    ).one()

    voided_total, voided_count = db.execute(
        select(
            func.coalesce(func.sum(Contribution.amount), Decimal("0.00")),
            func.count(Contribution.id),
        ).where(*base_filters, Contribution.status == "voided")
    ).one()

    by_category_rows = db.execute(
        select(
            ContributionCategory.id,
            ContributionCategory.name,
            func.coalesce(func.sum(Contribution.amount), Decimal("0.00")),
            func.count(Contribution.id),
        )
        .join(Contribution, Contribution.category_id == ContributionCategory.id)
        .where(*base_filters, Contribution.status == "posted")
        .group_by(ContributionCategory.id, ContributionCategory.name)
        .order_by(ContributionCategory.name.asc())
    ).all()

    by_method_rows = db.execute(
        select(
            Contribution.payment_method,
            func.coalesce(func.sum(Contribution.amount), Decimal("0.00")),
            func.count(Contribution.id),
        )
        .where(*base_filters, Contribution.status == "posted")
        .group_by(Contribution.payment_method)
        .order_by(Contribution.payment_method.asc())
    ).all()

    by_branch_rows = db.execute(
        select(
            Branch.id,
            Branch.name,
            Branch.currency,
            func.coalesce(func.sum(Contribution.amount), Decimal("0.00")),
            func.count(Contribution.id),
        )
        .join(Contribution, Contribution.branch_id == Branch.id)
        .where(*base_filters, Contribution.status == "posted")
        .group_by(Branch.id, Branch.name, Branch.currency)
        .order_by(Branch.name.asc())
    ).all()

    return {
        "currency": currency,
        "branch_id": str(branch_id) if branch_id else None,
        "branch_name": branch_name,
        "posted_total": str(Decimal(posted_total).quantize(Decimal("0.01"))),
        "posted_count": posted_count,
        "voided_total": str(Decimal(voided_total).quantize(Decimal("0.01"))),
        "voided_count": voided_count,
        "by_branch": [
            {
                "branch_id": str(bid),
                "branch_name": bname,
                "currency": (bcurr or currency).strip().upper(),
                "posted_total": str(Decimal(btotal).quantize(Decimal("0.01"))),
                "posted_count": bcount,
            }
            for bid, bname, bcurr, btotal, bcount in by_branch_rows
        ],
        "by_category": [
            {
                "category_id": str(cid),
                "category_name": cname,
                "currency": currency,
                "posted_total": str(Decimal(ctotal).quantize(Decimal("0.01"))),
                "posted_count": ccount,
            }
            for cid, cname, ctotal, ccount in by_category_rows
        ],
        "by_payment_method": [
            {
                "payment_method": method,
                "currency": currency,
                "posted_total": str(Decimal(mtotal).quantize(Decimal("0.01"))),
                "posted_count": mcount,
            }
            for method, mtotal, mcount in by_method_rows
        ],
    }


def _build_period_report(
    db: Session,
    *,
    church_id: uuid.UUID,
    period: str,
    start_date: date,
    end_date: date,
    branch_id: Optional[uuid.UUID] = None,
    category_id: Optional[uuid.UUID] = None,
) -> dict:
    currency, branch_name = _resolve_report_currency(
        db, church_id=church_id, branch_id=branch_id
    )

    filters = [
        Contribution.church_id == church_id,
        Contribution.status == "posted",
        Contribution.transaction_date >= start_date,
        Contribution.transaction_date <= end_date,
    ]
    if branch_id is not None:
        filters.append(Contribution.branch_id == branch_id)
    if category_id is not None:
        filters.append(Contribution.category_id == category_id)

    total_amount, posted_count = db.execute(
        select(
            func.coalesce(func.sum(Contribution.amount), Decimal("0.00")),
            func.count(Contribution.id),
        ).where(*filters)
    ).one()

    by_category_rows = db.execute(
        select(
            ContributionCategory.id,
            ContributionCategory.name,
            func.coalesce(func.sum(Contribution.amount), Decimal("0.00")),
            func.count(Contribution.id),
        )
        .join(Contribution, Contribution.category_id == ContributionCategory.id)
        .where(*filters)
        .group_by(ContributionCategory.id, ContributionCategory.name)
        .order_by(ContributionCategory.name.asc())
    ).all()

    by_method_rows = db.execute(
        select(
            Contribution.payment_method,
            func.coalesce(func.sum(Contribution.amount), Decimal("0.00")),
            func.count(Contribution.id),
        )
        .where(*filters)
        .group_by(Contribution.payment_method)
        .order_by(Contribution.payment_method.asc())
    ).all()

    by_branch_rows = db.execute(
        select(
            Branch.id,
            Branch.name,
            Branch.currency,
            func.coalesce(func.sum(Contribution.amount), Decimal("0.00")),
            func.count(Contribution.id),
        )
        .join(Contribution, Contribution.branch_id == Branch.id)
        .where(*filters)
        .group_by(Branch.id, Branch.name, Branch.currency)
        .order_by(Branch.name.asc())
    ).all()

    return {
        "period": period,
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "branch_id": str(branch_id) if branch_id else None,
        "branch_name": branch_name,
        "category_id": str(category_id) if category_id else None,
        "currency": currency,
        "posted_total": str(Decimal(total_amount).quantize(Decimal("0.01"))),
        "posted_count": posted_count,
        "by_branch": [
            {
                "branch_id": str(bid),
                "branch_name": bname,
                "currency": (bcurr or currency).strip().upper(),
                "posted_total": str(Decimal(btotal).quantize(Decimal("0.01"))),
                "posted_count": bcount,
            }
            for bid, bname, bcurr, btotal, bcount in by_branch_rows
        ],
        "by_category": [
            {
                "category_id": str(cid),
                "category_name": cname,
                "currency": currency,
                "posted_total": str(Decimal(ctotal).quantize(Decimal("0.01"))),
                "posted_count": ccount,
            }
            for cid, cname, ctotal, ccount in by_category_rows
        ],
        "by_payment_method": [
            {
                "payment_method": method,
                "currency": currency,
                "posted_total": str(Decimal(mtotal).quantize(Decimal("0.01"))),
                "posted_count": mcount,
            }
            for method, mtotal, mcount in by_method_rows
        ],
    }


@router.get("/daily")
def daily_report(
    target_date: Optional[date] = Query(default=None),
    branch_id: Optional[uuid.UUID] = Query(default=None),
    category_id: Optional[uuid.UUID] = Query(default=None),
    current_user: User = Depends(require_roles(*REPORT_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    anchor = target_date or date.today()
    start, end = _period_bounds("daily", anchor)
    return _build_period_report(
        db,
        church_id=current_user.church_id,
        period="daily",
        start_date=start,
        end_date=end,
        branch_id=branch_id,
        category_id=category_id,
    )


@router.get("/weekly")
def weekly_report(
    target_date: Optional[date] = Query(default=None),
    branch_id: Optional[uuid.UUID] = Query(default=None),
    category_id: Optional[uuid.UUID] = Query(default=None),
    current_user: User = Depends(require_roles(*REPORT_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    anchor = target_date or date.today()
    start, end = _period_bounds("weekly", anchor)
    return _build_period_report(
        db,
        church_id=current_user.church_id,
        period="weekly",
        start_date=start,
        end_date=end,
        branch_id=branch_id,
        category_id=category_id,
    )


@router.get("/monthly")
def monthly_report(
    year: Optional[int] = Query(default=None, ge=1900, le=2200),
    month: Optional[int] = Query(default=None, ge=1, le=12),
    branch_id: Optional[uuid.UUID] = Query(default=None),
    category_id: Optional[uuid.UUID] = Query(default=None),
    current_user: User = Depends(require_roles(*REPORT_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    today = date.today()
    anchor = date(year or today.year, month or today.month, 1)
    start, end = _period_bounds("monthly", anchor)
    return _build_period_report(
        db,
        church_id=current_user.church_id,
        period="monthly",
        start_date=start,
        end_date=end,
        branch_id=branch_id,
        category_id=category_id,
    )


@router.get("/yearly")
def yearly_report(
    year: Optional[int] = Query(default=None, ge=1900, le=2200),
    branch_id: Optional[uuid.UUID] = Query(default=None),
    category_id: Optional[uuid.UUID] = Query(default=None),
    current_user: User = Depends(require_roles(*REPORT_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    anchor = date(year or date.today().year, 1, 1)
    start, end = _period_bounds("yearly", anchor)
    return _build_period_report(
        db,
        church_id=current_user.church_id,
        period="yearly",
        start_date=start,
        end_date=end,
        branch_id=branch_id,
        category_id=category_id,
    )


@router.get("/departments")
def department_giving_report(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    branch_id: Optional[uuid.UUID] = Query(default=None),
    current_user: User = Depends(require_roles(*REPORT_ROLES)),
    db: Session = Depends(get_db),
) -> list[dict]:
    church = db.scalar(select(Church).where(Church.id == current_user.church_id))
    default_currency = (
        church.currency.strip().upper()
        if church and getattr(church, "currency", None)
        else "GHS"
    )

    contrib_filters = [
        Contribution.church_id == current_user.church_id,
        Contribution.status == "posted",
        Contribution.member_id.is_not(None),
    ]
    if start_date is not None:
        contrib_filters.append(Contribution.transaction_date >= start_date)
    if end_date is not None:
        contrib_filters.append(Contribution.transaction_date <= end_date)
    if branch_id is not None:
        contrib_filters.append(Contribution.branch_id == branch_id)

    dept_stmt = select(Department).where(Department.church_id == current_user.church_id)
    if branch_id is not None:
        dept_stmt = dept_stmt.where(Department.branch_id == branch_id)
    departments = list(db.scalars(dept_stmt.order_by(Department.name.asc())).all())

    branches = list(db.scalars(select(Branch).where(Branch.church_id == current_user.church_id)).all())
    currency_by_branch = {
        b.id: (b.currency or default_currency).strip().upper() for b in branches
    }

    primary_dept_rows = db.execute(
        select(MemberDepartment.member_id, MemberDepartment.department_id).where(
            MemberDepartment.church_id == current_user.church_id,
            MemberDepartment.is_primary.is_(True),
        )
    ).all()
    primary_by_member = {mid: did for mid, did in primary_dept_rows}

    contributions = list(db.scalars(select(Contribution).where(*contrib_filters)).all())
    totals_by_dept: dict[uuid.UUID, Decimal] = {d.id: Decimal("0.00") for d in departments}
    counts_by_dept: dict[uuid.UUID, int] = {d.id: 0 for d in departments}

    for c in contributions:
        effective_dept_id = getattr(c, "department_id", None) or primary_by_member.get(c.member_id)
        if effective_dept_id in totals_by_dept:
            totals_by_dept[effective_dept_id] += Decimal(c.amount)
            counts_by_dept[effective_dept_id] += 1

    return [
        {
            "department_id": str(d.id),
            "department_name": d.name,
            "branch_id": str(d.branch_id),
            "currency": currency_by_branch.get(d.branch_id, default_currency),
            "posted_total": str(totals_by_dept[d.id].quantize(Decimal("0.01"))),
            "posted_count": counts_by_dept[d.id],
        }
        for d in departments
    ]


@router.get("/voided")
def voided_contributions_report(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    branch_id: Optional[uuid.UUID] = Query(default=None),
    current_user: User = Depends(require_roles(*REPORT_ROLES)),
    db: Session = Depends(get_db),
) -> list[dict]:
    church = db.scalar(select(Church).where(Church.id == current_user.church_id))
    default_currency = (
        church.currency.strip().upper()
        if church and getattr(church, "currency", None)
        else "GHS"
    )

    stmt = (
        select(Contribution, Receipt, ContributionCategory, Branch)
        .outerjoin(Receipt, Receipt.contribution_id == Contribution.id)
        .outerjoin(ContributionCategory, ContributionCategory.id == Contribution.category_id)
        .outerjoin(Branch, Branch.id == Contribution.branch_id)
        .where(
            Contribution.church_id == current_user.church_id,
            Contribution.status == "voided",
        )
    )
    if start_date is not None:
        stmt = stmt.where(Contribution.transaction_date >= start_date)
    if end_date is not None:
        stmt = stmt.where(Contribution.transaction_date <= end_date)
    if branch_id is not None:
        stmt = stmt.where(Contribution.branch_id == branch_id)

    rows = db.execute(stmt.order_by(Contribution.transaction_date.desc())).all()
    return [
        {
            "contribution_id": str(c.id),
            "transaction_date": c.transaction_date.isoformat(),
            "receipt_number": r.receipt_number if r else None,
            "contributor_name": c.contributor_name or c.contributor_type,
            "category_name": cat.name if cat else None,
            "branch_name": br.name if br else None,
            "currency": (br.currency if br and br.currency else default_currency).strip().upper(),
            "amount": str(Decimal(c.amount).quantize(Decimal("0.01"))),
            "voided_by": str(c.voided_by) if c.voided_by else None,
            "voided_at": c.voided_at.isoformat() if c.voided_at else None,
            "void_reason": c.void_reason,
        }
        for c, r, cat, br in rows
    ]


@audit_router.get("/audit-logs")
def list_audit_logs(
    limit: int = Query(default=50, ge=1, le=200),
    action: Optional[str] = Query(default=None),
    table_name: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles(*AUDIT_ROLES)),
    db: Session = Depends(get_db),
) -> list[dict]:
    stmt = select(AuditLog).where(AuditLog.church_id == current_user.church_id)
    if action:
        stmt = stmt.where(AuditLog.action == action.strip())
    if table_name:
        stmt = stmt.where(AuditLog.table_name == table_name.strip())

    stmt = stmt.order_by(AuditLog.created_at.desc()).limit(limit)
    logs = list(db.scalars(stmt).all())

    return [
        {
            "id": str(log.id),
            "church_id": str(log.church_id) if log.church_id else None,
            "branch_id": str(log.branch_id) if log.branch_id else None,
            "user_id": str(log.user_id) if log.user_id else None,
            "action": log.action,
            "table_name": log.table_name,
            "record_id": str(log.record_id) if log.record_id else None,
            "old_value": log.old_value,
            "new_value": log.new_value,
            "created_at": (
                log.created_at.isoformat()
                if isinstance(log.created_at, datetime)
                else str(log.created_at)
            ),
        }
        for log in logs
    ]


def build_member_statement(
    db: Session,
    *,
    member: Member,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    category_id: Optional[uuid.UUID] = None,
) -> dict:
    stmt = (
        select(Contribution, Receipt, ContributionCategory, Branch)
        .outerjoin(Receipt, Receipt.contribution_id == Contribution.id)
        .outerjoin(ContributionCategory, ContributionCategory.id == Contribution.category_id)
        .outerjoin(Branch, Branch.id == Contribution.branch_id)
        .where(
            Contribution.church_id == member.church_id,
            Contribution.member_id == member.id,
        )
    )
    if start_date is not None:
        stmt = stmt.where(Contribution.transaction_date >= start_date)
    if end_date is not None:
        stmt = stmt.where(Contribution.transaction_date <= end_date)
    if category_id is not None:
        stmt = stmt.where(Contribution.category_id == category_id)

    rows = db.execute(stmt.order_by(Contribution.transaction_date.desc())).all()

    posted_total = Decimal("0.00")
    posted_count = 0
    entries = []

    for c, r, cat, br in rows:
        amt = Decimal(c.amount)
        entry_currency = (br.currency if br and br.currency else "GHS").strip().upper()
        if c.status == "posted":
            posted_total += amt
            posted_count += 1
        entries.append(
            {
                "id": str(c.id),
                "transaction_date": c.transaction_date.isoformat(),
                "receipt_number": r.receipt_number if r else None,
                "branch_id": str(c.branch_id),
                "branch_name": br.name if br else None,
                "currency": entry_currency,
                "category_id": str(c.category_id),
                "category_name": cat.name if cat else None,
                "payment_method": c.payment_method,
                "reference_number": c.reference_number,
                "amount": str(amt.quantize(Decimal("0.01"))),
                "status": c.status,
                "void_reason": c.void_reason,
            }
        )

    return {
        "member": {
            "id": str(member.id),
            "first_name": member.first_name,
            "last_name": member.last_name,
            "phone": member.phone,
            "email": member.email,
        },
        "filters": {
            "start_date": start_date.isoformat() if start_date else None,
            "end_date": end_date.isoformat() if end_date else None,
            "category_id": str(category_id) if category_id else None,
        },
        "posted_total": str(posted_total.quantize(Decimal("0.01"))),
        "posted_count": posted_count,
        "entries": entries,
    }


@router.get("/members/{member_id}/statement")
def staff_member_statement(
    member_id: uuid.UUID,
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    category_id: Optional[uuid.UUID] = Query(default=None),
    current_user: User = Depends(require_roles(*REPORT_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    member = db.scalar(
        select(Member).where(
            Member.id == member_id,
            Member.church_id == current_user.church_id,
        )
    )
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")

    return build_member_statement(
        db,
        member=member,
        start_date=start_date,
        end_date=end_date,
        category_id=category_id,
    )