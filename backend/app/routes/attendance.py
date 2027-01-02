import logging
import secrets
from datetime import date, datetime, time, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.attendance import AttendanceRecord, ChurchEvent
from app.models.audit import AuditLog
from app.models.church import Branch, Church, Role
from app.models.member import Department, Member, MemberDepartment
from app.models.welfare import WelfareReport
from app.security.dependencies import (
    get_current_user,
    require_roles,
    require_writable_church_subscription,
)
from app.security.permissions import get_effective_branch_id
from app.services.push_notifications import notify_church_subscribers

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api",
    tags=["Events, Attendance & Department Roles"],
)

protected_router = APIRouter(
    dependencies=[Depends(require_writable_church_subscription)],
)

STAFF_WRITE_ROLES = ("super_admin", "church_admin", "branch_admin", "treasurer")
STAFF_READ_ROLES = ("super_admin", "church_admin", "branch_admin", "treasurer", "auditor")
ADMIN_ROLES = ("super_admin", "church_admin", "branch_admin")
DEPT_LEADER_ROLES = ("hod", "assistant_hod")
ONE_MONTH_DELTA = timedelta(days=30)


class EventCreate(BaseModel):
    branch_id: UUID
    title: str = Field(..., min_length=2, max_length=200)
    event_type: str = Field(default="service", max_length=50)
    department_id: UUID | None = None
    event_date: date
    start_time: str | None = Field(default=None, max_length=20)
    notes: str | None = None


class ManualAttendanceCreate(BaseModel):
    attendee_type: str | None = Field(default=None, pattern="^(member|guest)$")
    member_id: UUID | None = None
    guest_name: str | None = Field(default=None, max_length=200)
    guest_phone: str | None = Field(default=None, max_length=30)
    status: str = Field(default="present", pattern="^(present|late|excused)$")

    @model_validator(mode="after")
    def validate_attendee(self) -> "ManualAttendanceCreate":
        cleaned_guest = (self.guest_name or "").strip()
        resolved_type = (
            self.attendee_type
            or ("guest" if cleaned_guest and not self.member_id else "member")
        )
        self.attendee_type = resolved_type
        if resolved_type == "guest":
            if not cleaned_guest:
                raise ValueError("guest_name is required for guest check-in.")
            self.guest_name = cleaned_guest
            self.guest_phone = (self.guest_phone or "").strip() or None
        else:
            if self.member_id is None:
                raise ValueError("member_id is required for member check-in.")
        return self


class QrCheckInRequest(BaseModel):
    qr_payload: str = Field(..., min_length=3)
    member_id: UUID | None = None
    member_identifier: str | None = None
    status: str = Field(default="present", pattern="^(present|late|excused)$")


class ScanMemberRequest(BaseModel):
    event_id: UUID
    member_qr_payload: str = Field(..., min_length=3)
    status: str = Field(default="present", pattern="^(present|late|excused)$")


class UsherQrCheckInRequest(BaseModel):
    event_id: UUID
    event_qr_token: str = Field(..., min_length=4)
    member_qr_payload: str = Field(..., min_length=3)
    status: str = Field(default="present", pattern="^(present|late|excused)$")


class UsherManualCheckInRequest(BaseModel):
    event_id: UUID
    event_qr_token: str = Field(..., min_length=4)
    attendee_type: str = Field(default="member", pattern="^(member|guest)$")
    member_id: UUID | None = None
    guest_name: str | None = Field(default=None, max_length=200)
    guest_phone: str | None = Field(default=None, max_length=30)
    status: str = Field(default="present", pattern="^(present|late|excused)$")

    @model_validator(mode="after")
    def validate_attendee(self) -> "UsherManualCheckInRequest":
        if self.attendee_type == "guest":
            cleaned = (self.guest_name or "").strip()
            if not cleaned:
                raise ValueError("guest_name is required for guest check-in.")
            self.guest_name = cleaned
            self.guest_phone = (self.guest_phone or "").strip() or None
        elif self.member_id is None:
            raise ValueError("member_id is required for member check-in.")
        return self


class TruancyFollowUpRequest(BaseModel):
    notes: str | None = Field(default=None, max_length=1000)
    missed_streak: int | None = Field(default=None, ge=1)


class AssignDepartmentRoleRequest(BaseModel):
    department_id: UUID
    role: str = Field(default="member", pattern="^(hod|assistant_hod|coordinator|member)$")
    is_primary: bool = False


class DepartmentProjectCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    target_amount: float = Field(default=0.0, ge=0)
    status: str = Field(default="active", pattern="^(planned|active|completed|on_hold)$")


def _extract_qr_token(qr_payload: str) -> str:
    raw = qr_payload.strip()
    if raw.startswith("VY-EVT:"):
        parts = raw.split(":")
        if len(parts) >= 3:
            return parts[2]
    return raw


def _extract_member_qr_token(qr_payload: str) -> str:
    raw = qr_payload.strip()
    if raw.startswith("VY-MEM:"):
        parts = raw.split(":")
        if len(parts) >= 3:
            return parts[2]
    return raw


def _resolve_zoneinfo(tz_name: str | None) -> ZoneInfo:
    if tz_name and tz_name.strip():
        try:
            return ZoneInfo(tz_name.strip())
        except ZoneInfoNotFoundError:
            pass
    for fallback in ("Africa/Accra", "UTC"):
        try:
            return ZoneInfo(fallback)
        except ZoneInfoNotFoundError:
            continue
    return ZoneInfo("UTC")


def _get_event_timezone(db: Session, ev: ChurchEvent) -> ZoneInfo:
    branch = db.query(Branch).filter(Branch.id == ev.branch_id).first()
    church = db.query(Church).filter(Church.id == ev.church_id).first()
    tz_candidate = (
        getattr(branch, "timezone", None)
        or getattr(church, "timezone", None)
        or "Africa/Accra"
    )
    return _resolve_zoneinfo(tz_candidate)


