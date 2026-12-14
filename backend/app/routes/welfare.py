from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.church import Role
from app.models.member import Department, Member, MemberDepartment
from app.models.user import User
from app.models.welfare import WelfareReport
from app.security.dependencies import (
    get_current_user,
    require_roles,
    require_writable_church_subscription,
)
from app.security.permissions import get_effective_branch_id

router = APIRouter(
    prefix="/api/welfare",
    tags=["Welfare Escalation"],
    dependencies=[Depends(require_writable_church_subscription)],
)

WELFARE_OFFICER_ROLES = (
    "super_admin",
    "church_admin",
    "branch_admin",
    "welfare_admin",
    "welfare_officer",
)

DEPT_LEADER_ROLES = {"hod", "assistant_hod"}

ALLOWED_CASE_STATUSES = {"open", "no_response", "closed"}


def _get_user_role_name(db: Session, user: User) -> str:
    if getattr(user, "role", None) and getattr(user.role, "name", None):
        return str(user.role.name).strip().lower()
    if getattr(user, "role_id", None):
        role = db.scalar(select(Role).where(Role.id == user.role_id))
        if role and role.name:
            return str(role.name).strip().lower()
    return ""


def _resolve_branch_filter(
    db: Session, user: User, requested_branch_id: UUID | None
) -> UUID | None:
    effective_branch = get_effective_branch_id(db, user)
    if effective_branch is not None:
        if requested_branch_id is not None and requested_branch_id != effective_branch:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access to welfare reports for another branch is not permitted.",
            )
        return effective_branch
    return requested_branch_id


def _enforce_user_branch_access(db: Session, user: User, target_branch_id: UUID | None) -> None:
    effective_branch = get_effective_branch_id(db, user)
    if effective_branch is not None and target_branch_id != effective_branch:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only access welfare reports for your assigned branch.",
        )


def _get_linked_member(db: Session, user: User) -> Member | None:
    return db.scalar(
        select(Member).where(
            Member.user_id == user.id,
            Member.church_id == user.church_id,
        )
    )


def _get_led_department_ids(db: Session, user: User) -> set[UUID]:
    linked_member = _get_linked_member(db, user)
    if linked_member is None:
        return set()
    rows = list(
        db.scalars(
            select(MemberDepartment).where(
                MemberDepartment.member_id == linked_member.id,
                MemberDepartment.church_id == user.church_id,
            )
        ).all()
    )
    return {
        r.department_id
        for r in rows
        if r.department_id is not None
        and str(r.role or "").strip().lower() in DEPT_LEADER_ROLES
    }


def _is_dept_leader_for_report(db: Session, user: User, report: WelfareReport) -> bool:
    if not getattr(report, "department_id", None):
        return False
    linked_member = _get_linked_member(db, user)
    if linked_member is None:
        return False
    if report.branch_id is not None and linked_member.branch_id != report.branch_id:
        return False
    rows = list(
        db.scalars(
            select(MemberDepartment).where(
                MemberDepartment.member_id == linked_member.id,
                MemberDepartment.department_id == report.department_id,
                MemberDepartment.church_id == user.church_id,
            )
        ).all()
    )
    return any(str(r.role or "").strip().lower() in DEPT_LEADER_ROLES for r in rows)


def _enforce_case_update_permission(db: Session, user: User, report: WelfareReport) -> bool:
    role_name = _get_user_role_name(db, user)
    if role_name in WELFARE_OFFICER_ROLES:
        _enforce_user_branch_access(db, user, report.branch_id)
        return False

    if _is_dept_leader_for_report(db, user, report):
        _enforce_user_branch_access(db, user, report.branch_id)
        return True

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Insufficient permissions for this action",
    )


def _normalize_case_status(raw_status: str | None) -> str | None:
    if raw_status is None:
        return None
    cleaned = raw_status.strip().lower().replace(" ", "_")
    if cleaned not in ALLOWED_CASE_STATUSES:
        raise HTTPException(
            status_code=400,
            detail="Invalid status. Allowed values: open, no_response, closed.",
        )
    return cleaned


def _append_feedback_log(existing_notes: str | None, feedback_text: str, actor_label: str) -> str:
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    entry = f"[{stamp} - {actor_label}] {feedback_text.strip()}"
    if existing_notes and existing_notes.strip():
        return f"{existing_notes.strip()}\n{entry}"
    return entry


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


class WelfareCaseUpdateRequest(BaseModel):
    take_up: bool = False
    feedback: str | None = Field(default=None, max_length=2000)
    notes: str | None = Field(default=None, max_length=2000)
    status: str | None = Field(default=None, max_length=30)


