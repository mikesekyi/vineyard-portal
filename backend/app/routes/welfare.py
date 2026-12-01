from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.member import Department, Member
from app.models.welfare import WelfareReport
from app.security.dependencies import get_current_user, require_roles

router = APIRouter(prefix="/api/welfare", tags=["Welfare Escalation"])


class WelfareCreate(BaseModel):
    department_id: UUID
    member_id: UUID | None = None
    wellbeing_status: str = Field(default="needs_support", pattern="^(okay|needs_support|urgent)$")
    category: str = Field(default="pastoral", max_length=50)
    summary: str = Field(..., min_length=3, max_length=250)
    details: str | None = None


class WelfareReviewRequest(BaseModel):
    notes: str | None = None
    escalate: bool = False
    resolve: bool = False


def _serialize_welfare(w: WelfareReport, member: Member | None = None, dept: Department | None = None) -> dict:
    return {
        "id": str(w.id),
        "church_id": str(w.church_id),
        "branch_id": str(w.branch_id),
        "department_id": str(w.department_id),
        "department_name": dept.name if dept else None,
        "member_id": str(w.member_id),
        "member_name": f"{member.first_name} {member.last_name}" if member else None,
        "wellbeing_status": w.wellbeing_status,
        "category": w.category,
        "summary": w.summary,
        "details": w.details,
        "stage": w.stage,  # hod | welfare_admin | church_admin | resolved
        "status": w.status,  # open | escalated | resolved
        "hod_notes": w.hod_notes,
        "welfare_admin_notes": w.welfare_admin_notes,
        "church_admin_notes": w.church_admin_notes,
        "created_at": w.created_at.isoformat(),
        "updated_at": w.updated_at.isoformat(),
    }


@router.get("/reports")
def list_welfare_reports(
    stage: str | None = Query(default=None),
    department_id: UUID | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    q = db.query(WelfareReport).filter(WelfareReport.church_id == current_user.church_id)
    if stage:
        q = q.filter(WelfareReport.stage == stage)
    if department_id:
        q = q.filter(WelfareReport.department_id == department_id)

    reports = q.order_by(WelfareReport.created_at.desc()).all()
    out = []
    for w in reports:
        mem = db.query(Member).filter(Member.id == w.member_id).first()
        dept = db.query(Department).filter(Department.id == w.department_id).first()
        out.append(_serialize_welfare(w, mem, dept))
    return out


@router.post("/reports", status_code=status.HTTP_201_CREATED)
def submit_welfare_report(
    payload: WelfareCreate,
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

    mem = None
    if payload.member_id:
        mem = (
            db.query(Member)
            .filter(Member.id == payload.member_id, Member.church_id == current_user.church_id)
            .first()
        )
    else:
        mem = (
            db.query(Member)
            .filter(Member.user_id == current_user.id, Member.church_id == current_user.church_id)
            .first()
        )
    if not mem:
        raise HTTPException(status_code=400, detail="Member profile is required to submit a welfare report.")

    w = WelfareReport(
        church_id=current_user.church_id,
        branch_id=dept.branch_id,
        department_id=dept.id,
        member_id=mem.id,
        wellbeing_status=payload.wellbeing_status,
        category=payload.category,
        summary=payload.summary.strip(),
        details=payload.details,
        stage="hod",
        status="open",
    )
    db.add(w)
    db.commit()
    db.refresh(w)
    return _serialize_welfare(w, mem, dept)


@router.post("/reports/{report_id}/hod-review")
def hod_review_report(
    report_id: UUID,
    payload: WelfareReviewRequest,
    db: Session = Depends(get_db),
    current_user=Depends(require_roles("super_admin", "church_admin", "branch_admin", "hod")),
):
    w = (
        db.query(WelfareReport)
        .filter(WelfareReport.id == report_id, WelfareReport.church_id == current_user.church_id)
        .first()
    )
    if not w:
        raise HTTPException(status_code=404, detail="Welfare report not found.")

    w.hod_notes = payload.notes
    w.hod_reviewed_by = current_user.id
    w.hod_reviewed_at = datetime.now(timezone.utc)

    if payload.escalate:
        w.stage = "welfare_admin"
        w.status = "escalated"
    elif payload.resolve:
        w.stage = "resolved"
        w.status = "resolved"

    db.commit()
    db.refresh(w)
    mem = db.query(Member).filter(Member.id == w.member_id).first()
    dept = db.query(Department).filter(Department.id == w.department_id).first()
    return _serialize_welfare(w, mem, dept)


@router.post("/reports/{report_id}/welfare-admin-review")
def welfare_admin_review_report(
    report_id: UUID,
    payload: WelfareReviewRequest,
    db: Session = Depends(get_db),
    current_user=Depends(require_roles("super_admin", "church_admin", "welfare_admin")),
):
    w = (
        db.query(WelfareReport)
        .filter(WelfareReport.id == report_id, WelfareReport.church_id == current_user.church_id)
        .first()
    )
    if not w:
        raise HTTPException(status_code=404, detail="Welfare report not found.")

    w.welfare_admin_notes = payload.notes
    w.welfare_reviewed_by = current_user.id
    w.welfare_reviewed_at = datetime.now(timezone.utc)

    if payload.escalate:
        w.stage = "church_admin"
        w.status = "escalated"
    elif payload.resolve:
        w.stage = "resolved"
        w.status = "resolved"

    db.commit()
    db.refresh(w)
    mem = db.query(Member).filter(Member.id == w.member_id).first()
    dept = db.query(Department).filter(Department.id == w.department_id).first()
    return _serialize_welfare(w, mem, dept)


@router.post("/reports/{report_id}/church-admin-review")
def church_admin_review_report(
    report_id: UUID,
    payload: WelfareReviewRequest,
    db: Session = Depends(get_db),
    current_user=Depends(require_roles("super_admin", "church_admin")),
):
    w = (
        db.query(WelfareReport)
        .filter(WelfareReport.id == report_id, WelfareReport.church_id == current_user.church_id)
        .first()
    )
    if not w:
        raise HTTPException(status_code=404, detail="Welfare report not found.")

    w.church_admin_notes = payload.notes
    w.church_admin_reviewed_by = current_user.id
    w.church_admin_reviewed_at = datetime.now(timezone.utc)

    if payload.resolve:
        w.stage = "resolved"
        w.status = "resolved"

    db.commit()
    db.refresh(w)
    mem = db.query(Member).filter(Member.id == w.member_id).first()
    dept = db.query(Department).filter(Department.id == w.department_id).first()
    return _serialize_welfare(w, mem, dept)