def _parse_start_hour(start_time: str | None) -> int | None:
    if not start_time:
        return None
    raw = start_time.strip().lower()
    if not raw:
        return None
    try:
        is_pm = "pm" in raw
        is_am = "am" in raw
        cleaned = raw.replace("am", "").replace("pm", "").strip()
        hour_part = cleaned.split(":")[0].strip()
        hour = int(hour_part)
        if is_pm and hour < 12:
            hour += 12
        elif is_am and hour == 12:
            hour = 0
        if 0 <= hour <= 23:
            return hour
        return None
    except (ValueError, IndexError):
        return None


def _get_event_checkin_cutoff_local(db: Session, ev: ChurchEvent) -> datetime:
    tz = _get_event_timezone(db, ev)
    start_hour = _parse_start_hour(ev.start_time)

    # Overnight events starting at 6:00 PM (18:00) or later expire at 23:59:59 the following day
    if start_hour is not None and start_hour >= 18:
        next_day = ev.event_date + timedelta(days=1)
        return datetime.combine(next_day, time(23, 59, 59), tzinfo=tz)

    return datetime.combine(ev.event_date, time(23, 59, 59), tzinfo=tz)


def _is_event_checkin_expired(db: Session, ev: ChurchEvent) -> bool:
    tz = _get_event_timezone(db, ev)
    now_local = datetime.now(tz)
    cutoff_local = _get_event_checkin_cutoff_local(db, ev)
    return now_local > cutoff_local


def _is_event_expired_over_one_month(db: Session, ev: ChurchEvent) -> bool:
    tz = _get_event_timezone(db, ev)
    now_local = datetime.now(tz)
    cutoff_local = _get_event_checkin_cutoff_local(db, ev)
    return (now_local - cutoff_local) > ONE_MONTH_DELTA


def _get_user_role_name(db: Session, current_user) -> str:
    role_obj = getattr(current_user, "role", None)
    if role_obj and getattr(role_obj, "name", None):
        return role_obj.name.strip().lower()

    role_row = db.query(Role).filter(Role.id == current_user.role_id).first()
    return role_row.name.strip().lower() if role_row and role_row.name else ""


def _resolve_branch_filter(
    db: Session, current_user, requested_branch_id: UUID | None
) -> UUID | None:
    effective_branch = get_effective_branch_id(db, current_user)
    if effective_branch is not None:
        if requested_branch_id is not None and requested_branch_id != effective_branch:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access to another branch is not permitted.",
            )
        return effective_branch
    return requested_branch_id


def _get_user_department_ids(db: Session, current_user) -> list[UUID]:
    member = (
        db.query(Member)
        .filter(
            Member.user_id == current_user.id,
            Member.church_id == current_user.church_id,
        )
        .first()
    )
    if not member:
        return []

    rows = (
        db.query(MemberDepartment.department_id)
        .filter(
            MemberDepartment.member_id == member.id,
            MemberDepartment.church_id == current_user.church_id,
        )
        .all()
    )
    return [row[0] for row in rows]


def _get_department_role(db: Session, current_user, department_id: UUID) -> str | None:
    member = (
        db.query(Member)
        .filter(
            Member.user_id == current_user.id,
            Member.church_id == current_user.church_id,
        )
        .first()
    )
    if not member:
        return None

    membership = (
        db.query(MemberDepartment)
        .filter(
            MemberDepartment.member_id == member.id,
            MemberDepartment.department_id == department_id,
            MemberDepartment.church_id == current_user.church_id,
        )
        .first()
    )
    return membership.role.strip().lower() if membership and membership.role else None


def _can_access_department_workspace(
    db: Session, current_user, dept: Department
) -> bool:
    effective_branch = get_effective_branch_id(db, current_user)
    if effective_branch is not None and dept.branch_id != effective_branch:
        return False
    role_name = _get_user_role_name(db, current_user)
    if role_name in ADMIN_ROLES:
        return True
    return _get_department_role(db, current_user, dept.id) is not None


def _can_manage_department(db: Session, current_user, dept: Department) -> bool:
    effective_branch = get_effective_branch_id(db, current_user)
    if effective_branch is not None and dept.branch_id != effective_branch:
        return False
    role_name = _get_user_role_name(db, current_user)
    if role_name in ADMIN_ROLES:
        return True
    dept_role = _get_department_role(db, current_user, dept.id)
    return dept_role in DEPT_LEADER_ROLES


def _resolve_followup_department_id(db: Session, church_id: UUID, member: Member) -> UUID | None:
    assigned_link = (
        db.query(MemberDepartment)
        .join(Department, Department.id == MemberDepartment.department_id)
        .filter(
            MemberDepartment.church_id == church_id,
            MemberDepartment.member_id == member.id,
            Department.branch_id == member.branch_id,
        )
        .order_by(MemberDepartment.is_primary.desc())
        .first()
    )
    if assigned_link and assigned_link.department_id:
        return assigned_link.department_id

    any_church_link = (
        db.query(MemberDepartment)
        .filter(
            MemberDepartment.church_id == church_id,
            MemberDepartment.member_id == member.id,
        )
        .order_by(MemberDepartment.is_primary.desc())
        .first()
    )
    return any_church_link.department_id if any_church_link else None


def _serialize_event(
    ev: ChurchEvent,
    attendance_count: int = 0,
    my_attendance_status: str | None = None,
) -> dict:
    return {
        "id": str(ev.id),
        "church_id": str(ev.church_id),
        "branch_id": str(ev.branch_id),
        "title": ev.title,
        "event_type": ev.event_type,
        "department_id": str(ev.department_id) if ev.department_id else None,
        "event_date": ev.event_date.isoformat(),
        "start_time": ev.start_time,
        "qr_token": ev.qr_token,
        "qr_payload": f"VY-EVT:{ev.id}:{ev.qr_token}",
        "is_active": ev.is_active,
        "notes": ev.notes,
        "attendance_count": attendance_count,
        "my_attendance_status": my_attendance_status,
    }


