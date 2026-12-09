import csv
from datetime import date
import io
import uuid

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.audit import AuditLog
from app.models.church import Branch
from app.models.contribution import Contribution, ContributionCategory, Receipt
from app.models.member import Member
from app.models.user import User
from app.security.dependencies import require_roles, require_writable_church_subscription

router = APIRouter(
    prefix="/api/exports",
    tags=["Exports"],
    dependencies=[Depends(require_writable_church_subscription)],
)

EXPORT_FINANCE_ROLES = ("super_admin", "church_admin", "branch_admin", "treasurer", "auditor")
EXPORT_AUDIT_ROLES = ("super_admin", "church_admin", "auditor")


@router.get("/contributions.csv")
def export_contributions_csv(
    branch_id: uuid.UUID | None = Query(default=None),
    category_id: uuid.UUID | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status", pattern="^(posted|voided)$"),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    current_user: User = Depends(require_roles(*EXPORT_FINANCE_ROLES)),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    stmt = (
        select(
            Contribution,
            Branch.name.label("branch_name"),
            ContributionCategory.name.label("category_name"),
            Member.first_name,
            Member.last_name,
            Receipt.receipt_number,
        )
        .join(Branch, Branch.id == Contribution.branch_id)
        .join(ContributionCategory, ContributionCategory.id == Contribution.category_id)
        .outerjoin(Member, Member.id == Contribution.member_id)
        .outerjoin(Receipt, Receipt.contribution_id == Contribution.id)
        .where(Contribution.church_id == current_user.church_id)
    )

    if branch_id is not None:
        stmt = stmt.where(Contribution.branch_id == branch_id)
    if category_id is not None:
        stmt = stmt.where(Contribution.category_id == category_id)
    if status_filter:
        stmt = stmt.where(Contribution.status == status_filter)
    if date_from is not None:
        stmt = stmt.where(Contribution.transaction_date >= date_from)
    if date_to is not None:
        stmt = stmt.where(Contribution.transaction_date <= date_to)

    stmt = stmt.order_by(Contribution.transaction_date.desc(), Contribution.created_at.desc())
    rows = db.execute(stmt).all()

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "contribution_id",
            "transaction_date",
            "receipt_number",
            "branch",
            "category",
            "contributor_type",
            "contributor",
            "amount",
            "payment_method",
            "reference_number",
            "status",
            "void_reason",
            "notes",
        ]
    )

    for contrib, branch_name, category_name, first_name, last_name, receipt_number in rows:
        if contrib.contributor_type == "member" and (first_name or last_name):
            contributor_label = f"{first_name or ''} {last_name or ''}".strip()
        else:
            contributor_label = contrib.contributor_name or ""

        writer.writerow(
            [
                str(contrib.id),
                contrib.transaction_date.isoformat(),
                receipt_number or "",
                branch_name,
                category_name,
                contrib.contributor_type,
                contributor_label,
                f"{contrib.amount:.2f}",
                contrib.payment_method,
                contrib.reference_number or "",
                contrib.status,
                contrib.void_reason or "",
                contrib.notes or "",
            ]
        )

    buffer.seek(0)
    filename = f"vineyard_contributions_{date.today().isoformat()}.csv"
    return StreamingResponse(
        iter([buffer.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/audit-logs.csv")
def export_audit_logs_csv(
    table_name: str | None = Query(default=None),
    action: str | None = Query(default=None),
    limit: int = Query(default=1000, ge=1, le=5000),
    current_user: User = Depends(require_roles(*EXPORT_AUDIT_ROLES)),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    stmt = select(AuditLog).where(AuditLog.church_id == current_user.church_id)
    if table_name and table_name.strip():
        stmt = stmt.where(AuditLog.table_name == table_name.strip())
    if action and action.strip():
        stmt = stmt.where(AuditLog.action == action.strip())

    stmt = stmt.order_by(AuditLog.created_at.desc()).limit(limit)
    logs = list(db.scalars(stmt).all())

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "id",
            "created_at",
            "branch_id",
            "user_id",
            "action",
            "table_name",
            "record_id",
            "old_value",
            "new_value",
        ]
    )

    for entry in logs:
        writer.writerow(
            [
                str(entry.id),
                entry.created_at.isoformat(),
                str(entry.branch_id) if entry.branch_id else "",
                str(entry.user_id) if entry.user_id else "",
                entry.action,
                entry.table_name or "",
                str(entry.record_id) if entry.record_id else "",
                "" if entry.old_value is None else str(entry.old_value),
                "" if entry.new_value is None else str(entry.new_value),
            ]
        )

    buffer.seek(0)
    filename = f"vineyard_audit_logs_{date.today().isoformat()}.csv"
    return StreamingResponse(
        iter([buffer.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )