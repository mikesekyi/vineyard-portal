import csv
from datetime import date, datetime, timezone
import io
import re
import secrets
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.audit import AuditLog
from app.models.church import Branch, Church, Role
from app.models.member import Department, FamilyGroup, Member, MemberDepartment
from app.models.member_invite import MemberInvite
from app.models.user import AuthToken, User
from app.routes.auth import create_member_invite_link
from app.schemas.members import (
    DepartmentCreate,
    DepartmentResponse,
    DepartmentUpdate,
    FamilyGroupCreate,
    FamilyGroupResponse,
    FamilyMemberSummary,
    MemberCreate,
    MemberDepartmentResponse,
    MemberResponse,
    MemberUpdate,
)
from app.security.dependencies import (
    get_current_user,
    require_roles,
    require_writable_church_subscription,
)
from app.security.password import hash_password
from app.security.permissions import get_effective_branch_id
from app.services.brevo_invites import send_member_invite_via_brevo

router = APIRouter(
    prefix="/api",
    tags=["Departments & Members"],
    dependencies=[Depends(require_writable_church_subscription)],
)

ADMIN_ROLES = ("super_admin", "church_admin", "branch_admin")
STAFF_ROLES = ("super_admin", "church_admin", "branch_admin", "treasurer", "auditor")
DIRECTORY_WRITE_ROLES = ("super_admin", "church_admin", "branch_admin")
DEPENDENT_FAMILY_ROLES = {"child", "dependent"}
VALID_FAMILY_ROLES = {"head", "spouse", "child", "dependent", "other"}
DEPARTMENT_VIEW_PERMISSIONS = {"departments.view", "department.view"}

IMPORT_TEMPLATE_HEADERS = [
    "first_name",
    "other_names",
    "last_name",
    "country_code",
    "phone",
    "email",
    "gender",
    "date_of_birth",
    "address",
    "emergency_contact_name",
    "emergency_contact_country_code",
    "emergency_contact_phone",
    "membership_status",
    "inactive_reason",
    "branch_name",
    "family_name",
    "family_role",
]

IMPORT_TEMPLATE_SAMPLE_ROW = [
    "Kwame",
    "Kofi",
    "Mensah",
    "+233",
    "240000000",
    "kwame.mensah@example.com",
    "male",
    "1992-05-14",
    "12 Liberation Link, Accra",
    "Ama Mensah (Spouse)",
    "+233",
    "209876543",
    "active",
    "",
    "Main Branch",
    "The Mensah Family",
    "head",
]

HEADER_ALIASES = {
    "first name": "first_name",
    "firstname": "first_name",
    "given_name": "first_name",
    "other name": "other_names",
    "other names": "other_names",
    "middle_name": "other_names",
    "middle name": "other_names",
    "last name": "last_name",
    "lastname": "last_name",
    "surname": "last_name",
    "country code": "country_code",
    "dial_code": "country_code",
    "mobile": "phone",
    "mobile_number": "phone",
    "phone_number": "phone",
    "e_mail": "email",
    "email_address": "email",
    "sex": "gender",
    "dob": "date_of_birth",
    "birth_date": "date_of_birth",
    "date of birth": "date_of_birth",
    "status": "membership_status",
    "membership status": "membership_status",
    "reason": "inactive_reason",
    "inactive reason": "inactive_reason",
    "branch": "branch_name",
    "branch name": "branch_name",
    "family": "family_name",
    "family group": "family_name",
    "family name": "family_name",
    "family role": "family_role",
    "emergency contact": "emergency_contact_name",
    "emergency_contact": "emergency_contact_name",
    "emergency_phone": "emergency_contact_phone",
}

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _canonical_header(raw_header: str | None) -> str:
    cleaned = re.sub(r"\s+", " ", (raw_header or "").replace("\ufeff", "").strip().lower())
    return HEADER_ALIASES.get(cleaned, cleaned.replace(" ", "_"))


def _detect_csv_delimiter(sample_text: str) -> str:
    first_lines = "\n".join(sample_text.splitlines()[:5])
    try:
        dialect = csv.Sniffer().sniff(first_lines, delimiters=",;\t|")
        return dialect.delimiter
    except csv.Error:
        return ","


def _parse_dob(raw_dob: str) -> date | None:
    cleaned = (raw_dob or "").strip()
    if not cleaned:
        return None
    try:
        return date.fromisoformat(cleaned[:10])
    except ValueError:
        pass
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(cleaned, fmt).date()
        except ValueError:
            continue
    return None


def _format_full_name(
    first_name: str | None,
    other_names: str | None,
    last_name: str | None,
) -> str:
    return " ".join(
        part.strip()
        for part in (first_name, other_names, last_name)
        if part and part.strip()
    )


def _normalize_country_code(raw_code: str | None, default: str = "+233") -> str:
    cleaned = (raw_code or "").strip()
    if not cleaned:
        return default
    digits = re.sub(r"\D+", "", cleaned)
    if not digits:
        return default
    if digits.startswith("00") and len(digits) > 4:
        digits = digits[2:]
    return f"+{digits}"


def _normalize_local_phone(raw_phone: str | None, country_code: str) -> str:
    raw = (raw_phone or "").strip()
    if not raw:
        return ""
    cc_digits = _normalize_country_code(country_code).lstrip("+")
    digits = re.sub(r"\D+", "", raw)
    if not digits:
        return ""
    if digits.startswith("00") and cc_digits and digits.startswith(f"00{cc_digits}"):
        digits = digits[2 + len(cc_digits) :]
    elif cc_digits and digits.startswith(cc_digits) and len(digits) > len(cc_digits) + 5:
        digits = digits[len(cc_digits) :]
    return digits.lstrip("0")


def _format_e164_phone(country_code: str | None, phone: str | None) -> str | None:
    if not phone or not phone.strip():
        return None
    cc = _normalize_country_code(country_code)
    local = _normalize_local_phone(phone, cc)
    if not local:
        return phone.strip()
    return f"{cc}{local}"


def _normalize_phone_digits(raw_phone: str) -> str:
    digits = re.sub(r"\D+", "", raw_phone or "")
    if digits.startswith("233") and len(digits) == 12:
        return "0" + digits[3:]
    if len(digits) == 9 and digits[0] in ("2", "5"):
        return "0" + digits
    return digits


def _resolve_church_and_branch_names(
    db: Session,
    *,
    church_id: uuid.UUID,
    branch_id: uuid.UUID | None,
) -> tuple[str | None, str | None]:
    church = db.scalar(select(Church).where(Church.id == church_id))
    branch = (
        db.scalar(
            select(Branch).where(
                Branch.id == branch_id,
                Branch.church_id == church_id,
            )
        )
        if branch_id is not None
        else None
    )
    return (
        church.name if church and church.name else None,
        branch.name if branch and branch.name else None,
    )