def _serialize_attendance_row(rec: AttendanceRecord, mem: Member | None) -> dict:
    stored_type = (getattr(rec, "attendee_type", None) or "").strip().lower()
    is_guest = stored_type == "guest" or (mem is None and rec.member_id is None)
    resolved_type = "guest" if is_guest else "member"

    guest_name = getattr(rec, "guest_name", None)
    guest_phone = getattr(rec, "guest_phone", None)

    if is_guest:
        display_name = (guest_name or "").strip() or "Guest"
        display_phone = guest_phone
    else:
        display_name = (
            f"{mem.first_name or ''} {mem.last_name or ''}".strip() if mem else "Member"
        )
        display_phone = mem.phone if mem else None

    return {
        "id": str(rec.id),
        "event_id": str(rec.event_id),
        "member_id": str(rec.member_id) if rec.member_id else None,
        "attendee_type": resolved_type,
        "is_guest": is_guest,
        "guest_name": guest_name,
        "guest_phone": guest_phone,
        "member_name": display_name,
        "member_phone": display_phone,
        "check_in_method": rec.check_in_method,
        "status": rec.status,
        "checked_in_at": rec.checked_in_at.isoformat(),
    }


def _verify_usher_event(db: Session, event_id: UUID, event_qr_token: str) -> ChurchEvent:
    ev = (
        db.query(ChurchEvent)
        .filter(
            ChurchEvent.id == event_id,
            ChurchEvent.qr_token == event_qr_token.strip(),
            ChurchEvent.is_active.is_(True),
        )
        .first()
    )
    if not ev:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invalid or inactive event check-in link.",
        )
    if _is_event_checkin_expired(db, ev):
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="Event check-in window has expired.",
        )
    return ev


@router.get("/attendance/usher-event")
def get_usher_event(
    event_id: UUID = Query(...),
    event_qr_token: str = Query(..., min_length=4),
    db: Session = Depends(get_db),
):
    ev = _verify_usher_event(db, event_id, event_qr_token)
    church = db.query(Church).filter(Church.id == ev.church_id).first()
    dept = db.query(Department).filter(Department.id == ev.department_id).first() if ev.department_id else None
    count = db.query(AttendanceRecord).filter(AttendanceRecord.event_id == ev.id).count()
    return {
        "event_id": str(ev.id),
        "title": ev.title,
        "event_type": ev.event_type,
        "event_date": ev.event_date.isoformat(),
        "start_time": ev.start_time,
        "church_name": church.name if church else "The Vineyard",
        "department_name": dept.name if dept else None,
        "attendance_count": count,
    }


@router.get("/attendance/usher-members")
def list_usher_event_members(
    event_id: UUID = Query(...),
    event_qr_token: str = Query(..., min_length=4),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    ev = _verify_usher_event(db, event_id, event_qr_token)

    checked_in_member_ids = [
        row[0]
        for row in db.query(AttendanceRecord.member_id)
        .filter(
            AttendanceRecord.event_id == ev.id,
            AttendanceRecord.member_id.isnot(None),
        )
        .all()
    ]

    query = db.query(Member).filter(
        Member.church_id == ev.church_id,
        Member.branch_id == ev.branch_id,
        Member.membership_status == "active",
    )
    if ev.department_id:
        query = query.join(
            MemberDepartment,
            (MemberDepartment.member_id == Member.id)
            & (MemberDepartment.department_id == ev.department_id)
            & (MemberDepartment.church_id == ev.church_id),
        )
    if checked_in_member_ids:
        query = query.filter(Member.id.notin_(checked_in_member_ids))
    if q and q.strip():
        term = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Member.first_name.ilike(term),
                Member.last_name.ilike(term),
                Member.phone.ilike(term),
            )
        )

    rows = query.order_by(Member.first_name.asc(), Member.last_name.asc()).limit(100).all()
    return [
        {
            "id": str(m.id),
            "full_name": f"{m.first_name} {m.last_name}".strip(),
            "phone": m.phone,
        }
        for m in rows
    ]


@router.post("/attendance/usher-check-in", status_code=status.HTTP_201_CREATED)
def usher_qr_check_in(
    payload: UsherQrCheckInRequest,
    db: Session = Depends(get_db),
):
    ev = _verify_usher_event(db, payload.event_id, payload.event_qr_token)
    token = _extract_member_qr_token(payload.member_qr_payload)
    mem = (
        db.query(Member)
        .filter(
            Member.qr_token == token,
            Member.church_id == ev.church_id,
            Member.branch_id == ev.branch_id,
        )
        .first()
    )
    if not mem:
        raise HTTPException(
            status_code=404,
            detail="Member QR code not recognized for this event's branch.",
        )

    existing = (
        db.query(AttendanceRecord)
        .filter(AttendanceRecord.event_id == ev.id, AttendanceRecord.member_id == mem.id)
        .first()
    )
    already = bool(existing)
    now = datetime.now(timezone.utc)
    if existing:
        existing.check_in_method = "qr"
        existing.status = payload.status
        existing.checked_in_at = now
        db.commit()
        db.refresh(existing)
        rec = existing
    else:
        rec = AttendanceRecord(
            church_id=ev.church_id,
            branch_id=ev.branch_id,
            event_id=ev.id,
            member_id=mem.id,
            attendee_type="member",
            check_in_method="qr",
            status=payload.status,
            recorded_by=ev.created_by,
        )
        db.add(rec)
        db.commit()
        db.refresh(rec)

    total_count = db.query(AttendanceRecord).filter(AttendanceRecord.event_id == ev.id).count()
    return {
        "id": str(rec.id),
        "event_id": str(ev.id),
        "event_title": ev.title,
        "member_id": str(mem.id),
        "member_name": f"{mem.first_name} {mem.last_name}".strip(),
        "check_in_method": rec.check_in_method,
        "status": rec.status,
        "already_checked_in": already,
        "checked_in_at": rec.checked_in_at.isoformat(),
        "attendance_count": total_count,
    }


@router.post("/attendance/usher-manual-check-in", status_code=status.HTTP_201_CREATED)
def usher_manual_check_in(
    payload: UsherManualCheckInRequest,
    db: Session = Depends(get_db),
):
    ev = _verify_usher_event(db, payload.event_id, payload.event_qr_token)
    now = datetime.now(timezone.utc)

    if payload.attendee_type == "guest":
        rec = AttendanceRecord(
            church_id=ev.church_id,
            branch_id=ev.branch_id,
            event_id=ev.id,
            member_id=None,
            attendee_type="guest",
            guest_name=payload.guest_name,
            guest_phone=payload.guest_phone,
            check_in_method="manual",
            status=payload.status,
            checked_in_at=now,
            recorded_by=ev.created_by,
        )
        db.add(rec)
        db.commit()
        db.refresh(rec)
        total_count = db.query(AttendanceRecord).filter(AttendanceRecord.event_id == ev.id).count()
        return {
            "id": str(rec.id),
            "event_id": str(ev.id),
            "attendee_type": "guest",
            "guest_name": rec.guest_name,
            "status": rec.status,
            "already_checked_in": False,
            "checked_in_at": rec.checked_in_at.isoformat(),
            "attendance_count": total_count,
        }

    mem = (
        db.query(Member)
        .filter(
            Member.id == payload.member_id,
            Member.church_id == ev.church_id,
            Member.branch_id == ev.branch_id,
        )
        .first()
    )
    if not mem:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Member not found in this event's branch.",
        )

    existing = (
        db.query(AttendanceRecord)
        .filter(AttendanceRecord.event_id == ev.id, AttendanceRecord.member_id == mem.id)
        .first()
    )
    already = bool(existing)
    if existing:
        existing.attendee_type = "member"
        existing.status = payload.status
        existing.checked_in_at = now
        db.commit()
        db.refresh(existing)
        rec = existing
    else:
        rec = AttendanceRecord(
            church_id=ev.church_id,
            branch_id=ev.branch_id,
            event_id=ev.id,
            member_id=mem.id,
            attendee_type="member",
            check_in_method="manual",
            status=payload.status,
            checked_in_at=now,
            recorded_by=ev.created_by,
        )
        db.add(rec)
        db.commit()
        db.refresh(rec)

    total_count = db.query(AttendanceRecord).filter(AttendanceRecord.event_id == ev.id).count()
    return {
        "id": str(rec.id),
        "event_id": str(ev.id),
        "attendee_type": "member",
        "member_id": str(mem.id),
        "member_name": f"{mem.first_name} {mem.last_name}".strip(),
        "status": rec.status,
        "already_checked_in": already,
        "checked_in_at": rec.checked_in_at.isoformat(),
        "attendance_count": total_count,
    }


@protected_router.get("/attendance/truancy")
def list_truant_members(
    missed_streak: int = Query(default=2, ge=1, le=50),
    branch_id: UUID | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user=Depends(require_roles(*STAFF_READ_ROLES)),
):
    target_branch = _resolve_branch_filter(db, current_user, branch_id)

    ev_q = db.query(ChurchEvent).filter(
        ChurchEvent.church_id == current_user.church_id,
        ChurchEvent.department_id.is_(None),
    )
    if target_branch:
        ev_q = ev_q.filter(ChurchEvent.branch_id == target_branch)
    events_desc = ev_q.order_by(ChurchEvent.event_date.desc(), ChurchEvent.created_at.desc()).all()

    mem_q = db.query(Member).filter(
        Member.church_id == current_user.church_id,
        Member.membership_status == "active",
    )
    if target_branch:
        mem_q = mem_q.filter(Member.branch_id == target_branch)
    active_members = mem_q.order_by(Member.last_name.asc(), Member.first_name.asc()).all()

    if not events_desc or not active_members:
        return []

    followup_q = db.query(WelfareReport.member_id).filter(
        WelfareReport.church_id == current_user.church_id,
        WelfareReport.category == "truancy_followup",
        WelfareReport.status != "closed",
    )
    if target_branch:
        followup_q = followup_q.filter(WelfareReport.branch_id == target_branch)
    existing_followups = followup_q.all()
    pending_followup_member_ids = {row[0] for row in existing_followups if row[0]}

    event_ids = [ev.id for ev in events_desc]
    event_date_by_id = {ev.id: ev.event_date for ev in events_desc}

    rec_q = db.query(AttendanceRecord).filter(
        AttendanceRecord.church_id == current_user.church_id,
        AttendanceRecord.event_id.in_(event_ids),
        AttendanceRecord.member_id.isnot(None),
    )
    if target_branch:
        rec_q = rec_q.filter(AttendanceRecord.branch_id == target_branch)
    records = rec_q.all()

    attended_map: dict[tuple[UUID, UUID], date] = {}
    for rec in records:
        if rec.status in ("present", "late", "excused"):
            ev_dt = event_date_by_id.get(rec.event_id)
            prev_dt = attended_map.get((rec.member_id, rec.event_id))
            if ev_dt and (prev_dt is None or ev_dt > prev_dt):
                attended_map[(rec.member_id, rec.event_id)] = ev_dt

    today = date.today()
    truant_list = []

    for mem in active_members:
        if mem.id in pending_followup_member_ids:
            continue

        member_created_date = (
            mem.created_at.date()
            if getattr(mem, "created_at", None) is not None
            else None
        )

        last_attended: date | None = None
        for ev in events_desc:
            if member_created_date and ev.event_date < member_created_date:
                continue
            if (mem.id, ev.id) in attended_map:
                if last_attended is None or ev.event_date > last_attended:
                    last_attended = ev.event_date

        if last_attended is None:
            continue

        streak = 0
        for ev in events_desc:
            if member_created_date and ev.event_date < member_created_date:
                continue
            if ev.event_date <= last_attended:
                break
            if (mem.id, ev.id) not in attended_map:
                streak += 1

        if streak >= missed_streak:
            days_since = (today - last_attended).days
            truant_list.append(
                {
                    "member_id": str(mem.id),
                    "branch_id": str(mem.branch_id),
                    "full_name": f"{mem.first_name} {mem.last_name}".strip(),
                    "phone": mem.phone,
                    "email": mem.email,
                    "missed_streak": streak,
                    "last_attended_date": last_attended.isoformat(),
                    "days_since_last_attendance": days_since,
                }
            )

    truant_list.sort(key=lambda item: (-item["missed_streak"], item["full_name"]))
    return truant_list


