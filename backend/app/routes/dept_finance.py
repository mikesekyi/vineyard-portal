from datetime import date
from decimal import Decimal
from io import BytesIO
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.church import Role
from app.models.dept_finance import DepartmentCause, DepartmentContribution
from app.models.member import Department, Member, MemberDepartment
from app.security.dependencies import get_current_user, require_writable_church_subscription

router = APIRouter(
    prefix="/api/department-finance",
    tags=["Departmental Contributions"],
    dependencies=[Depends(require_writable_church_subscription)],
)

STAFF_CAUSE_WRITE_ROLES = ("super_admin", "church_admin", "branch_admin", "treasurer")
DEPT_LEADER_ROLES = ("hod", "assistant_hod")


class CauseCreate(BaseModel):
    branch_id: UUID
    department_id: UUID
    title: str = Field(..., min_length=2, max_length=200)
    description: str | None = None
    target_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    currency: str = Field(default="GHS", max_length=10)


class DeptContributionCreate(BaseModel):
    cause_id: UUID
    member_id: UUID | None = None
    contributor_name: str | None = Field(default=None, max_length=200)
    amount: Decimal = Field(..., gt=Decimal("0.00"))
    payment_method: str = Field(default="cash", max_length=40)
    transaction_date: date
    reference_number: str | None = None
    notes: str | None = None


class VoidRequest(BaseModel):
    void_reason: str = Field(..., min_length=3)


def _get_user_role_name(db: Session, current_user) -> str:
    role_obj = getattr(current_user, "role", None)
    if role_obj and getattr(role_obj, "name", None):
        return role_obj.name.strip().lower()
    role_row = db.query(Role).filter(Role.id == current_user.role_id).first()
    return role_row.name.strip().lower() if role_row and role_row.name else ""


def _can_write_for_department(db: Session, current_user, department_id: UUID) -> bool:
    if _get_user_role_name(db, current_user) in STAFF_CAUSE_WRITE_ROLES:
        return True
    member = (
        db.query(Member)
        .filter(
            Member.user_id == current_user.id,
            Member.church_id == current_user.church_id,
        )
        .first()
    )
    if not member:
        return False
    membership = (
        db.query(MemberDepartment)
        .filter(
            MemberDepartment.member_id == member.id,
            MemberDepartment.department_id == department_id,
            MemberDepartment.church_id == current_user.church_id,
        )
        .first()
    )
    return bool(membership and (membership.role or "").strip().lower() in DEPT_LEADER_ROLES)


def _serialize_cause(c: DepartmentCause, dept: Department | None, db: Session) -> dict:
    posted = (
        db.query(DepartmentContribution)
        .filter(DepartmentContribution.cause_id == c.id, DepartmentContribution.status == "posted")
        .all()
    )
    collected = sum((row.amount for row in posted), Decimal("0.00"))
    return {
        "id": str(c.id),
        "church_id": str(c.church_id),
        "branch_id": str(c.branch_id),
        "department_id": str(c.department_id),
        "department_name": dept.name if dept else None,
        "title": c.title,
        "description": c.description,
        "target_amount": f"{c.target_amount:.2f}",
        "collected_amount": f"{collected:.2f}",
        "currency": c.currency,
        "is_active": c.is_active,
    }


def _build_cause_pdf_bytes(
    cause: DepartmentCause,
    dept: Department | None,
    contributions: list[DepartmentContribution],
    member_names: dict[str, str],
) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, title=f"{cause.title} - Contributions")
    styles = getSampleStyleSheet()
    story = []

    story.append(Paragraph(f"Department Project Report: {cause.title}", styles["Title"]))
    story.append(Spacer(1, 8))

    dept_label = dept.name if dept else str(cause.department_id)
    posted_total = sum(
        (r.amount for r in contributions if r.status == "posted"),
        Decimal("0.00"),
    )
    meta_rows = [
        ["Department", dept_label],
        ["Currency", cause.currency],
        ["Target Amount", f"{cause.target_amount:.2f}"],
        ["Collected (Posted)", f"{posted_total:.2f}"],
        ["Status", "Active" if cause.is_active else "Inactive"],
    ]
    meta_table = Table(meta_rows, colWidths=[150, 340])
    meta_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#f1f5f9")),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("PADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(meta_table)
    story.append(Spacer(1, 14))

    table_data = [["Date", "Contributor", "Method", "Status", "Amount"]]
    for r in contributions:
        name = (
            r.contributor_name
            or (member_names.get(str(r.member_id)) if r.member_id else None)
            or "Department Member"
        )
        table_data.append(
            [
                r.transaction_date.isoformat(),
                name,
                r.payment_method,
                r.status,
                f"{r.amount:.2f}",
            ]
        )

    contrib_table = Table(table_data, colWidths=[80, 200, 80, 70, 80], repeatRows=1)
    contrib_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("ALIGN", (-1, 1), (-1, -1), "RIGHT"),
                ("PADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(contrib_table)

    doc.build(story)
    return buf.getvalue()


@router.get("/causes")
def list_causes(
    department_id: UUID | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    q = db.query(DepartmentCause).filter(DepartmentCause.church_id == current_user.church_id)
    if department_id:
        q = q.filter(DepartmentCause.department_id == department_id)
    causes = q.order_by(DepartmentCause.created_at.desc()).all()
    return [
        _serialize_cause(c, db.query(Department).filter(Department.id == c.department_id).first(), db)
        for c in causes
    ]


@router.post("/causes", status_code=status.HTTP_201_CREATED)
def create_cause(
    payload: CauseCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    dept = (
        db.query(Department)
        .filter(Department.id == payload.department_id, Department.church_id == current_user.church_id)
        .first()
    )
    if not dept:
        raise HTTPException(status_code=404, detail="Department not found.")

    if not _can_write_for_department(db, current_user, dept.id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions for this action",
        )

    c = DepartmentCause(
        church_id=current_user.church_id,
        branch_id=payload.branch_id,
        department_id=dept.id,
        title=payload.title.strip(),
        description=payload.description,
        target_amount=payload.target_amount,
        currency=payload.currency,
        is_active=True,
        created_by=current_user.id,
    )
    db.add(c)
    db.commit()
    db.refresh(c)
    return _serialize_cause(c, dept, db)


@router.get("/causes/{cause_id}/export.pdf")
def export_cause_pdf(
    cause_id: UUID,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    cause = (
        db.query(DepartmentCause)
        .filter(
            DepartmentCause.id == cause_id,
            DepartmentCause.church_id == current_user.church_id,
        )
        .first()
    )
    if not cause:
        raise HTTPException(status_code=404, detail="Department cause not found.")

    dept = db.query(Department).filter(Department.id == cause.department_id).first()
    rows = (
        db.query(DepartmentContribution)
        .filter(
            DepartmentContribution.cause_id == cause.id,
            DepartmentContribution.church_id == current_user.church_id,
        )
        .order_by(
            DepartmentContribution.transaction_date.desc(),
            DepartmentContribution.created_at.desc(),
        )
        .all()
    )

    member_ids = {r.member_id for r in rows if r.member_id}
    member_names: dict[str, str] = {}
    if member_ids:
        members = db.query(Member).filter(Member.id.in_(member_ids)).all()
        member_names = {str(m.id): f"{m.first_name} {m.last_name}".strip() for m in members}

    pdf_bytes = _build_cause_pdf_bytes(cause, dept, rows, member_names)
    safe_slug = (
        "".join(
            ch if ch.isalnum() or ch in ("-", "_") else "-"
            for ch in (cause.title or "department-project").strip().lower()
        ).strip("-")
        or "department-project"
    )

    return StreamingResponse(
        BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{safe_slug}-contributions.pdf"'
        },
    )


@router.get("/contributions")
def list_dept_contributions(
    cause_id: UUID | None = Query(default=None),
    department_id: UUID | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    q = db.query(DepartmentContribution).filter(DepartmentContribution.church_id == current_user.church_id)
    if cause_id:
        q = q.filter(DepartmentContribution.cause_id == cause_id)
    if department_id:
        q = q.filter(DepartmentContribution.department_id == department_id)

    rows = q.order_by(DepartmentContribution.transaction_date.desc(), DepartmentContribution.created_at.desc()).all()
    out = []
    for r in rows:
        cause = db.query(DepartmentCause).filter(DepartmentCause.id == r.cause_id).first()
        dept = db.query(Department).filter(Department.id == r.department_id).first()
        mem = db.query(Member).filter(Member.id == r.member_id).first() if r.member_id else None
        out.append(
            {
                "id": str(r.id),
                "cause_id": str(r.cause_id),
                "cause_title": cause.title if cause else None,
                "department_id": str(r.department_id),
                "department_name": dept.name if dept else None,
                "contributor_name": r.contributor_name
                or (f"{mem.first_name} {mem.last_name}" if mem else "Department Member"),
                "amount": f"{r.amount:.2f}",
                "currency": cause.currency if cause else "GHS",
                "payment_method": r.payment_method,
                "transaction_date": r.transaction_date.isoformat(),
                "status": r.status,
                "void_reason": r.void_reason,
            }
        )
    return out


@router.post("/contributions", status_code=status.HTTP_201_CREATED)
def record_dept_contribution(
    payload: DeptContributionCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    cause = (
        db.query(DepartmentCause)
        .filter(DepartmentCause.id == payload.cause_id, DepartmentCause.church_id == current_user.church_id)
        .first()
    )
    if not cause:
        raise HTTPException(status_code=404, detail="Department cause not found.")

    if not _can_write_for_department(db, current_user, cause.department_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions for this action",
        )

    mem = None
    if payload.member_id:
        mem = (
            db.query(Member)
            .filter(Member.id == payload.member_id, Member.church_id == current_user.church_id)
            .first()
        )
        if not mem:
            raise HTTPException(status_code=404, detail="Member not found.")

    contributor_label = payload.contributor_name or (f"{mem.first_name} {mem.last_name}" if mem else None)

    rec = DepartmentContribution(
        church_id=current_user.church_id,
        branch_id=cause.branch_id,
        department_id=cause.department_id,
        cause_id=cause.id,
        member_id=mem.id if mem else None,
        contributor_name=contributor_label,
        amount=payload.amount,
        payment_method=payload.payment_method,
        transaction_date=payload.transaction_date,
        reference_number=payload.reference_number,
        notes=payload.notes,
        status="posted",
        recorded_by=current_user.id,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {
        "id": str(rec.id),
        "cause_id": str(rec.cause_id),
        "amount": f"{rec.amount:.2f}",
        "status": rec.status,
    }


@router.post("/contributions/{contribution_id}/void")
def void_dept_contribution(
    contribution_id: UUID,
    payload: VoidRequest,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    rec = (
        db.query(DepartmentContribution)
        .filter(DepartmentContribution.id == contribution_id, DepartmentContribution.church_id == current_user.church_id)
        .first()
    )
    if not rec:
        raise HTTPException(status_code=404, detail="Department contribution not found.")
    if not _can_write_for_department(db, current_user, rec.department_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions for this action",
        )
    if rec.status == "voided":
        raise HTTPException(status_code=409, detail="Already voided.")

    rec.status = "voided"
    rec.void_reason = payload.void_reason.strip()
    db.commit()
    return {"id": str(rec.id), "status": rec.status, "void_reason": rec.void_reason}