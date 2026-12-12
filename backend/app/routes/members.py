import secrets
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.audit import AuditLog
from app.models.church import Branch, Role
from app.models.member import Department, FamilyGroup, Member, MemberDepartment
from app.models.user import User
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
from app.services.brevo_invites import send_member_invite_via_brevo

router = APIRouter(
    prefix="/api",
    tags=["Departments & Members"],
    dependencies=[Depends(require_writable_church_subscription)],
)

STAFF_ROLES = ("super_admin", "church_admin", "branch_admin", "treasurer", "auditor")
DIRECTORY_WRITE_ROLES = ("super_admin", "church_admin", "branch_admin")
DEPENDENT_FAMILY_ROLES = {"child", "dependent"}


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
        "family_id": str(member.family_id) if member.family_id else None,
        "family_role": member.family_role,
        "first_name": member.first_name,
        "last_name": member.last_name,
        "phone": member.phone,
        "email": member.email,
        "gender": member.gender,
        "date_of_birth": member.date_of_birth.isoformat() if member.date_of_birth else None,
        "address": member.address,
        "membership_status": member.membership_status,
        "qr_token": member.qr_token,
        "qr_payload": f"VY-MEM:{member.id}:{member.qr_token}",
    }


def _attach_family_context(db: Session, member: Member, church_id: uuid.UUID) -> Member:
    if member.family_id is None:
        setattr(member, "family_name", None)
        setattr(member, "family_members", [])
        return member

    fg = db.scalar(
        select(FamilyGroup).where(
            FamilyGroup.id == member.family_id,
            FamilyGroup.church_id == church_id,
        )
    )
    setattr(member, "family_name", fg.family_name if fg else None)

    relatives = list(
        db.scalars(
            select(Member)
            .where(
                Member.family_id == member.family_id,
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
            last_name=rel.last_name,
            full_name=f"{rel.first_name} {rel.last_name}".strip(),
            family_role=rel.family_role,
            date_of_birth=rel.date_of_birth,
            gender=rel.gender,
            phone=rel.phone,
            membership_status=rel.membership_status,
            has_login=rel.user_id is not None,
        )
        for rel in relatives
    ]
    setattr(member, "family_members", summaries)
    return member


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


def _user_has_staff_role(db: Session, current_user: User) -> bool:
    role_obj = getattr(current_user, "role", None)
    if role_obj and getattr(role_obj, "name", None):
        if role_obj.name.strip().lower() in STAFF_ROLES:
            return True
    role_row = db.scalar(select(Role).where(Role.id == current_user.role_id))
    return bool(role_row and (role_row.name or "").strip().lower() in STAFF_ROLES)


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
    if _user_has_staff_role(db, current_user):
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
                Member.last_name.ilike(pattern),
                Member.phone.ilike(pattern),
                Member.email.ilike(pattern),
            )
        )
    stmt = stmt.order_by(Member.last_name.asc(), Member.first_name.asc())
    rows = list(db.scalars(stmt).all())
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
    return _attach_family_context(db, member, current_user.church_id)