@protected_router.post("/attendance/truancy/{member_id}/follow-up", status_code=status.HTTP_201_CREATED)
def create_truancy_follow_up(
    member_id: UUID,
    payload: TruancyFollowUpRequest,
    db: Session = Depends(get_db),
    current_user=Depends(require_roles(*STAFF_WRITE_ROLES)),
):
    mem_q = db.query(Member).filter(
        Member.id == member_id,
        Member.church_id == current_user.church_id,
    )
    effective_branch = get_effective_branch_id(db, current_user)
    if effective_branch:
        mem_q = mem_q.filter(Member.branch_id == effective_branch)
    mem = mem_q.first()
    if not mem:
        raise HTTPException(status_code=404, detail="Member not found.")

    department_id = _resolve_followup_department_id(db, current_user.church_id, mem)

    existing_open = (
        db.query(WelfareReport)
        .filter(
            WelfareReport.church_id == current_user.church_id,
            WelfareReport.branch_id == mem.branch_id,
            WelfareReport.member_id == mem.id,
            WelfareReport.category == "truancy_followup",
            WelfareReport.status != "closed",
        )
        .order_by(WelfareReport.created_at.desc())
        .first()
    )

    missed_count = payload.missed_streak or 0
    streak_label = f" ({missed_count} missed)" if missed_count else ""
    summary = f"Truancy follow-up: {mem.first_name} {mem.last_name}{streak_label}".strip()
    default_notes = (
        f"Missed {missed_count} consecutive service(s)/event(s)."
        if missed_count
        else "Missed consecutive service(s)/event(s)."
    )

    if existing_open:
        existing_open.summary = summary[:250]
        if payload.notes and payload.notes.strip():
            existing_open.details = payload.notes.strip()
        elif not existing_open.details:
            existing_open.details = default_notes
        db.commit()
        db.refresh(existing_open)
        return {
            "id": str(existing_open.id),
            "member_id": str(mem.id),
            "branch_id": str(mem.branch_id),
            "department_id": str(existing_open.department_id) if existing_open.department_id else None,
            "missed_streak": missed_count,
            "summary": existing_open.summary,
            "stage": existing_open.stage,
            "status": existing_open.status,
            "deduplicated": True,
        }

    report = WelfareReport(
        church_id=current_user.church_id,
        branch_id=mem.branch_id,
        department_id=department_id,
        member_id=mem.id,
        category="truancy_followup",
        summary=summary[:250],
        details=(payload.notes or default_notes).strip(),
        stage="welfare_officer",
        status="open",
    )
    db.add(report)
    db.flush()
    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=mem.branch_id,
            user_id=current_user.id,
            action="attendance.truancy_followup_created",
            table_name="welfare_reports",
            record_id=report.id,
            new_value={
                "member_id": str(mem.id),
                "department_id": str(department_id) if department_id else None,
                "welfare_report_id": str(report.id),
                "missed_streak": missed_count,
                "stage": "welfare_officer",
            },
        )
    )
    db.commit()
    db.refresh(report)
    return {
        "id": str(report.id),
        "member_id": str(mem.id),
        "branch_id": str(mem.branch_id),
        "department_id": str(department_id) if department_id else None,
        "missed_streak": missed_count,
        "summary": report.summary,
        "stage": report.stage,
        "status": report.status,
    }


@protected_router.get("/departments/{department_id}/members")
def list_department_members(
    department_id: UUID,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    dept = (
        db.query(Department)
        .filter(Department.id == department_id, Department.church_id == current_user.church_id)
        .first()
    )
    if not dept:
        raise HTTPException(status_code=404, detail="Department not found.")

    if not _can_access_department_workspace(db, current_user, dept):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not assigned to this department or branch.",
        )

    rows = (
        db.query(MemberDepartment, Member)
        .join(Member, Member.id == MemberDepartment.member_id)
        .filter(
            MemberDepartment.department_id == department_id,
            MemberDepartment.church_id == current_user.church_id,
            Member.branch_id == dept.branch_id,
        )
        .all()
    )
    return [
        {
            "member_id": str(mem.id),
            "branch_id": str(mem.branch_id),
            "department_id": str(dept.id),
            "department_name": dept.name,
            "first_name": mem.first_name,
            "last_name": mem.last_name,
            "full_name": f"{mem.first_name} {mem.last_name}",
            "phone": mem.phone,
            "email": mem.email,
            "role": md.role,
            "is_primary": md.is_primary,
            "qr_token": mem.qr_token,
            "qr_payload": f"VY-MEM:{mem.id}:{mem.qr_token}",
        }
        for md, mem in rows
    ]