def _serialize_welfare(
    w: WelfareReport,
    member: Member | None = None,
    dept: Department | None = None,
) -> dict:
    return {
        "id": str(w.id),
        "church_id": str(w.church_id),
        "branch_id": str(w.branch_id),
        "department_id": str(w.department_id) if w.department_id else None,
        "department_name": dept.name if dept else None,
        "member_id": str(w.member_id) if w.member_id else None,
        "member_name": f"{member.first_name} {member.last_name}".strip() if member else None,
        "wellbeing_status": w.wellbeing_status,
        "category": w.category,
        "summary": w.summary,
        "details": w.details,
        "stage": w.stage,
        "status": w.status,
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
    branch_id: Optional[UUID] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    target_branch = _resolve_branch_filter(db, current_user, branch_id)
    q = db.query(WelfareReport).filter(WelfareReport.church_id == current_user.church_id)

    if target_branch is not None:
        q = q.filter(WelfareReport.branch_id == target_branch)

    role_name = _get_user_role_name(db, current_user)
    if role_name not in WELFARE_OFFICER_ROLES:
        led_dept_ids = _get_led_department_ids(db, current_user)
        linked_member = _get_linked_member(db, current_user)

        if led_dept_ids:
            if linked_member is not None:
                q = q.filter(
                    (WelfareReport.department_id.in_(led_dept_ids))
                    | (WelfareReport.member_id == linked_member.id)
                )
            else:
                q = q.filter(WelfareReport.department_id.in_(led_dept_ids))
        elif linked_member is not None:
            q = q.filter(WelfareReport.member_id == linked_member.id)
        else:
            return []

    if stage:
        q = q.filter(WelfareReport.stage == stage.strip().lower())
    if department_id:
        q = q.filter(WelfareReport.department_id == department_id)

    reports = q.order_by(WelfareReport.created_at.desc()).all()
    out = []
    for w in reports:
        mem = (
            db.query(Member)
            .filter(Member.id == w.member_id, Member.church_id == current_user.church_id)
            .first()
            if w.member_id
            else None
        )
        dept = (
            db.query(Department)
            .filter(Department.id == w.department_id, Department.church_id == current_user.church_id)
            .first()
            if w.department_id
            else None
        )
        out.append(_serialize_welfare(w, mem, dept))
    return out


@router.post("/reports", status_code=status.HTTP_201_CREATED)
def submit_welfare_report(
    payload: WelfareCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dept = (
        db.query(Department)
        .filter(Department.id == payload.department_id, Department.church_id == current_user.church_id)
        .first()
    )
    if not dept:
        raise HTTPException(status_code=404, detail="Department not found.")

    _enforce_user_branch_access(db, current_user, dept.branch_id)

    mem = None
    if payload.member_id:
        mem = (
            db.query(Member)
            .filter(
                Member.id == payload.member_id,
                Member.church_id == current_user.church_id,
                Member.branch_id == dept.branch_id,
            )
            .first()
        )
        if not mem:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Member does not belong to this department's branch.",
            )
    else:
        mem = (
            db.query(Member)
            .filter(
                Member.user_id == current_user.id,
                Member.church_id == current_user.church_id,
                Member.branch_id == dept.branch_id,
            )
            .first()
        )
    if not mem:
        raise HTTPException(
            status_code=400,
            detail="Member profile in this branch is required to submit a welfare report.",
        )

    w = WelfareReport(
        church_id=current_user.church_id,
        branch_id=dept.branch_id,
        department_id=dept.id,
        member_id=mem.id,
        wellbeing_status=payload.wellbeing_status,
        category=payload.category,
        summary=payload.summary.strip(),
        details=payload.details,
        stage="welfare_officer" if payload.category == "truancy_followup" else "hod",
        status="open",
    )
    db.add(w)
    db.commit()
    db.refresh(w)
    return _serialize_welfare(w, mem, dept)


@router.post("/reports/{report_id}/take-up")
@router.patch("/reports/{report_id}/case")
def update_welfare_case(
    report_id: UUID,
    payload: WelfareCaseUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    w = (
        db.query(WelfareReport)
        .filter(WelfareReport.id == report_id, WelfareReport.church_id == current_user.church_id)
        .first()
    )
    if not w:
        raise HTTPException(status_code=404, detail="Welfare report not found.")

    is_dept_hod_actor = _enforce_case_update_permission(db, current_user, w)

    now = datetime.now(timezone.utc)
    actor_name = (
        getattr(current_user, "full_name", None)
        or getattr(current_user, "email", None)
        or ("Department HOD" if is_dept_hod_actor else "Welfare Officer")
    )
    feedback_text = (payload.feedback or payload.notes or "").strip()

    if payload.take_up:
        if not is_dept_hod_actor:
            w.stage = "welfare_officer"
        if not w.status or w.status == "escalated":
            w.status = "open"

    if feedback_text:
        if is_dept_hod_actor:
            w.hod_notes = _append_feedback_log(w.hod_notes, feedback_text, actor_name)
        else:
            w.welfare_admin_notes = _append_feedback_log(
                w.welfare_admin_notes, feedback_text, actor_name
            )
            w.stage = "welfare_officer"

    normalized_status = _normalize_case_status(payload.status)
    if normalized_status:
        w.status = normalized_status
        if normalized_status == "closed":
            w.stage = "closed"
        elif w.stage == "closed":
            w.stage = "hod" if is_dept_hod_actor else "welfare_officer"

    if is_dept_hod_actor:
        w.hod_reviewed_by = current_user.id
        w.hod_reviewed_at = now
    else:
        w.welfare_reviewed_by = current_user.id
        w.welfare_reviewed_at = now

    w.updated_at = now

    db.commit()
    db.refresh(w)
    mem = (
        db.query(Member)
        .filter(Member.id == w.member_id, Member.church_id == current_user.church_id)
        .first()
        if w.member_id
        else None
    )
    dept = (
        db.query(Department)
        .filter(Department.id == w.department_id, Department.church_id == current_user.church_id)
        .first()
        if w.department_id
        else None
    )
    return _serialize_welfare(w, mem, dept)


@router.post("/reports/{report_id}/hod-review")
def hod_review_report(
    report_id: UUID,
    payload: WelfareReviewRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("super_admin", "church_admin", "branch_admin", "hod")),
):
    w = (
        db.query(WelfareReport)
        .filter(WelfareReport.id == report_id, WelfareReport.church_id == current_user.church_id)
        .first()
    )
    if not w:
        raise HTTPException(status_code=404, detail="Welfare report not found.")

    _enforce_user_branch_access(db, current_user, w.branch_id)

    w.hod_notes = payload.notes
    w.hod_reviewed_by = current_user.id
    w.hod_reviewed_at = datetime.now(timezone.utc)

    if payload.escalate:
        w.stage = "welfare_admin"
        w.status = "escalated"
    elif payload.resolve:
        w.stage = "closed"
        w.status = "closed"

    db.commit()
    db.refresh(w)
    mem = (
        db.query(Member)
        .filter(Member.id == w.member_id, Member.church_id == current_user.church_id)
        .first()
        if w.member_id
        else None
    )
    dept = (
        db.query(Department)
        .filter(Department.id == w.department_id, Department.church_id == current_user.church_id)
        .first()
        if w.department_id
        else None
    )
    return _serialize_welfare(w, mem, dept)


@router.post("/reports/{report_id}/welfare-admin-review")
def welfare_admin_review_report(
    report_id: UUID,
    payload: WelfareReviewRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(*WELFARE_OFFICER_ROLES)),
):
    w = (
        db.query(WelfareReport)
        .filter(WelfareReport.id == report_id, WelfareReport.church_id == current_user.church_id)
        .first()
    )
    if not w:
        raise HTTPException(status_code=404, detail="Welfare report not found.")

    _enforce_user_branch_access(db, current_user, w.branch_id)

    w.welfare_admin_notes = payload.notes
    w.welfare_reviewed_by = current_user.id
    w.welfare_reviewed_at = datetime.now(timezone.utc)

    if payload.escalate:
        w.stage = "church_admin"
        w.status = "escalated"
    elif payload.resolve:
        w.stage = "closed"
        w.status = "closed"

    db.commit()
    db.refresh(w)
    mem = (
        db.query(Member)
        .filter(Member.id == w.member_id, Member.church_id == current_user.church_id)
        .first()
        if w.member_id
        else None
    )
    dept = (
        db.query(Department)
        .filter(Department.id == w.department_id, Department.church_id == current_user.church_id)
        .first()
        if w.department_id
        else None
    )
    return _serialize_welfare(w, mem, dept)


@router.post("/reports/{report_id}/church-admin-review")
def church_admin_review_report(
    report_id: UUID,
    payload: WelfareReviewRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("super_admin", "church_admin")),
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
        w.stage = "closed"
        w.status = "closed"

    db.commit()
    db.refresh(w)
    mem = (
        db.query(Member)
        .filter(Member.id == w.member_id, Member.church_id == current_user.church_id)
        .first()
        if w.member_id
        else None
    )
    dept = (
        db.query(Department)
        .filter(Department.id == w.department_id, Department.church_id == current_user.church_id)
        .first()
        if w.department_id
        else None
    )
    return _serialize_welfare(w, mem, dept)