def _dispatch_member_invite(
    *,
    member_name: str,
    invite_url: str,
    email: str | None,
    phone: str | None,
    church_name: str | None = None,
    branch_name: str | None = None,
) -> dict[str, bool]:
    try:
        delivery = send_member_invite_via_brevo(
            member_name=member_name,
            invite_url=invite_url,
            email=email,
            phone=phone,
            church_name=church_name,
            branch_name=branch_name,
        )
        if isinstance(delivery, dict):
            return {
                "email": bool(delivery.get("email")),
                "sms": bool(delivery.get("sms")),
                "whatsapp": bool(delivery.get("whatsapp")),
            }
    except Exception:
        pass
    return {"email": False, "sms": False, "whatsapp": False}


def _get_global_member_role(db: Session) -> Role | None:
    role = db.scalar(
        select(Role).where(Role.name == "member", Role.church_id.is_(None))
    )
    if role is not None:
        return role
    return db.scalar(select(Role).where(Role.name == "member"))


def _find_active_church_user(
    db: Session,
    *,
    church_id: uuid.UUID,
    email: str | None,
    phone: str | None,
) -> User | None:
    conditions = []
    if email:
        conditions.append(User.email == email.lower().strip())
    if phone:
        conditions.append(User.phone == phone.strip())
    if not conditions:
        return None
    return db.scalar(
        select(User).where(
            User.church_id == church_id,
            User.status == "active",
            or_(*conditions),
        )
    )


def _revoke_user_refresh_tokens(db: Session, *, church_id: uuid.UUID, user_id: uuid.UUID) -> None:
    now = datetime.now(timezone.utc)
    tokens = list(
        db.scalars(
            select(AuthToken).where(
                AuthToken.church_id == church_id,
                AuthToken.user_id == user_id,
                AuthToken.purpose == "refresh",
                AuthToken.revoked_at.is_(None),
            )
        ).all()
    )
    for tok in tokens:
        tok.revoked_at = now


class MemberImportRequest(BaseModel):
    csv_content: str = Field(..., min_length=1)
    branch_id: uuid.UUID | None = None
    create_invites: bool = True


class MemberDeactivateRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=500)
    revoke_user_access: bool = True


class BulkMemberInviteRequest(BaseModel):
    member_ids: list[uuid.UUID] = Field(..., min_length=1, max_length=200)


def _serialize_department(dept: Department) -> dict:
    return {
        "id": str(dept.id),
        "church_id": str(dept.church_id),
        "branch_id": str(dept.branch_id),
        "name": dept.name,
        "description": dept.description,
    }


def _serialize_family_group(fg: FamilyGroup) -> dict:
    return {
        "id": str(fg.id),
        "church_id": str(fg.church_id),
        "branch_id": str(fg.branch_id),
        "family_name": fg.family_name,
        "notes": fg.notes,
    }


def _serialize_member(member: Member) -> dict:
    return {
        "id": str(member.id),
        "church_id": str(member.church_id),
        "branch_id": str(member.branch_id),
        "user_id": str(member.user_id) if member.user_id else None,
        "family_id": str(member.family_id) if getattr(member, "family_id", None) else None,
        "family_role": getattr(member, "family_role", None),
        "first_name": member.first_name,
        "other_names": getattr(member, "other_names", None),
        "last_name": member.last_name,
        "country_code": getattr(member, "country_code", None) or "+233",
        "phone": member.phone,
        "email": member.email,
        "gender": member.gender,
        "date_of_birth": member.date_of_birth.isoformat() if member.date_of_birth else None,
        "address": member.address,
        "emergency_contact_name": getattr(member, "emergency_contact_name", None),
        "emergency_contact_country_code": getattr(member, "emergency_contact_country_code", None),
        "emergency_contact_phone": getattr(member, "emergency_contact_phone", None),
        "membership_status": member.membership_status,
        "inactive_reason": getattr(member, "inactive_reason", None),
        "qr_token": member.qr_token,
        "qr_payload": f"VY-MEM:{member.id}:{member.qr_token}",
    }


def _attach_family_context(db: Session, member: Member, church_id: uuid.UUID) -> Member:
    family_id = getattr(member, "family_id", None)
    if family_id is None:
        setattr(member, "family_name", None)
        setattr(member, "family_members", [])
        return member

    fg = db.scalar(
        select(FamilyGroup).where(
            FamilyGroup.id == family_id,
            FamilyGroup.church_id == church_id,
        )
    )
    setattr(member, "family_name", fg.family_name if fg else None)

    relatives = list(
        db.scalars(
            select(Member)
            .where(
                Member.family_id == family_id,
                Member.church_id == church_id,
                Member.id != member.id,
            )
            .order_by(Member.last_name.asc(), Member.first_name.asc())
        ).all()
    )
    summaries = [
        FamilyMemberSummary(
            id=rel.id,
            first_name=rel.first_name,
            other_names=getattr(rel, "other_names", None),
            last_name=rel.last_name,
            full_name=_format_full_name(
                rel.first_name,
                getattr(rel, "other_names", None),
                rel.last_name,
            ),
            family_role=getattr(rel, "family_role", None),
            date_of_birth=rel.date_of_birth,
            gender=rel.gender,
            country_code=getattr(rel, "country_code", None) or "+233",
            phone=rel.phone,
            membership_status=rel.membership_status,
            has_login=rel.user_id is not None,
        )
        for rel in relatives
    ]
    setattr(member, "family_members", summaries)
    return member


def _attach_invite_context(
    db: Session,
    members: list[Member],
    church_id: uuid.UUID,
) -> list[Member]:
    if not members:
        return members

    member_ids = [m.id for m in members]
    user_ids = [m.user_id for m in members if m.user_id is not None]

    users_by_id: dict[uuid.UUID, User] = {}
    if user_ids:
        user_rows = list(
            db.scalars(
                select(User).where(
                    User.church_id == church_id,
                    User.id.in_(user_ids),
                )
            ).all()
        )
        users_by_id = {u.id: u for u in user_rows}

    latest_invite_by_member: dict[uuid.UUID, MemberInvite] = {}
    invite_rows = list(
        db.scalars(
            select(MemberInvite)
            .where(
                MemberInvite.church_id == church_id,
                MemberInvite.member_id.in_(member_ids),
            )
            .order_by(MemberInvite.created_at.desc())
        ).all()
    )
    for inv in invite_rows:
        if inv.member_id not in latest_invite_by_member:
            latest_invite_by_member[inv.member_id] = inv

    now = datetime.now(timezone.utc)

    for m in members:
        user = users_by_id.get(m.user_id) if m.user_id is not None else None
        inv = latest_invite_by_member.get(m.id)

        invited_at = inv.created_at if inv is not None else None
        invite_expires_at = inv.expires_at if inv is not None else None
        invite_accepted_at = inv.used_at if inv is not None else None

        password_set = bool(
            user is not None and not bool(getattr(user, "must_change_password", True))
        )

        if invite_accepted_at is not None or password_set:
            invite_status = "activated"
            password_set = True
        elif inv is not None and inv.used_at is None:
            expires_at = inv.expires_at
            if expires_at is not None and expires_at.tzinfo is None:
                expires_at = expires_at.replace(tzinfo=timezone.utc)
            if expires_at is not None and expires_at <= now:
                invite_status = "expired"
            else:
                invite_status = "pending"
        elif user is not None:
            invite_status = "pending"
        else:
            invite_status = "no_account"

        setattr(m, "invite_status", invite_status)
        setattr(m, "password_set", password_set)
        setattr(m, "invited_at", invited_at)
        setattr(m, "invite_expires_at", invite_expires_at)
        setattr(m, "invite_accepted_at", invite_accepted_at)

    return members


def _ensure_branch_in_church(db: Session, branch_id: uuid.UUID, church_id: uuid.UUID) -> Branch:
    branch = db.scalar(
        select(Branch).where(Branch.id == branch_id, Branch.church_id == church_id)
    )
    if branch is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Branch not found in this church",
        )
    return branch


def _ensure_family_group_in_church(
    db: Session, family_id: uuid.UUID, church_id: uuid.UUID
) -> FamilyGroup:
    fg = db.scalar(
        select(FamilyGroup).where(FamilyGroup.id == family_id, FamilyGroup.church_id == church_id)
    )
    if fg is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Family group not found in this church",
        )
    return fg


def _ensure_user_in_church(db: Session, user_id: uuid.UUID, church_id: uuid.UUID) -> User:
    user = db.scalar(
        select(User).where(User.id == user_id, User.church_id == church_id)
    )
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Linked user not found in this church",
        )
    return user


def _resolve_role(db: Session, current_user: User) -> Role | None:
    role_obj = getattr(current_user, "role", None)
    if role_obj is not None:
        return role_obj
    if getattr(current_user, "role_id", None) is None:
        return None
    return db.scalar(select(Role).where(Role.id == current_user.role_id))


def _get_role_permissions(db: Session, current_user: User) -> set[str]:
    role_row = _resolve_role(db, current_user)
    if role_row is None:
        return set()
    raw_perms = getattr(role_row, "permissions", None) or []
    if isinstance(raw_perms, dict):
        return {str(k).strip().lower() for k, enabled in raw_perms.items() if enabled}
    if isinstance(raw_perms, (list, tuple, set)):
        return {str(p).strip().lower() for p in raw_perms if p}
    return set()


def _user_can_view_all_departments(db: Session, current_user: User) -> bool:
    role_row = _resolve_role(db, current_user)
    role_name = ((getattr(role_row, "name", None) or "")).strip().lower()
    if role_name in ADMIN_ROLES:
        return True
    perms = _get_role_permissions(db, current_user)
    return bool(perms & DEPARTMENT_VIEW_PERMISSIONS)


def _user_has_staff_role(db: Session, current_user: User) -> bool:
    role_row = _resolve_role(db, current_user)
    role_name = ((getattr(role_row, "name", None) or "")).strip().lower()
    return role_name in STAFF_ROLES


def _issue_and_send_member_invite(
    db: Session,
    *,
    member: Member,
    actor_user: User,
) -> dict:
    if member.membership_status != "active":
        raise ValueError("Member is inactive")

    e164_phone = _format_e164_phone(getattr(member, "country_code", None), member.phone)
    full_name = _format_full_name(
        member.first_name,
        getattr(member, "other_names", None),
        member.last_name,
    )

    linked_user: User | None = None
    if member.user_id is not None:
        linked_user = db.scalar(
            select(User).where(
                User.id == member.user_id,
                User.church_id == actor_user.church_id,
            )
        )

    if linked_user is None and (member.email or e164_phone or member.phone):
        linked_user = _find_active_church_user(
            db,
            church_id=actor_user.church_id,
            email=member.email,
            phone=e164_phone or member.phone,
        )

    if linked_user is None:
        if not (member.email or e164_phone or member.phone):
            raise ValueError("Member has neither email nor phone number")

        member_role = _get_global_member_role(db)
        if member_role is None:
            raise ValueError("Default 'member' role not found")

        linked_user = User(
            church_id=actor_user.church_id,
            branch_id=member.branch_id,
            role_id=member_role.id,
            full_name=full_name,
            email=member.email.lower().strip() if member.email else None,
            phone=e164_phone or (member.phone.strip() if member.phone else None),
            password_hash=hash_password(secrets.token_urlsafe(24)),
            status="active",
            must_change_password=True,
        )
        db.add(linked_user)
        db.flush()
        member.user_id = linked_user.id
    elif linked_user.status != "active":
        linked_user.status = "active"

    invite_url = create_member_invite_link(
        db,
        church_id=actor_user.church_id,
        user_id=linked_user.id,
        member_id=member.id,
    )

    db.add(
        AuditLog(
            church_id=actor_user.church_id,
            branch_id=member.branch_id,
            user_id=actor_user.id,
            action="member.invite_regenerated",
            table_name="member_invites",
            record_id=member.id,
            new_value={"member_id": str(member.id), "user_id": str(linked_user.id)},
        )
    )

    church_name, branch_name = _resolve_church_and_branch_names(
        db,
        church_id=actor_user.church_id,
        branch_id=member.branch_id,
    )
    delivery = _dispatch_member_invite(
        member_name=full_name,
        invite_url=invite_url,
        email=member.email,
        phone=e164_phone or member.phone,
        church_name=church_name,
        branch_name=branch_name,
    )

    return {
        "member_id": str(member.id),
        "member_name": full_name,
        "invite_url": invite_url,
        "delivery": delivery,
    }


# --- Family Groups ---

@router.get("/family-groups", response_model=list[FamilyGroupResponse])
def list_family_groups(
    branch_id: uuid.UUID | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[FamilyGroup]:
    stmt = select(FamilyGroup).where(FamilyGroup.church_id == current_user.church_id)
    if branch_id is not None:
        stmt = stmt.where(FamilyGroup.branch_id == branch_id)
    stmt = stmt.order_by(FamilyGroup.family_name.asc())
    return list(db.scalars(stmt).all())


@router.post("/family-groups", response_model=FamilyGroupResponse, status_code=status.HTTP_201_CREATED)
def create_family_group(
    payload: FamilyGroupCreate,
    current_user: User = Depends(require_roles(*DIRECTORY_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> FamilyGroup:
    _ensure_branch_in_church(db, payload.branch_id, current_user.church_id)

    fg = FamilyGroup(
        church_id=current_user.church_id,
        branch_id=payload.branch_id,
        family_name=payload.family_name.strip(),
        notes=payload.notes.strip() if payload.notes else None,
    )
    db.add(fg)
    db.flush()

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=fg.branch_id,
            user_id=current_user.id,
            action="family_group.created",
            table_name="family_groups",
            record_id=fg.id,
            new_value=_serialize_family_group(fg),
        )
    )
    db.commit()
    db.refresh(fg)
    return fg


# --- Departments ---

@router.get("/departments", response_model=list[DepartmentResponse])
def list_departments(
    branch_id: uuid.UUID | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[Department]:
    if _user_can_view_all_departments(db, current_user):
        stmt = select(Department).where(Department.church_id == current_user.church_id)
        if branch_id is not None:
            stmt = stmt.where(Department.branch_id == branch_id)
        stmt = stmt.order_by(Department.name.asc())
        return list(db.scalars(stmt).all())

    linked_member = db.scalar(
        select(Member).where(
            Member.user_id == current_user.id,
            Member.church_id == current_user.church_id,
        )
    )
    if linked_member is None:
        return []

    stmt = (
        select(Department)
        .join(MemberDepartment, MemberDepartment.department_id == Department.id)
        .where(
            MemberDepartment.member_id == linked_member.id,
            MemberDepartment.church_id == current_user.church_id,
            Department.church_id == current_user.church_id,
        )
    )
    if branch_id is not None:
        stmt = stmt.where(Department.branch_id == branch_id)
    stmt = stmt.order_by(Department.name.asc())
    return list(db.scalars(stmt).all())


@router.post("/departments", response_model=DepartmentResponse, status_code=status.HTTP_201_CREATED)
def create_department(
    payload: DepartmentCreate,
    current_user: User = Depends(require_roles(*DIRECTORY_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> Department:
    _ensure_branch_in_church(db, payload.branch_id, current_user.church_id)

    dept = Department(
        church_id=current_user.church_id,
        branch_id=payload.branch_id,
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
    )
    db.add(dept)

    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A department with this name already exists in this branch",
        )

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=dept.branch_id,
            user_id=current_user.id,
            action="department.created",
            table_name="departments",
            record_id=dept.id,
            new_value=_serialize_department(dept),
        )
    )
    db.commit()
    db.refresh(dept)
    return dept


@router.patch("/departments/{department_id}", response_model=DepartmentResponse)
def update_department(
    department_id: uuid.UUID,
    payload: DepartmentUpdate,
    current_user: User = Depends(require_roles(*DIRECTORY_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> Department:
    dept = db.scalar(
        select(Department).where(
            Department.id == department_id,
            Department.church_id == current_user.church_id,
        )
    )
    if dept is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Department not found")

    old_snapshot = _serialize_department(dept)

    if payload.name is not None:
        dept.name = payload.name.strip()
    if payload.description is not None:
        dept.description = payload.description.strip() or None

    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A department with this name already exists in this branch",
        )

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=dept.branch_id,
            user_id=current_user.id,
            action="department.updated",
            table_name="departments",
            record_id=dept.id,
            old_value=old_snapshot,
            new_value=_serialize_department(dept),
        )
    )
    db.commit()
    db.refresh(dept)
    return dept


# --- Members ---

@router.get("/members/import-template")
def download_member_import_template(
    current_user: User = Depends(require_roles(*DIRECTORY_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> Response:
    effective_branch = get_effective_branch_id(db, current_user)
    branch_label = "Main Branch"
    if effective_branch is not None:
        b_row = db.scalar(
            select(Branch).where(
                Branch.id == effective_branch,
                Branch.church_id == current_user.church_id,
            )
        )
        if b_row:
            branch_label = b_row.name
    else:
        main_branch = db.scalar(
            select(Branch)
            .where(Branch.church_id == current_user.church_id)
            .order_by(Branch.is_main.desc(), Branch.name.asc())
        )
        if main_branch:
            branch_label = main_branch.name

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(IMPORT_TEMPLATE_HEADERS)
    sample_row = list(IMPORT_TEMPLATE_SAMPLE_ROW)
    sample_row[14] = branch_label
    writer.writerow(sample_row)

    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="vineyard_members_template.csv"',
        },
    )


@router.post("/members/import", status_code=status.HTTP_201_CREATED)
def import_members_from_csv(
    payload: MemberImportRequest,
    current_user: User = Depends(require_roles(*DIRECTORY_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    raw_csv = (payload.csv_content or "").lstrip("\ufeff").strip()
    if not raw_csv:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="CSV content is empty",
        )

    delimiter = _detect_csv_delimiter(raw_csv)
    reader = csv.DictReader(io.StringIO(raw_csv), delimiter=delimiter)
    if not reader.fieldnames:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="CSV header row is missing",
        )

    header_map = {
        raw_h: _canonical_header(raw_h)
        for raw_h in reader.fieldnames
        if raw_h and raw_h.strip()
    }
    normalized_headers = set(header_map.values())
    required_cols = {"first_name", "last_name", "phone"}
    missing_cols = sorted(required_cols - normalized_headers)
    if missing_cols:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"CSV missing required column(s): {', '.join(missing_cols)}",
        )

    effective_branch_id = get_effective_branch_id(db, current_user)
    church_row = db.scalar(select(Church).where(Church.id == current_user.church_id))
    church_name = church_row.name if church_row and church_row.name else None

    church_branches = list(
        db.scalars(select(Branch).where(Branch.church_id == current_user.church_id)).all()
    )
    branch_by_id = {b.id: b for b in church_branches}
    branch_by_name = {
        (b.name or "").strip().lower(): b for b in church_branches if b.name
    }
    fallback_branch = (
        branch_by_id.get(effective_branch_id)
        if effective_branch_id is not None
        else (
            branch_by_id.get(payload.branch_id)
            if payload.branch_id is not None
            else next(
                (b for b in church_branches if b.is_main),
                church_branches[0] if church_branches else None,
            )
        )
    )

    if fallback_branch is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No branch available in this church for member import",
        )

    existing_family_groups = list(
        db.scalars(
            select(FamilyGroup).where(FamilyGroup.church_id == current_user.church_id)
        ).all()
    )
    family_group_by_key = {
        (str(fg.branch_id), (fg.family_name or "").strip().lower()): fg
        for fg in existing_family_groups
    }

    existing_members = list(
        db.scalars(
            select(Member).where(
                Member.church_id == current_user.church_id,
                Member.membership_status == "active",
            )
        ).all()
    )
    branch_phones: dict[tuple[str, str], str] = {}
    branch_emails: dict[tuple[str, str], str] = {}
    for m in existing_members:
        b_key = str(m.branch_id)
        owner_name = (
            _format_full_name(m.first_name, getattr(m, "other_names", None), m.last_name)
            or "Existing Member"
        )
        e164_existing = _format_e164_phone(getattr(m, "country_code", None), m.phone) or (m.phone or "")
        for p_key in {_normalize_phone_digits(m.phone or ""), _normalize_phone_digits(e164_existing)}:
            if p_key:
                branch_phones.setdefault((b_key, p_key), owner_name)
        if m.email and m.email.strip():
            branch_emails.setdefault((b_key, m.email.strip().lower()), owner_name)

    member_role = _get_global_member_role(db) if payload.create_invites else None

    imported_members: list[dict] = []
    errors: list[dict] = []
    skipped_count = 0

    for row_num, raw_row in enumerate(reader, start=2):
        row: dict[str, str] = {}
        for k, v in (raw_row or {}).items():
            canon_k = header_map.get(k) or _canonical_header(k)
            if canon_k:
                row[canon_k] = (v or "").strip()

        if not any(row.values()):
            continue

        first_name = row.get("first_name", "")
        other_names = row.get("other_names", "") or None
        last_name = row.get("last_name", "")
        country_code = _normalize_country_code(row.get("country_code", ""))
        phone = _normalize_local_phone(row.get("phone", ""), country_code)
        email_raw = row.get("email", "")
        clean_email = email_raw.lower() if email_raw else None

        if not first_name or not last_name or not phone:
            skipped_count += 1
            errors.append(
                {
                    "row": row_num,
                    "reason": "first_name, last_name, and phone are required",
                }
            )
            continue

        if clean_email and not EMAIL_RE.match(clean_email):
            skipped_count += 1
            errors.append(
                {
                    "row": row_num,
                    "reason": f"Invalid email '{email_raw}'",
                }
            )
            continue

        if effective_branch_id is not None:
            target_branch = branch_by_id.get(effective_branch_id)
        else:
            row_branch_name = row.get("branch_name", "").lower()
            if row_branch_name:
                target_branch = branch_by_name.get(row_branch_name)
                if target_branch is None:
                    skipped_count += 1
                    errors.append(
                        {
                            "row": row_num,
                            "reason": f"Branch '{row.get('branch_name')}' not found in church",
                        }
                    )
                    continue
            else:
                target_branch = fallback_branch

        if target_branch is None:
            skipped_count += 1
            errors.append(
                {
                    "row": row_num,
                    "reason": "Valid branch could not be resolved",
                }
            )
            continue

        dob_raw = row.get("date_of_birth", "")
        dob_parsed = _parse_dob(dob_raw)
        if dob_raw and dob_parsed is None:
            skipped_count += 1
            errors.append(
                {
                    "row": row_num,
                    "reason": f"Invalid date_of_birth '{dob_raw}' (expected YYYY-MM-DD)",
                }
            )
            continue

        status_raw = (row.get("membership_status", "") or "active").lower()
        if status_raw not in ("active", "inactive"):
            status_raw = "active"
        inactive_reason = (row.get("inactive_reason", "") or None) if status_raw == "inactive" else None

        family_role_raw = (row.get("family_role", "") or "").lower()
        clean_family_role = family_role_raw if family_role_raw in VALID_FAMILY_ROLES else None

        target_family_id: uuid.UUID | None = None
        family_name_raw = row.get("family_name", "")
        if family_name_raw:
            fg_key = (str(target_branch.id), family_name_raw.lower())
            fg = family_group_by_key.get(fg_key)
            if fg is None:
                fg = FamilyGroup(
                    church_id=current_user.church_id,
                    branch_id=target_branch.id,
                    family_name=family_name_raw,
                )
                db.add(fg)
                db.flush()
                family_group_by_key[fg_key] = fg
            target_family_id = fg.id

        b_key = str(target_branch.id)
        e164_phone = _format_e164_phone(country_code, phone) or phone
        norm_phone = _normalize_phone_digits(e164_phone)
        owner_label = _format_full_name(first_name, other_names, last_name)

        matched_phone_owner = branch_phones.get((b_key, norm_phone)) if norm_phone else None
        matched_email_owner = branch_emails.get((b_key, clean_email)) if clean_email else None

        if status_raw == "active" and (matched_phone_owner or matched_email_owner):
            reasons = []
            if matched_phone_owner:
                reasons.append(f"phone matches {matched_phone_owner}")
            if matched_email_owner:
                reasons.append(f"email matches {matched_email_owner}")
            skipped_count += 1
            errors.append(
                {
                    "row": row_num,
                    "reason": f"Duplicate active member in branch '{target_branch.name}' ({'; '.join(reasons)})",
                }
            )
            continue

        clean_gender = (row.get("gender", "") or "").lower() or None
        clean_address = row.get("address", "") or None
        ec_name = row.get("emergency_contact_name", "") or None
        ec_phone_raw = row.get("emergency_contact_phone", "") or ""
        ec_country_code = (
            _normalize_country_code(row.get("emergency_contact_country_code", ""), country_code)
            if ec_phone_raw
            else None
        )
        ec_phone = (
            _normalize_local_phone(ec_phone_raw, ec_country_code or country_code)
            if ec_phone_raw
            else None
        )

        member = Member(
            church_id=current_user.church_id,
            branch_id=target_branch.id,
            family_id=target_family_id,
            family_role=clean_family_role,
            first_name=first_name,
            other_names=other_names,
            last_name=last_name,
            country_code=country_code,
            phone=phone,
            email=clean_email,
            gender=clean_gender,
            date_of_birth=dob_parsed,
            address=clean_address,
            emergency_contact_name=ec_name,
            emergency_contact_country_code=ec_country_code,
            emergency_contact_phone=ec_phone,
            membership_status=status_raw,
            inactive_reason=inactive_reason,
            qr_token=secrets.token_urlsafe(12),
        )
        db.add(member)

        try:
            with db.begin_nested():
                db.flush()
        except IntegrityError:
            skipped_count += 1
            errors.append(
                {
                    "row": row_num,
                    "reason": "Database conflict while inserting member",
                }
            )
            continue

        if status_raw == "active":
            for p_key in {_normalize_phone_digits(phone), norm_phone}:
                if p_key:
                    branch_phones[(b_key, p_key)] = owner_label
            if clean_email:
                branch_emails[(b_key, clean_email)] = owner_label

        invite_url: str | None = None
        invite_delivery: dict[str, bool] | None = None
        is_dependent = clean_family_role in DEPENDENT_FAMILY_ROLES
        if (
            payload.create_invites
            and status_raw == "active"
            and not is_dependent
            and member_role is not None
        ):
            existing_user = _find_active_church_user(
                db,
                church_id=current_user.church_id,
                email=clean_email,
                phone=e164_phone,
            )
            if existing_user is None:
                try:
                    with db.begin_nested():
                        existing_user = User(
                            church_id=current_user.church_id,
                            branch_id=target_branch.id,
                            role_id=member_role.id,
                            full_name=owner_label,
                            email=clean_email,
                            phone=e164_phone,
                            password_hash=hash_password(secrets.token_urlsafe(24)),
                            status="active",
                            must_change_password=True,
                        )
                        db.add(existing_user)
                        db.flush()
                except IntegrityError:
                    existing_user = None

            if existing_user is not None:
                member.user_id = existing_user.id
                try:
                    with db.begin_nested():
                        invite_url = create_member_invite_link(
                            db,
                            church_id=current_user.church_id,
                            user_id=existing_user.id,
                            member_id=member.id,
                        )
                except IntegrityError:
                    invite_url = None
                if invite_url:
                    invite_delivery = _dispatch_member_invite(
                        member_name=owner_label,
                        invite_url=invite_url,
                        email=clean_email,
                        phone=e164_phone,
                        church_name=church_name,
                        branch_name=target_branch.name,
                    )

        serialized = _serialize_member(member)
        if invite_url:
            serialized["invite_url"] = invite_url
            serialized["invite_delivery"] = invite_delivery
        imported_members.append(serialized)

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=effective_branch_id or payload.branch_id or fallback_branch.id,
            user_id=current_user.id,
            action="members.imported_csv",
            table_name="members",
            record_id=current_user.church_id,
            new_value={
                "imported_count": len(imported_members),
                "skipped_count": skipped_count,
                "error_count": len(errors),
            },
        )
    )
    db.commit()

    return {
        "imported_count": len(imported_members),
        "skipped_count": skipped_count,
        "errors": errors,
        "imported_members": imported_members,
    }


@router.get("/members/invite-status")
def get_members_invite_status(
    branch_id: uuid.UUID | None = Query(default=None),
    status_filter: str | None = Query(
        default=None,
        description="all | activated | pending | expired | no_account",
    ),
    q: str | None = Query(default=None, description="Search name, phone, or email"),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    stmt = select(Member).where(Member.church_id == current_user.church_id)
    if branch_id is not None:
        stmt = stmt.where(Member.branch_id == branch_id)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Member.first_name.ilike(pattern),
                Member.other_names.ilike(pattern),
                Member.last_name.ilike(pattern),
                Member.phone.ilike(pattern),
                Member.email.ilike(pattern),
            )
        )
    stmt = stmt.order_by(Member.last_name.asc(), Member.first_name.asc())
    rows = list(db.scalars(stmt).all())
    _attach_invite_context(db, rows, current_user.church_id)

    counts = {"all": len(rows), "activated": 0, "pending": 0, "expired": 0, "no_account": 0}
    items = []
    for m in rows:
        st = getattr(m, "invite_status", "no_account")
        counts[st] = counts.get(st, 0) + 1
        if status_filter and status_filter != "all" and st != status_filter:
            continue
        items.append(
            {
                "member_id": str(m.id),
                "branch_id": str(m.branch_id),
                "user_id": str(m.user_id) if m.user_id else None,
                "full_name": _format_full_name(
                    m.first_name,
                    getattr(m, "other_names", None),
                    m.last_name,
                ),
                "email": m.email,
                "country_code": getattr(m, "country_code", None) or "+233",
                "phone": m.phone,
                "membership_status": m.membership_status,
                "invite_status": st,
                "password_set": bool(getattr(m, "password_set", False)),
                "invited_at": getattr(m, "invited_at", None),
                "invite_expires_at": getattr(m, "invite_expires_at", None),
                "invite_accepted_at": getattr(m, "invite_accepted_at", None),
            }
        )

    return {"counts": counts, "items": items}


@router.get("/members", response_model=list[MemberResponse])
def list_members(
    branch_id: uuid.UUID | None = Query(default=None),
    membership_status: str | None = Query(default=None),
    q: str | None = Query(default=None, description="Search name, phone, or email"),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
    db: Session = Depends(get_db),
) -> list[Member]:
    stmt = select(Member).where(Member.church_id == current_user.church_id)
    if branch_id is not None:
        stmt = stmt.where(Member.branch_id == branch_id)
    if membership_status:
        stmt = stmt.where(Member.membership_status == membership_status)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Member.first_name.ilike(pattern),
                Member.other_names.ilike(pattern),
                Member.last_name.ilike(pattern),
                Member.phone.ilike(pattern),
                Member.email.ilike(pattern),
            )
        )
    stmt = stmt.order_by(Member.last_name.asc(), Member.first_name.asc())
    rows = list(db.scalars(stmt).all())
    _attach_invite_context(db, rows, current_user.church_id)
    return [_attach_family_context(db, m, current_user.church_id) for m in rows]


@router.get("/members/{member_id}", response_model=MemberResponse)
def get_member(
    member_id: uuid.UUID,
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
    db: Session = Depends(get_db),
) -> Member:
    member = db.scalar(
        select(Member).where(
            Member.id == member_id,
            Member.church_id == current_user.church_id,
        )
    )
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")
    _attach_invite_context(db, [member], current_user.church_id)
    return _attach_family_context(db, member, current_user.church_id)