@protected_router.post("/members/{member_id}/departments", status_code=status.HTTP_201_CREATED)
def assign_member_department_role(
    member_id: UUID,
    payload: AssignDepartmentRoleRequest,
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

    if not _can_manage_department(db, current_user, dept):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admins or department HODs in this branch can assign department members or roles.",
        )

    mem = (
        db.query(Member)
        .filter(
            Member.id == member_id,
            Member.church_id == current_user.church_id,
            Member.branch_id == dept.branch_id,
        )
        .first()
    )
    if not mem:
        raise HTTPException(
            status_code=404,
            detail="Member not found in this department's branch.",
        )

    if payload.is_primary:
        existing_primaries = (
            db.query(MemberDepartment)
            .filter(
                MemberDepartment.member_id == mem.id,
                MemberDepartment.church_id == current_user.church_id,
                MemberDepartment.is_primary.is_(True),
            )
            .all()
        )
        for item in existing_primaries:
            item.is_primary = False

    existing = (
        db.query(MemberDepartment)
        .filter(
            MemberDepartment.member_id == mem.id,
            MemberDepartment.department_id == dept.id,
            MemberDepartment.church_id == current_user.church_id,
        )
        .first()
    )
    if existing:
        existing.role = payload.role
        existing.is_primary = payload.is_primary
        md = existing
        action = "member_department.updated"
    else:
        md = MemberDepartment(
            church_id=current_user.church_id,
            member_id=mem.id,
            department_id=dept.id,
            role=payload.role,
            is_primary=payload.is_primary,
        )
        db.add(md)
        action = "member_department.assigned"

    db.flush()
    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=dept.branch_id,
            user_id=current_user.id,
            action=action,
            table_name="member_departments",
            record_id=mem.id,
            new_value={
                "member_id": str(mem.id),
                "department_id": str(dept.id),
                "role": md.role,
                "is_primary": md.is_primary,
            },
        )
    )
    db.commit()
    db.refresh(md)

    return {
        "member_id": str(mem.id),
        "member_name": f"{mem.first_name} {mem.last_name}",
        "department_id": str(dept.id),
        "department_name": dept.name,
        "role": md.role,
        "is_primary": md.is_primary,
    }


@protected_router.get("/departments/{department_id}/workspace")
def get_department_workspace(
    department_id: UUID,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    dept = (
        db.query(Department)
        .filter(Department.id == department_id, Department.church_id == current_user.church_id)
        .first()
    )
    if not dept:
        raise HTTPException(status_code=404, detail="Department not found.")

    if not _can_access_department_workspace(db, current_user, dept):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not assigned to this department or branch.",
        )

    dept_role = _get_department_role(db, current_user, department_id)
    can_manage = _can_manage_department(db, current_user, dept)

    member_rows = (
        db.query(MemberDepartment, Member)
        .join(Member, Member.id == MemberDepartment.member_id)
        .filter(
            MemberDepartment.department_id == department_id,
            MemberDepartment.church_id == current_user.church_id,
            Member.branch_id == dept.branch_id,
        )
        .all()
    )
    members_data = [
        {
            "member_id": str(mem.id),
            "first_name": mem.first_name,
            "last_name": mem.last_name,
            "full_name": f"{mem.first_name} {mem.last_name}",
            "phone": mem.phone,
            "role": md.role,
            "is_primary": md.is_primary,
            "qr_token": mem.qr_token,
            "qr_payload": f"VY-MEM:{mem.id}:{mem.qr_token}",
        }
        for md, mem in member_rows
    ]

    hods = [m for m in members_data if m["role"] in DEPT_LEADER_ROLES]

    ev_list = (
        db.query(ChurchEvent)
        .filter(
            ChurchEvent.church_id == current_user.church_id,
            ChurchEvent.branch_id == dept.branch_id,
            ChurchEvent.department_id == department_id,
        )
        .order_by(ChurchEvent.event_date.desc())
        .all()
    )
    events_data = [
        _serialize_event(
            ev,
            db.query(AttendanceRecord).filter(AttendanceRecord.event_id == ev.id).count(),
        )
        for ev in ev_list
    ]

    role_name = _get_user_role_name(db, current_user)
    w_q = db.query(WelfareReport).filter(
        WelfareReport.church_id == current_user.church_id,
        WelfareReport.branch_id == dept.branch_id,
        WelfareReport.department_id == department_id,
    )
    if role_name not in ADMIN_ROLES:
        hod_stage_or_esc = (WelfareReport.stage == "hod") | (
            WelfareReport.stage == "escalated_welfare"
        )
        if hasattr(WelfareReport, "escalated_from_hod"):
            hod_stage_or_esc = hod_stage_or_esc | (WelfareReport.escalated_from_hod.is_(True))
        if hasattr(WelfareReport, "recipient_type"):
            w_q = w_q.filter(
                WelfareReport.recipient_type == "hod",
                hod_stage_or_esc,
            )
        else:
            w_q = w_q.filter(hod_stage_or_esc)

    w_list = w_q.order_by(WelfareReport.created_at.desc()).all()
    welfare_data = [
        {
            "id": str(w.id),
            "summary": w.summary,
            "wellbeing_status": w.wellbeing_status,
            "category": w.category,
            "recipient_type": getattr(w, "recipient_type", None)
            or ("hod" if str(w.stage or "").lower() == "hod" else "welfare_officer"),
            "escalated_from_hod": bool(getattr(w, "escalated_from_hod", False))
            or str(w.stage or "").strip().lower() == "escalated_welfare",
            "stage": w.stage,
            "status": w.status,
            "details": w.details,
        }
        for w in w_list
    ]

    return {
        "department": {
            "id": str(dept.id),
            "branch_id": str(dept.branch_id),
            "name": dept.name,
            "description": dept.description,
        },
        "current_user_dept_role": dept_role,
        "can_manage_department": can_manage,
        "hods": hods,
        "members": members_data,
        "events": events_data,
        "welfare_reports": welfare_data,
    }