@router.post("/members", response_model=MemberResponse, status_code=status.HTTP_201_CREATED)
def create_member(
    payload: MemberCreate,
    current_user: User = Depends(require_roles(*DIRECTORY_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> Member:
    _ensure_branch_in_church(db, payload.branch_id, current_user.church_id)

    if payload.family_id is not None:
        _ensure_family_group_in_church(db, payload.family_id, current_user.church_id)

    explicit_user: User | None = None
    if payload.user_id is not None:
        explicit_user = _ensure_user_in_church(db, payload.user_id, current_user.church_id)

    clean_family_role = (
        payload.family_role.strip().lower() if payload.family_role and payload.family_role.strip() else None
    )
    is_dependent_without_login = (
        clean_family_role in DEPENDENT_FAMILY_ROLES and explicit_user is None
    )

    clean_email = payload.email.lower().strip() if payload.email and payload.email.strip() else None
    clean_phone = payload.phone.strip() if payload.phone and payload.phone.strip() else None

    member = Member(
        church_id=current_user.church_id,
        branch_id=payload.branch_id,
        user_id=explicit_user.id if explicit_user else None,
        family_id=payload.family_id,
        family_role=clean_family_role,
        first_name=payload.first_name.strip(),
        last_name=payload.last_name.strip(),
        phone=clean_phone,
        email=clean_email,
        gender=payload.gender.strip() if payload.gender else None,
        date_of_birth=payload.date_of_birth,
        address=payload.address.strip() if payload.address else None,
        membership_status=payload.membership_status.strip(),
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
    member_role = db.scalar(select(Role).where(Role.name == "member"))
    linked_user: User | None = explicit_user

    if not is_dependent_without_login and member_role is not None and (clean_email or clean_phone):
        if linked_user is None:
            conditions = []
            if clean_email:
                conditions.append(User.email == clean_email)
            if clean_phone:
                conditions.append(User.phone == clean_phone)
            linked_user = db.scalar(
                select(User).where(
                    User.church_id == current_user.church_id,
                    or_(*conditions),
                )
            )

        if linked_user is None:
            linked_user = User(
                church_id=current_user.church_id,
                branch_id=member.branch_id,
                role_id=member_role.id,
                full_name=f"{member.first_name} {member.last_name}".strip(),
                email=clean_email,
                phone=clean_phone,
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
                    detail="A user account with this email or phone already exists",
                )
        elif explicit_user is None:
            linked_user.role_id = member_role.id
            linked_user.must_change_password = True

        member.user_id = linked_user.id
        invite_url = create_member_invite_link(
            db,
            church_id=current_user.church_id,
            user_id=linked_user.id,
            member_id=member.id,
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
    db.commit()
    db.refresh(member)
    _attach_family_context(db, member, current_user.church_id)

    if invite_url:
        send_member_invite_via_brevo(
            member_name=f"{member.first_name} {member.last_name}",
            invite_url=invite_url,
            email=member.email,
            phone=member.phone,
        )
        setattr(member, "invite_url", invite_url)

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

    if payload.branch_id is not None:
        _ensure_branch_in_church(db, payload.branch_id, current_user.church_id)
        member.branch_id = payload.branch_id
    if payload.family_id is not None:
        _ensure_family_group_in_church(db, payload.family_id, current_user.church_id)
        member.family_id = payload.family_id
    if payload.family_role is not None:
        member.family_role = payload.family_role.strip().lower() or None
    if payload.user_id is not None:
        _ensure_user_in_church(db, payload.user_id, current_user.church_id)
        member.user_id = payload.user_id
    if payload.first_name is not None:
        member.first_name = payload.first_name.strip()
    if payload.last_name is not None:
        member.last_name = payload.last_name.strip()
    if payload.phone is not None:
        member.phone = payload.phone.strip() or None
    if payload.email is not None:
        member.email = payload.email.lower().strip() or None
    if payload.gender is not None:
        member.gender = payload.gender.strip() or None
    if payload.date_of_birth is not None:
        member.date_of_birth = payload.date_of_birth
    if payload.address is not None:
        member.address = payload.address.strip() or None
    if payload.membership_status is not None:
        member.membership_status = payload.membership_status.strip()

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

    linked_user: User | None = None
    if member.user_id is not None:
        linked_user = db.scalar(
            select(User).where(
                User.id == member.user_id,
                User.church_id == current_user.church_id,
            )
        )

    if linked_user is None and (member.email or member.phone):
        conditions = []
        if member.email:
            conditions.append(User.email == member.email.lower().strip())
        if member.phone:
            conditions.append(User.phone == member.phone.strip())
        linked_user = db.scalar(
            select(User).where(
                User.church_id == current_user.church_id,
                or_(*conditions),
            )
        )

    if linked_user is None:
        member_role = db.scalar(select(Role).where(Role.name == "member"))
        if member_role is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Default 'member' role not found",
            )
        linked_user = User(
            church_id=current_user.church_id,
            branch_id=member.branch_id,
            role_id=member_role.id,
            full_name=f"{member.first_name} {member.last_name}".strip(),
            email=member.email.lower().strip() if member.email else None,
            phone=member.phone.strip() if member.phone else None,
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
                detail="A user account with this email or phone already exists",
            )
        member.user_id = linked_user.id

    invite_url = create_member_invite_link(
        db,
        church_id=current_user.church_id,
        user_id=linked_user.id,
        member_id=member.id,
    )

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=member.branch_id,
            user_id=current_user.id,
            action="member.invite_regenerated",
            table_name="member_invites",
            record_id=member.id,
            new_value={"member_id": str(member.id), "user_id": str(linked_user.id)},
        )
    )
    db.commit()

    send_member_invite_via_brevo(
        member_name=f"{member.first_name} {member.last_name}",
        invite_url=invite_url,
        email=member.email,
        phone=member.phone,
    )

    return {
        "member_id": str(member.id),
        "invite_url": invite_url,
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
            branch_id=current_user.branch_id,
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