@router.post("/members", response_model=MemberResponse, status_code=status.HTTP_201_CREATED)
def create_member(
    payload: MemberCreate,
    current_user: User = Depends(require_roles(*DIRECTORY_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> Member:
    _ensure_branch_in_church(db, payload.branch_id, current_user.church_id)

    raw_family_id = getattr(payload, "family_id", None)
    if raw_family_id is not None:
        _ensure_family_group_in_church(db, raw_family_id, current_user.church_id)

    explicit_user: User | None = None
    if payload.user_id is not None:
        explicit_user = _ensure_user_in_church(db, payload.user_id, current_user.church_id)

    raw_family_role = getattr(payload, "family_role", None)
    clean_family_role = (
        raw_family_role.strip().lower()
        if isinstance(raw_family_role, str) and raw_family_role.strip()
        else None
    )
    is_dependent_without_login = (
        clean_family_role in DEPENDENT_FAMILY_ROLES and explicit_user is None
    )

    clean_first_name = payload.first_name.strip()
    clean_other_names = (
        payload.other_names.strip()
        if payload.other_names and payload.other_names.strip()
        else None
    )
    clean_last_name = payload.last_name.strip()
    full_name = _format_full_name(clean_first_name, clean_other_names, clean_last_name)

    clean_country_code = _normalize_country_code(payload.country_code)
    clean_email = payload.email.lower().strip() if payload.email and payload.email.strip() else None
    clean_phone = (
        _normalize_local_phone(payload.phone, clean_country_code)
        if payload.phone and payload.phone.strip()
        else None
    )
    e164_phone = _format_e164_phone(clean_country_code, clean_phone)
    clean_status = payload.membership_status.strip().lower()
    clean_inactive_reason = (
        payload.inactive_reason.strip()
        if getattr(payload, "inactive_reason", None) and payload.inactive_reason.strip()
        else None
    )

    ec_phone_raw = (
        payload.emergency_contact_phone.strip()
        if payload.emergency_contact_phone and payload.emergency_contact_phone.strip()
        else None
    )
    ec_country_code = (
        _normalize_country_code(payload.emergency_contact_country_code, clean_country_code)
        if ec_phone_raw
        else None
    )
    ec_phone = (
        _normalize_local_phone(ec_phone_raw, ec_country_code or clean_country_code)
        if ec_phone_raw
        else None
    )
    ec_name = (
        payload.emergency_contact_name.strip()
        if payload.emergency_contact_name and payload.emergency_contact_name.strip()
        else None
    )

    member = Member(
        church_id=current_user.church_id,
        branch_id=payload.branch_id,
        user_id=explicit_user.id if explicit_user else None,
        family_id=raw_family_id,
        family_role=clean_family_role,
        first_name=clean_first_name,
        other_names=clean_other_names,
        last_name=clean_last_name,
        country_code=clean_country_code,
        phone=clean_phone,
        email=clean_email,
        gender=payload.gender.strip() if payload.gender else None,
        date_of_birth=payload.date_of_birth,
        address=payload.address.strip() if payload.address else None,
        emergency_contact_name=ec_name,
        emergency_contact_country_code=ec_country_code,
        emergency_contact_phone=ec_phone,
        membership_status=clean_status,
        inactive_reason=clean_inactive_reason if clean_status != "active" else None,
        qr_token=secrets.token_urlsafe(12),
    )
    db.add(member)

    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Member conflict with existing linked user or constraints",
        )

    invite_url: str | None = None
    member_role = _get_global_member_role(db)
    linked_user: User | None = explicit_user

    if (
        not is_dependent_without_login
        and clean_status == "active"
        and member_role is not None
        and (clean_email or e164_phone or clean_phone)
    ):
        if linked_user is None:
            linked_user = _find_active_church_user(
                db,
                church_id=current_user.church_id,
                email=clean_email,
                phone=e164_phone or clean_phone,
            )

        if linked_user is None:
            linked_user = User(
                church_id=current_user.church_id,
                branch_id=member.branch_id,
                role_id=member_role.id,
                full_name=full_name,
                email=clean_email,
                phone=e164_phone or clean_phone,
                password_hash=hash_password(secrets.token_urlsafe(24)),
                status="active",
                must_change_password=True,
            )
            db.add(linked_user)
            try:
                db.flush()
            except IntegrityError:
                db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="An active user account with this email or phone already exists in this church",
                )
        elif explicit_user is None:
            existing_role = db.scalar(select(Role).where(Role.id == linked_user.role_id))
            if existing_role is None or (existing_role.name or "").strip().lower() == "member":
                linked_user.role_id = member_role.id
                linked_user.must_change_password = True

        member.user_id = linked_user.id
        try:
            invite_url = create_member_invite_link(
                db,
                church_id=current_user.church_id,
                user_id=linked_user.id,
                member_id=member.id,
            )
        except IntegrityError:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Could not generate a unique member invite token",
            )

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=member.branch_id,
            user_id=current_user.id,
            action="member.created",
            table_name="members",
            record_id=member.id,
            new_value=_serialize_member(member),
        )
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Database constraint conflict while saving member",
        )

    db.refresh(member)
    _attach_family_context(db, member, current_user.church_id)
    _attach_invite_context(db, [member], current_user.church_id)

    if invite_url:
        church_name, branch_name = _resolve_church_and_branch_names(
            db,
            church_id=current_user.church_id,
            branch_id=member.branch_id,
        )
        delivery = _dispatch_member_invite(
            member_name=full_name,
            invite_url=invite_url,
            email=member.email,
            phone=e164_phone or member.phone,
            church_name=church_name,
            branch_name=branch_name,
        )
        setattr(member, "invite_url", invite_url)
        setattr(member, "invite_delivery", delivery)

    return member