@protected_router.get("/events")
def list_events(
    branch_id: UUID | None = Query(default=None),
    department_id: UUID | None = Query(default=None),
    include_expired: bool = Query(default=False),
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    target_branch = _resolve_branch_filter(db, current_user, branch_id)
    q = db.query(ChurchEvent).filter(ChurchEvent.church_id == current_user.church_id)
    if target_branch:
        q = q.filter(ChurchEvent.branch_id == target_branch)

    role_name = _get_user_role_name(db, current_user)
    if department_id:
        if role_name not in ADMIN_ROLES:
            allowed_dept_ids = _get_user_department_ids(db, current_user)
            if department_id not in allowed_dept_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You are not assigned to this department.",
                )
        q = q.filter(ChurchEvent.department_id == department_id)
    elif role_name not in STAFF_READ_ROLES:
        allowed_dept_ids = _get_user_department_ids(db, current_user)
        if allowed_dept_ids:
            q = q.filter(
                or_(
                    ChurchEvent.department_id.is_(None),
                    ChurchEvent.department_id.in_(allowed_dept_ids),
                )
            )
        else:
            q = q.filter(ChurchEvent.department_id.is_(None))

    events = q.order_by(ChurchEvent.event_date.desc(), ChurchEvent.created_at.desc()).all()
    if not include_expired:
        events = [ev for ev in events if not _is_event_expired_over_one_month(db, ev)]

    my_member = (
        db.query(Member)
        .filter(
            Member.church_id == current_user.church_id,
            Member.user_id == current_user.id,
        )
        .first()
    )

    my_status_by_event_id: dict[UUID, str] = {}
    if my_member and events:
        event_ids = [ev.id for ev in events]
        my_records = (
            db.query(AttendanceRecord)
            .filter(
                AttendanceRecord.church_id == current_user.church_id,
                AttendanceRecord.member_id == my_member.id,
                AttendanceRecord.event_id.in_(event_ids),
            )
            .all()
        )
        for rec in my_records:
            my_status_by_event_id[rec.event_id] = rec.status

    results = []
    for ev in events:
        count = db.query(AttendanceRecord).filter(AttendanceRecord.event_id == ev.id).count()
        results.append(_serialize_event(ev, count, my_status_by_event_id.get(ev.id)))
    return results


@protected_router.post("/events", status_code=status.HTTP_201_CREATED)
def create_event(
    payload: EventCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    target_branch = _resolve_branch_filter(db, current_user, payload.branch_id)

    if payload.department_id:
        dept = (
            db.query(Department)
            .filter(Department.id == payload.department_id, Department.church_id == current_user.church_id)
            .first()
        )
        if not dept:
            raise HTTPException(status_code=404, detail="Department not found in your church.")
        if target_branch and dept.branch_id != target_branch:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Department does not belong to the selected branch.",
            )
        if not _can_manage_department(db, current_user, dept):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only staff or department HODs in this branch can create events for this department.",
            )
        target_branch = dept.branch_id
    else:
        role_name = _get_user_role_name(db, current_user)
        if role_name not in STAFF_WRITE_ROLES:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Department leaders can only create events inside their assigned department.",
            )

    ev = ChurchEvent(
        church_id=current_user.church_id,
        branch_id=target_branch,
        title=payload.title.strip(),
        event_type=payload.event_type.strip(),
        department_id=payload.department_id,
        event_date=payload.event_date,
        start_time=payload.start_time,
        qr_token=secrets.token_urlsafe(16),
        is_active=True,
        notes=payload.notes,
        created_by=current_user.id,
    )
    db.add(ev)
    db.commit()
    db.refresh(ev)

    try:
        time_part = f" at {ev.start_time}" if ev.start_time else ""
        notify_church_subscribers(
            db,
            church_id=ev.church_id,
            title=f"New Event: {ev.title}",
            body=f"{ev.event_date.isoformat()}{time_part}",
            url="/?tab=events",
            tag=f"event-{ev.id}",
            branch_id=ev.branch_id,
            department_id=ev.department_id,
            include_user_id=current_user.id,
            exclude_user_id=None,
        )
    except Exception:
        logger.exception("Failed to dispatch push notification for event %s", ev.id)

    return _serialize_event(ev, 0)


@protected_router.get("/events/{event_id}/attendance")
def list_event_attendance(
    event_id: UUID,
    db: Session = Depends(get_db),
    current_user=Depends(require_roles(*STAFF_READ_ROLES)),
):
    ev = (
        db.query(ChurchEvent)
        .filter(ChurchEvent.id == event_id, ChurchEvent.church_id == current_user.church_id)
        .first()
    )
    if not ev:
        raise HTTPException(status_code=404, detail="Event not found.")

    _resolve_branch_filter(db, current_user, ev.branch_id)

    rows = (
        db.query(AttendanceRecord, Member)
        .outerjoin(Member, Member.id == AttendanceRecord.member_id)
        .filter(
            AttendanceRecord.event_id == event_id,
            AttendanceRecord.church_id == current_user.church_id,
            AttendanceRecord.branch_id == ev.branch_id,
        )
        .order_by(AttendanceRecord.checked_in_at.desc())
        .all()
    )
    return [_serialize_attendance_row(rec, mem) for rec, mem in rows]


@protected_router.post("/events/{event_id}/attendance", status_code=status.HTTP_201_CREATED)
def record_manual_attendance(
    event_id: UUID,
    payload: ManualAttendanceCreate,
    db: Session = Depends(get_db),
    current_user=Depends(require_roles(*STAFF_WRITE_ROLES)),
):
    ev = (
        db.query(ChurchEvent)
        .filter(ChurchEvent.id == event_id, ChurchEvent.church_id == current_user.church_id)
        .first()
    )
    if not ev:
        raise HTTPException(status_code=404, detail="Event not found.")

    _resolve_branch_filter(db, current_user, ev.branch_id)

    if _is_event_checkin_expired(db, ev):
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="Event check-in window has expired.",
        )

    now = datetime.now(timezone.utc)

    if payload.attendee_type == "guest":
        rec = AttendanceRecord(
            church_id=current_user.church_id,
            branch_id=ev.branch_id,
            event_id=ev.id,
            member_id=None,
            attendee_type="guest",
            guest_name=payload.guest_name,
            guest_phone=payload.guest_phone,
            check_in_method="manual",
            status=payload.status,
            checked_in_at=now,
            recorded_by=current_user.id,
        )
        db.add(rec)
        db.commit()
        db.refresh(rec)
        return _serialize_attendance_row(rec, None)

    mem = (
        db.query(Member)
        .filter(
            Member.id == payload.member_id,
            Member.church_id == current_user.church_id,
            Member.branch_id == ev.branch_id,
        )
        .first()
    )
    if not mem:
        raise HTTPException(
            status_code=404,
            detail="Member not found in this event's branch.",
        )

    existing = (
        db.query(AttendanceRecord)
        .filter(AttendanceRecord.event_id == ev.id, AttendanceRecord.member_id == mem.id)
        .first()
    )
    if existing:
        existing.attendee_type = "member"
        existing.status = payload.status
        existing.checked_in_at = now
        existing.recorded_by = current_user.id
        db.commit()
        db.refresh(existing)
        rec = existing
    else:
        rec = AttendanceRecord(
            church_id=current_user.church_id,
            branch_id=ev.branch_id,
            event_id=ev.id,
            member_id=mem.id,
            attendee_type="member",
            check_in_method="manual",
            status=payload.status,
            checked_in_at=now,
            recorded_by=current_user.id,
        )
        db.add(rec)
        db.commit()
        db.refresh(rec)

    return _serialize_attendance_row(rec, mem)