@router.patch("/members/{member_id}", response_model=MemberResponse)
def update_member(
    member_id: uuid.UUID,
    payload: MemberUpdate,
    current_user: User = Depends(require_roles(*DIRECTORY_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> Member:
    member = db.scalar(
        select(Member).where(
            Member.id == member_id,
            Member.church_id == current_user.church_id,
        )
    )
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")

    old_snapshot = _serialize_member(member)
    fields_set = payload.model_fields_set

    if "branch_id" in fields_set and payload.branch_id is not None:
        _ensure_branch_in_church(db, payload.branch_id, current_user.church_id)
        member.branch_id = payload.branch_id
    if "family_id" in fields_set:
        if payload.family_id is not None:
            _ensure_family_group_in_church(db, payload.family_id, current_user.church_id)
        member.family_id = payload.family_id
    if "family_role" in fields_set:
        member.family_role = payload.family_role.strip().lower() if payload.family_role else None
    if "user_id" in fields_set and payload.user_id is not None:
        _ensure_user_in_church(db, payload.user_id, current_user.church_id)
        member.user_id = payload.user_id
    if "first_name" in fields_set and payload.first_name is not None:
        member.first_name = payload.first_name.strip()
    if "other_names" in fields_set:
        member.other_names = payload.other_names.strip() if payload.other_names else None
    if "last_name" in fields_set and payload.last_name is not None:
        member.last_name = payload.last_name.strip()
    if "country_code" in fields_set and payload.country_code is not None:
        member.country_code = _normalize_country_code(payload.country_code)
    if "phone" in fields_set:
        active_cc = member.country_code or "+233"
        member.phone = _normalize_local_phone(payload.phone, active_cc) if payload.phone else None
    if "email" in fields_set:
        member.email = payload.email.lower().strip() if payload.email else None
    if "gender" in fields_set:
        member.gender = payload.gender.strip() if payload.gender else None
    if "date_of_birth" in fields_set:
        member.date_of_birth = payload.date_of_birth
    if "address" in fields_set:
        member.address = payload.address.strip() if payload.address else None
    if "emergency_contact_name" in fields_set:
        member.emergency_contact_name = (
            payload.emergency_contact_name.strip() if payload.emergency_contact_name else None
        )
    if "emergency_contact_country_code" in fields_set and payload.emergency_contact_country_code is not None:
        member.emergency_contact_country_code = _normalize_country_code(
            payload.emergency_contact_country_code, member.country_code or "+233"
        )
    if "emergency_contact_phone" in fields_set:
        trimmed_ec = (payload.emergency_contact_phone or "").strip()
        if trimmed_ec:
            ec_cc = member.emergency_contact_country_code or member.country_code or "+233"
            member.emergency_contact_country_code = ec_cc
            member.emergency_contact_phone = _normalize_local_phone(trimmed_ec, ec_cc) or None
        else:
            member.emergency_contact_phone = None
    if "inactive_reason" in fields_set:
        member.inactive_reason = (
            payload.inactive_reason.strip()
            if payload.inactive_reason and payload.inactive_reason.strip()
            else None
        )
    if "membership_status" in fields_set and payload.membership_status is not None:
        next_status = payload.membership_status.strip().lower()
        member.membership_status = next_status
        if next_status == "active" and "inactive_reason" not in fields_set:
            member.inactive_reason = None
        if next_status in ("inactive", "deactivated") and member.user_id is not None:
            linked_user = db.scalar(
                select(User).where(
                    User.id == member.user_id,
                    User.church_id == current_user.church_id,
                )
            )
            if linked_user is not None:
                linked_user.status = "inactive"
                _revoke_user_refresh_tokens(
                    db,
                    church_id=current_user.church_id,
                    user_id=linked_user.id,
                )

    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Member conflict with existing linked user or constraints",
        )

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=member.branch_id,
            user_id=current_user.id,
            action="member.updated",
            table_name="members",
            record_id=member.id,
            old_value=old_snapshot,
            new_value=_serialize_member(member),
        )
    )
    db.commit()
    db.refresh(member)
    _attach_invite_context(db, [member], current_user.church_id)
    return _attach_family_context(db, member, current_user.church_id)


@router.post("/members/{member_id}/deactivate", response_model=MemberResponse)
def deactivate_member(
    member_id: uuid.UUID,
    payload: MemberDeactivateRequest | None = None,
    current_user: User = Depends(require_roles(*DIRECTORY_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> Member:
    member = db.scalar(
        select(Member).where(
            Member.id == member_id,
            Member.church_id == current_user.church_id,
        )
    )
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")

    old_snapshot = _serialize_member(member)
    revoke_access = True if payload is None else payload.revoke_user_access
    reason = payload.reason.strip() if payload and payload.reason else None

    member.membership_status = "inactive"
    member.inactive_reason = reason

    if revoke_access and member.user_id is not None:
        linked_user = db.scalar(
            select(User).where(
                User.id == member.user_id,
                User.church_id == current_user.church_id,
            )
        )
        if linked_user is not None:
            linked_user.status = "inactive"
            _revoke_user_refresh_tokens(
                db,
                church_id=current_user.church_id,
                user_id=linked_user.id,
            )

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=member.branch_id,
            user_id=current_user.id,
            action="member.deactivated",
            table_name="members",
            record_id=member.id,
            old_value=old_snapshot,
            new_value={
                **_serialize_member(member),
                "reason": reason,
                "revoked_user_access": revoke_access,
            },
        )
    )
    db.commit()
    db.refresh(member)
    _attach_invite_context(db, [member], current_user.church_id)
    return _attach_family_context(db, member, current_user.church_id)


@router.post("/members/{member_id}/invite")
def regenerate_member_invite(
    member_id: uuid.UUID,
    current_user: User = Depends(require_roles(*DIRECTORY_WRITE_ROLES)),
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

    try:
        result = _issue_and_send_member_invite(db, member=member, actor_user=current_user)
        db.commit()
        return result
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An active user account with this email or phone already exists in this church",
        )
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@router.post("/members/bulk-invite")
def bulk_send_member_invites(
    payload: BulkMemberInviteRequest,
    current_user: User = Depends(require_roles(*DIRECTORY_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    unique_ids = list(dict.fromkeys(payload.member_ids))

    members = list(
        db.scalars(
            select(Member).where(
                Member.church_id == current_user.church_id,
                Member.id.in_(unique_ids),
            )
        ).all()
    )
    members_by_id = {m.id: m for m in members}

    sent_results: list[dict] = []
    failed_results: list[dict] = []

    for mid in unique_ids:
        member = members_by_id.get(mid)
        if member is None:
            failed_results.append({"member_id": str(mid), "reason": "Member not found"})
            continue

        try:
            with db.begin_nested():
                res = _issue_and_send_member_invite(
                    db,
                    member=member,
                    actor_user=current_user,
                )
            sent_results.append(res)
        except IntegrityError:
            failed_results.append(
                {
                    "member_id": str(mid),
                    "member_name": _format_full_name(
                        member.first_name,
                        getattr(member, "other_names", None),
                        member.last_name,
                    ),
                    "reason": "Account conflict with existing user email/phone",
                }
            )
        except ValueError as exc:
            failed_results.append(
                {
                    "member_id": str(mid),
                    "member_name": _format_full_name(
                        member.first_name,
                        getattr(member, "other_names", None),
                        member.last_name,
                    ),
                    "reason": str(exc),
                }
            )

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=get_effective_branch_id(db, current_user),
            user_id=current_user.id,
            action="members.bulk_invite_sent",
            table_name="member_invites",
            record_id=current_user.church_id,
            new_value={
                "requested_count": len(unique_ids),
                "sent_count": len(sent_results),
                "failed_count": len(failed_results),
            },
        )
    )
    db.commit()

    return {
        "requested_count": len(unique_ids),
        "sent_count": len(sent_results),
        "failed_count": len(failed_results),
        "results": sent_results,
        "errors": failed_results,
    }


# --- Member Departments ---

@router.get("/members/{member_id}/departments", response_model=list[MemberDepartmentResponse])
def list_member_departments(
    member_id: uuid.UUID,
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
    db: Session = Depends(get_db),
) -> list[MemberDepartmentResponse]:
    member = db.scalar(
        select(Member).where(
            Member.id == member_id,
            Member.church_id == current_user.church_id,
        )
    )
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")

    rows = db.execute(
        select(MemberDepartment, Department)
        .join(Department, Department.id == MemberDepartment.department_id)
        .where(
            MemberDepartment.member_id == member.id,
            MemberDepartment.church_id == current_user.church_id,
        )
        .order_by(MemberDepartment.is_primary.desc(), Department.name.asc())
    ).all()

    return [
        MemberDepartmentResponse(
            church_id=md.church_id,
            member_id=md.member_id,
            department_id=md.department_id,
            department_name=dept.name,
            branch_id=dept.branch_id,
            role=md.role,
            is_primary=md.is_primary,
            created_at=md.created_at,
        )
        for md, dept in rows
    ]


@router.delete(
    "/members/{member_id}/departments/{department_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def remove_member_department(
    member_id: uuid.UUID,
    department_id: uuid.UUID,
    current_user: User = Depends(require_roles(*DIRECTORY_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> None:
    member = db.scalar(
        select(Member).where(
            Member.id == member_id,
            Member.church_id == current_user.church_id,
        )
    )
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")

    link = db.scalar(
        select(MemberDepartment).where(
            MemberDepartment.member_id == member_id,
            MemberDepartment.department_id == department_id,
            MemberDepartment.church_id == current_user.church_id,
        )
    )
    if link is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Member department assignment not found",
        )

    db.delete(link)
    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=member.branch_id,
            user_id=current_user.id,
            action="member_department.removed",
            table_name="member_departments",
            record_id=member_id,
            old_value={
                "member_id": str(member_id),
                "department_id": str(department_id),
            },
        )
    )
    db.commit()