@protected_router.post("/attendance/scan-member", status_code=status.HTTP_201_CREATED)
def scan_member_for_event(
    payload: ScanMemberRequest,
    db: Session = Depends(get_db),
    current_user=Depends(require_roles(*STAFF_WRITE_ROLES)),
):
    ev = (
        db.query(ChurchEvent)
        .filter(
            ChurchEvent.id == payload.event_id,
            ChurchEvent.church_id == current_user.church_id,
            ChurchEvent.is_active.is_(True),
        )
        .first()
    )
    if not ev:
        raise HTTPException(status_code=404, detail="Active event not found.")

    _resolve_branch_filter(db, current_user, ev.branch_id)

    if _is_event_checkin_expired(db, ev):
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="Event check-in window has expired.",
        )

    token = _extract_member_qr_token(payload.member_qr_payload)
    mem = (
        db.query(Member)
        .filter(
            Member.qr_token == token,
            Member.church_id == current_user.church_id,
            Member.branch_id == ev.branch_id,
        )
        .first()
    )
    if not mem:
        raise HTTPException(
            status_code=404,
            detail="Member QR code not recognized for this event's branch.",
        )

    existing = (
        db.query(AttendanceRecord)
        .filter(AttendanceRecord.event_id == ev.id, AttendanceRecord.member_id == mem.id)
        .first()
    )
    already = bool(existing)
    if existing:
        existing.check_in_method = "qr"
        existing.status = payload.status
        existing.checked_in_at = datetime.now(timezone.utc)
        existing.recorded_by = current_user.id
        db.commit()
        db.refresh(existing)
        rec = existing
    else:
        rec = AttendanceRecord(
            church_id=current_user.church_id,
            branch_id=ev.branch_id,
            event_id=ev.id,
            member_id=mem.id,
            check_in_method="qr",
            status=payload.status,
            recorded_by=current_user.id,
        )
        db.add(rec)
        db.commit()
        db.refresh(rec)

    return {
        "id": str(rec.id),
        "event_id": str(ev.id),
        "event_title": ev.title,
        "member_id": str(mem.id),
        "member_name": f"{mem.first_name} {mem.last_name}".strip(),
        "member_qr_payload": f"VY-MEM:{mem.id}:{mem.qr_token}",
        "check_in_method": rec.check_in_method,
        "status": rec.status,
        "already_checked_in": already,
        "checked_in_at": rec.checked_in_at.isoformat(),
    }


@protected_router.post("/attendance/qr-check-in", status_code=status.HTTP_201_CREATED)
def qr_check_in(
    payload: QrCheckInRequest,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    token = _extract_qr_token(payload.qr_payload)
    ev = (
        db.query(ChurchEvent)
        .filter(
            ChurchEvent.qr_token == token,
            ChurchEvent.church_id == current_user.church_id,
            ChurchEvent.is_active.is_(True),
        )
        .first()
    )
    if not ev:
        raise HTTPException(status_code=404, detail="Invalid or inactive event QR code.")

    _resolve_branch_filter(db, current_user, ev.branch_id)

    mem = None
    if payload.member_id:
        mem = (
            db.query(Member)
            .filter(
                Member.id == payload.member_id,
                Member.church_id == current_user.church_id,
                Member.branch_id == ev.branch_id,
            )
            .first()
        )
    elif payload.member_identifier:
        ident = payload.member_identifier.strip()
        mem = (
            db.query(Member)
            .filter(
                Member.church_id == current_user.church_id,
                Member.branch_id == ev.branch_id,
                (Member.phone == ident) | (Member.email == ident),
            )
            .first()
        )

    if not mem:
        raise HTTPException(
            status_code=404,
            detail="Member not found in this event's branch for check-in.",
        )

    existing = (
        db.query(AttendanceRecord)
        .filter(AttendanceRecord.event_id == ev.id, AttendanceRecord.member_id == mem.id)
        .first()
    )
    already = bool(existing)
    if existing:
        existing.check_in_method = "qr"
        existing.status = payload.status
        existing.checked_in_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(existing)
        rec = existing
    else:
        rec = AttendanceRecord(
            church_id=current_user.church_id,
            branch_id=ev.branch_id,
            event_id=ev.id,
            member_id=mem.id,
            check_in_method="qr",
            status=payload.status,
            recorded_by=current_user.id,
        )
        db.add(rec)
        db.commit()
        db.refresh(rec)

    return {
        "id": str(rec.id),
        "event_id": str(ev.id),
        "event_title": ev.title,
        "member_id": str(mem.id),
        "member_name": f"{mem.first_name} {mem.last_name}".strip(),
        "check_in_method": rec.check_in_method,
        "status": rec.status,
        "already_checked_in": already,
        "checked_in_at": rec.checked_in_at.isoformat(),
    }


router.include_router(protected_router)