import os
import re
import secrets
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.audit import AuditLog
from app.models.church import Branch, Church, Role
from app.models.user import User
from app.schemas.directory import (
    BranchCreate,
    BranchResponse,
    BranchUpdate,
    UserAdminResponse,
    UserCreate,
    UserUpdate,
)
from app.security.dependencies import (
    get_current_user,
    require_roles,
    require_writable_church_subscription,
)
from app.security.password import hash_password
from app.security.permissions import (
    ALL_PERMISSIONS,
    get_effective_branch_id,
    resolve_role_permissions,
)

router = APIRouter(
    prefix="/api",
    tags=["Branches, Roles & Users"],
    dependencies=[Depends(require_writable_church_subscription)],
)

ADMIN_ROLES = ("super_admin", "church_admin", "branch_admin")
CHURCH_ADMIN_ROLES = ("super_admin", "church_admin")
ROLE_CREATOR_ROLES = ("super_admin", "church_admin", "branch_admin")

SYSTEM_ROLE_NAMES = {"super_admin", "church_admin", "branch_admin", "treasurer", "auditor", "member"}
FORBIDDEN_BRANCH_ADMIN_ROLES = {"super_admin", "church_admin", "branch_admin"}
CHURCH_WIDE_ONLY_PERMS = {"roles.manage", "branches.manage", "categories.manage"}

_BRANCH_TAG_RE = re.compile(r"^\[branch:([0-9a-fA-F-]{36})\]\s*")


class ChurchUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=200)
    currency: Optional[str] = Field(default=None, min_length=2, max_length=10)
    timezone: Optional[str] = Field(default=None, min_length=2, max_length=100)
    address: Optional[str] = None
    phone: Optional[str] = None
    plan_name: Optional[str] = Field(default=None, min_length=2, max_length=50)


class BillingExemptionUpdate(BaseModel):
    is_exempt: bool
    exemption_reason: Optional[str] = None
    billing_status: Optional[str] = Field(
        default=None, pattern="^(active|trialing|past_due|suspended|exempt)$"
    )
    billing_cycle_start: Optional[str] = Field(default=None, max_length=30)
    billing_cycle_end: Optional[str] = Field(default=None, max_length=30)


class RoleCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    description: Optional[str] = None
    branch_id: Optional[uuid.UUID] = None
    permissions: list[str] = Field(default_factory=list)


class RoleUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    description: Optional[str] = None
    branch_id: Optional[uuid.UUID] = None
    permissions: Optional[list[str]] = None


def _normalize_role_name(raw_name: str) -> str:
    cleaned = "_".join(raw_name.strip().lower().replace("-", " ").split())
    return cleaned


def _sanitize_permissions(perms: list[str] | None) -> list[str]:
    if not perms:
        return []
    valid_set = set(ALL_PERMISSIONS)
    cleaned = sorted({p.strip() for p in perms if p and p.strip() in valid_set})
    return cleaned


def _parse_role_branch_and_desc(role: Role) -> tuple[str | None, str | None]:
    raw_desc = role.description or ""
    direct_branch = getattr(role, "branch_id", None)
    match = _BRANCH_TAG_RE.match(raw_desc)
    if direct_branch is not None:
        cleaned_desc = _BRANCH_TAG_RE.sub("", raw_desc).strip() or None
        return str(direct_branch), cleaned_desc
    if match:
        cleaned_desc = raw_desc[match.end() :].strip() or None
        return match.group(1).lower(), cleaned_desc
    return None, (raw_desc.strip() or None)


def _encode_role_description(description: Optional[str], branch_id: str | None) -> Optional[str]:
    clean_desc = (description or "").strip()
    if branch_id:
        prefix = f"[branch:{str(branch_id).lower()}]"
        return f"{prefix} {clean_desc}".strip() if clean_desc else prefix
    return clean_desc or None


def _get_caller_role_name(db: Session, current_user: User) -> str:
    role = db.scalar(select(Role).where(Role.id == current_user.role_id))
    return (role.name or "").strip().lower() if role else ""


def _serialize_church(church: Church) -> dict:
    effective_billing_status = "exempt" if church.is_exempt else church.billing_status
    return {
        "id": str(church.id),
        "name": church.name,
        "currency": church.currency,
        "timezone": church.timezone,
        "address": church.address,
        "phone": church.phone,
        "plan_name": church.plan_name,
        "billing_status": effective_billing_status,
        "is_exempt": church.is_exempt,
        "exemption_reason": church.exemption_reason,
        "billing_cycle_start": getattr(church, "billing_cycle_start", None),
        "billing_cycle_end": church.billing_cycle_end,
    }


def _serialize_role(role: Role) -> dict:
    perms = resolve_role_permissions(role)
    role_key = (role.name or "").strip().lower()
    branch_id_str, clean_desc = _parse_role_branch_and_desc(role)
    return {
        "id": str(role.id),
        "church_id": str(role.church_id) if role.church_id else None,
        "branch_id": branch_id_str,
        "name": role.name,
        "description": clean_desc,
        "permissions": perms,
        "is_system": role_key in SYSTEM_ROLE_NAMES and role.church_id is None,
    }


def _serialize_branch(branch: Branch) -> dict:
    return {
        "id": str(branch.id),
        "church_id": str(branch.church_id),
        "name": branch.name,
        "address": branch.address,
        "phone": branch.phone,
        "currency": branch.currency,
        "timezone": getattr(branch, "timezone", None),
        "is_main": branch.is_main,
        "status": branch.status,
    }


def _serialize_user(user: User) -> dict:
    return {
        "id": str(user.id),
        "church_id": str(user.church_id),
        "branch_id": str(user.branch_id) if user.branch_id else None,
        "role_id": str(user.role_id),
        "full_name": user.full_name,
        "email": user.email,
        "phone": user.phone,
        "must_change_password": user.must_change_password,
        "status": user.status,
    }


def _validate_branch_admin_role_assignment(
    caller_role_name: str,
    current_user: User,
    target_role: Role,
    target_branch_id: uuid.UUID | None,
) -> uuid.UUID | None:
    if caller_role_name != "branch_admin":
        return target_branch_id

    if current_user.branch_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Branch admin must be assigned to a branch",
        )

    if target_branch_id is not None and target_branch_id != current_user.branch_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Branch admin can only manage users within their own branch",
        )

    target_role_key = (target_role.name or "").strip().lower()
    if target_role_key in FORBIDDEN_BRANCH_ADMIN_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Branch admin cannot assign admin roles",
        )

    role_branch_str, _ = _parse_role_branch_and_desc(target_role)
    if role_branch_str is not None and role_branch_str != str(current_user.branch_id).lower():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Branch admin cannot assign a custom role from another branch",
        )

    resolved_perms = set(resolve_role_permissions(target_role))
    if resolved_perms.intersection(CHURCH_WIDE_ONLY_PERMS):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Branch admin cannot assign church-wide management roles",
        )

    return current_user.branch_id


# --- Church Organization & Billing ---

@router.get("/church")
def get_church(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    church = db.scalar(select(Church).where(Church.id == current_user.church_id))
    if church is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Church not found")
    return _serialize_church(church)


@router.patch("/church")
def update_church(
    payload: ChurchUpdate,
    current_user: User = Depends(require_roles(*CHURCH_ADMIN_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    church = db.scalar(select(Church).where(Church.id == current_user.church_id))
    if church is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Church not found")

    old_snapshot = _serialize_church(church)

    if payload.name is not None:
        cleaned_name = payload.name.strip()
        if not cleaned_name:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Church name cannot be empty",
            )
        church.name = cleaned_name
    if payload.currency is not None:
        church.currency = payload.currency.strip().upper()
    if payload.timezone is not None:
        church.timezone = payload.timezone.strip()
    if payload.address is not None:
        church.address = payload.address.strip() or None
    if payload.phone is not None:
        church.phone = payload.phone.strip() or None
    if payload.plan_name is not None:
        church.plan_name = payload.plan_name.strip().lower()

    db.add(
        AuditLog(
            church_id=church.id,
            branch_id=current_user.branch_id,
            user_id=current_user.id,
            action="church.updated",
            table_name="churches",
            record_id=church.id,
            old_value=old_snapshot,
            new_value=_serialize_church(church),
        )
    )
    db.commit()
    db.refresh(church)
    return _serialize_church(church)


@router.get("/billing/subscription")
def get_subscription(
    current_user: User = Depends(require_roles(*CHURCH_ADMIN_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    church = db.scalar(select(Church).where(Church.id == current_user.church_id))
    if church is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Church not found")
    return _serialize_church(church)


@router.patch("/billing/subscription")
def update_subscription(
    payload: ChurchUpdate,
    current_user: User = Depends(require_roles(*CHURCH_ADMIN_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    return update_church(payload=payload, current_user=current_user, db=db)


@router.patch("/billing/exemptions/{church_id}")
def set_church_billing_exemption(
    church_id: uuid.UUID,
    payload: BillingExemptionUpdate,
    x_platform_admin_key: str = Header(default="", alias="X-Platform-Admin-Key"),
    db: Session = Depends(get_db),
) -> dict:
    expected_key = os.getenv("PLATFORM_ADMIN_KEY", "").strip()
    if not expected_key or not secrets.compare_digest(x_platform_admin_key, expected_key):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Platform operator credentials required to modify billing exemptions",
        )

    church = db.scalar(select(Church).where(Church.id == church_id))
    if church is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Church not found")

    old_snapshot = _serialize_church(church)
    church.is_exempt = payload.is_exempt
    church.exemption_reason = (
        payload.exemption_reason.strip()
        if payload.is_exempt and payload.exemption_reason
        else (None if not payload.is_exempt else church.exemption_reason)
    )
    if payload.billing_cycle_start is not None and hasattr(church, "billing_cycle_start"):
        setattr(church, "billing_cycle_start", payload.billing_cycle_start.strip() or None)
    if payload.billing_cycle_end is not None:
        church.billing_cycle_end = payload.billing_cycle_end.strip() or None
    if payload.billing_status is not None:
        church.billing_status = payload.billing_status.strip().lower()
    elif payload.is_exempt:
        church.billing_status = "exempt"
    elif church.billing_status == "exempt":
        church.billing_status = "active"

    db.add(
        AuditLog(
            church_id=church.id,
            branch_id=None,
            user_id=None,
            action="church.billing_exemption_updated",
            table_name="churches",
            record_id=church.id,
            old_value=old_snapshot,
            new_value=_serialize_church(church),
        )
    )
    db.commit()
    db.refresh(church)
    return _serialize_church(church)


# --- Roles & Permissions ---

@router.get("/roles")
def list_roles(
    branch_id: uuid.UUID | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    caller_role_name = _get_caller_role_name(db, current_user)
    roles = list(
        db.scalars(
            select(Role)
            .where(or_(Role.church_id.is_(None), Role.church_id == current_user.church_id))
            .order_by(Role.name.asc())
        ).all()
    )

    serialized = [_serialize_role(r) for r in roles]

    if caller_role_name == "branch_admin":
        if current_user.branch_id is None:
            return [item for item in serialized if item["is_system"]]
        my_branch_str = str(current_user.branch_id).lower()
        return [
            item
            for item in serialized
            if item["is_system"] or item["branch_id"] == my_branch_str
        ]

    if branch_id is not None:
        target_branch_str = str(branch_id).lower()
        return [
            item
            for item in serialized
            if item["branch_id"] is None or item["branch_id"] == target_branch_str
        ]

    return serialized


@router.post("/roles", status_code=status.HTTP_201_CREATED)
def create_role(
    payload: RoleCreateRequest,
    current_user: User = Depends(require_roles(*ROLE_CREATOR_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    caller_role_name = _get_caller_role_name(db, current_user)
    normalized_name = _normalize_role_name(payload.name)
    if not normalized_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Role name cannot be empty",
        )

    if normalized_name in SYSTEM_ROLE_NAMES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot create a role using a reserved system role name",
        )

    sanitized_perms = _sanitize_permissions(payload.permissions)
    target_branch_id: uuid.UUID | None = payload.branch_id

    if caller_role_name == "branch_admin":
        if current_user.branch_id is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Branch admin must be assigned to a branch to create branch roles",
            )
        if payload.branch_id is not None and payload.branch_id != current_user.branch_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Branch admin can only create roles scoped to their own branch",
            )
        if set(sanitized_perms).intersection(CHURCH_WIDE_ONLY_PERMS):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Branch admin cannot grant church-wide management permissions to branch roles",
            )
        target_branch_id = current_user.branch_id

    if target_branch_id is not None:
        branch = db.scalar(
            select(Branch).where(
                Branch.id == target_branch_id,
                Branch.church_id == current_user.church_id,
            )
        )
        if branch is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Branch does not belong to this church",
            )

    existing = db.scalar(
        select(Role).where(
            Role.name == normalized_name,
            or_(Role.church_id.is_(None), Role.church_id == current_user.church_id),
        )
    )
    if existing is not None:
        existing_branch_str, _ = _parse_role_branch_and_desc(existing)
        if existing_branch_str is None or target_branch_id is None or existing_branch_str == str(target_branch_id).lower():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A role with this name already exists",
            )

    branch_str = str(target_branch_id).lower() if target_branch_id is not None else None
    role = Role(
        church_id=current_user.church_id,
        name=normalized_name,
        description=_encode_role_description(payload.description, branch_str),
        permissions=sanitized_perms,
    )
    if hasattr(role, "branch_id"):
        setattr(role, "branch_id", target_branch_id)

    db.add(role)

    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A role with this name already exists",
        )

    serialized_role = _serialize_role(role)
    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=target_branch_id or current_user.branch_id,
            user_id=current_user.id,
            action="role.created",
            table_name="roles",
            record_id=role.id,
            new_value=serialized_role,
        )
    )
    db.commit()
    db.refresh(role)
    return _serialize_role(role)


@router.patch("/roles/{role_id}")
def update_role(
    role_id: uuid.UUID,
    payload: RoleUpdateRequest,
    current_user: User = Depends(require_roles(*ROLE_CREATOR_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    role = db.scalar(
        select(Role).where(
            Role.id == role_id,
            or_(Role.church_id.is_(None), Role.church_id == current_user.church_id),
        )
    )
    if role is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Role not found")

    caller_role_name = _get_caller_role_name(db, current_user)
    target_role_name = (role.name or "").strip().lower()
    is_system_role = role.church_id is None and target_role_name in SYSTEM_ROLE_NAMES
    role_branch_str, current_clean_desc = _parse_role_branch_and_desc(role)

    if caller_role_name == "branch_admin":
        if is_system_role or role.church_id != current_user.church_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Branch admin can only edit custom roles scoped to their own branch",
            )
        if current_user.branch_id is None or role_branch_str != str(current_user.branch_id).lower():
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Branch admin cannot modify roles outside their own branch",
            )
        if payload.branch_id is not None and payload.branch_id != current_user.branch_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Branch admin cannot move a role to another branch",
            )
    else:
        if target_role_name == "super_admin" and caller_role_name != "super_admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only a super_admin can modify the super_admin role",
            )

    if payload.name is not None and not is_system_role:
        normalized_name = _normalize_role_name(payload.name)
        if not normalized_name:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Role name cannot be empty",
            )
        role.name = normalized_name

    old_snapshot = _serialize_role(role)

    next_branch_str = role_branch_str
    if payload.branch_id is not None and caller_role_name != "branch_admin":
        branch = db.scalar(
            select(Branch).where(
                Branch.id == payload.branch_id,
                Branch.church_id == current_user.church_id,
            )
        )
        if branch is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Branch does not belong to this church",
            )
        next_branch_str = str(payload.branch_id).lower()
        if hasattr(role, "branch_id"):
            setattr(role, "branch_id", payload.branch_id)

    next_clean_desc = (
        payload.description.strip() if payload.description is not None else current_clean_desc
    )
    if not is_system_role:
        role.description = _encode_role_description(next_clean_desc, next_branch_str)
    elif payload.description is not None:
        role.description = next_clean_desc or None

    if payload.permissions is not None:
        sanitized = _sanitize_permissions(payload.permissions)
        if caller_role_name == "branch_admin" and set(sanitized).intersection(CHURCH_WIDE_ONLY_PERMS):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Branch admin cannot grant church-wide management permissions to branch roles",
            )
        if target_role_name == "super_admin":
            role.permissions = list(ALL_PERMISSIONS)
        else:
            role.permissions = sanitized

    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A role with this name already exists",
        )

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=uuid.UUID(next_branch_str) if next_branch_str else current_user.branch_id,
            user_id=current_user.id,
            action="role.updated",
            table_name="roles",
            record_id=role.id,
            old_value=old_snapshot,
            new_value=_serialize_role(role),
        )
    )
    db.commit()
    db.refresh(role)
    return _serialize_role(role)


# --- Branches ---

@router.get("/branches", response_model=list[BranchResponse])
def list_branches(
    status_filter: str | None = Query(default=None, alias="status", pattern="^(active|inactive)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[Branch]:
    stmt = select(Branch).where(Branch.church_id == current_user.church_id)
    effective_branch = get_effective_branch_id(db, current_user)
    if effective_branch is not None:
        stmt = stmt.where(Branch.id == effective_branch)
    if status_filter:
        stmt = stmt.where(Branch.status == status_filter)
    stmt = stmt.order_by(Branch.is_main.desc(), Branch.name.asc())
    return list(db.scalars(stmt).all())


@router.post("/branches", response_model=BranchResponse, status_code=status.HTTP_201_CREATED)
def create_branch(
    payload: BranchCreate,
    current_user: User = Depends(require_roles(*CHURCH_ADMIN_ROLES)),
    db: Session = Depends(get_db),
) -> Branch:
    church = db.scalar(select(Church).where(Church.id == current_user.church_id))
    default_currency = (church.currency if church and church.currency else "GHS").strip().upper()

    if payload.is_main:
        existing_mains = db.scalars(
            select(Branch).where(
                Branch.church_id == current_user.church_id,
                Branch.is_main.is_(True),
            )
        ).all()
        for b in existing_mains:
            b.is_main = False

    branch = Branch(
        church_id=current_user.church_id,
        name=payload.name.strip(),
        address=payload.address.strip() if payload.address else None,
        phone=payload.phone.strip() if payload.phone else None,
        currency=(payload.currency.strip().upper() if payload.currency else default_currency),
        timezone=(payload.timezone.strip() if getattr(payload, "timezone", None) else None),
        is_main=payload.is_main,
        status="active",
    )
    db.add(branch)

    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A branch with this name already exists in this church",
        )

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=branch.id,
            user_id=current_user.id,
            action="branch.created",
            table_name="branches",
            record_id=branch.id,
            new_value=_serialize_branch(branch),
        )
    )
    db.commit()
    db.refresh(branch)
    return branch


@router.patch("/branches/{branch_id}", response_model=BranchResponse)
def update_branch(
    branch_id: uuid.UUID,
    payload: BranchUpdate,
    current_user: User = Depends(require_roles(*CHURCH_ADMIN_ROLES)),
    db: Session = Depends(get_db),
) -> Branch:
    branch = db.scalar(
        select(Branch).where(
            Branch.id == branch_id,
            Branch.church_id == current_user.church_id,
        )
    )
    if branch is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Branch not found")

    old_snapshot = _serialize_branch(branch)

    if payload.is_main is True:
        other_mains = db.scalars(
            select(Branch).where(
                Branch.church_id == current_user.church_id,
                Branch.id != branch.id,
                Branch.is_main.is_(True),
            )
        ).all()
        for b in other_mains:
            b.is_main = False

    if payload.name is not None:
        branch.name = payload.name.strip()
    if payload.address is not None:
        branch.address = payload.address.strip() or None
    if payload.phone is not None:
        branch.phone = payload.phone.strip() or None
    if payload.currency is not None:
        cleaned_curr = payload.currency.strip().upper()
        if cleaned_curr:
            branch.currency = cleaned_curr
    if getattr(payload, "timezone", None) is not None:
        branch.timezone = payload.timezone.strip() or None
    if payload.is_main is not None:
        branch.is_main = payload.is_main
    if payload.status is not None:
        branch.status = payload.status

    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A branch with this name already exists in this church",
        )

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=branch.id,
            user_id=current_user.id,
            action="branch.updated",
            table_name="branches",
            record_id=branch.id,
            old_value=old_snapshot,
            new_value=_serialize_branch(branch),
        )
    )
    db.commit()
    db.refresh(branch)
    return branch


# --- Users ---

@router.get("/users", response_model=list[UserAdminResponse])
def list_users(
    branch_id: uuid.UUID | None = Query(default=None),
    current_user: User = Depends(require_roles(*ADMIN_ROLES)),
    db: Session = Depends(get_db),
) -> list[User]:
    stmt = select(User).where(User.church_id == current_user.church_id)
    effective_branch = get_effective_branch_id(db, current_user)
    if effective_branch is not None:
        stmt = stmt.where(User.branch_id == effective_branch)
    elif branch_id is not None:
        stmt = stmt.where(User.branch_id == branch_id)
    stmt = stmt.order_by(User.full_name.asc())
    return list(db.scalars(stmt).all())


@router.post("/users", response_model=UserAdminResponse, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    current_user: User = Depends(require_roles(*ADMIN_ROLES)),
    db: Session = Depends(get_db),
) -> User:
    if not payload.email and not payload.phone:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Either email or phone must be provided",
        )

    role = db.scalar(
        select(Role).where(
            Role.id == payload.role_id,
            or_(Role.church_id.is_(None), Role.church_id == current_user.church_id),
        )
    )
    if role is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Role not found")

    caller_role_name = _get_caller_role_name(db, current_user)
    assigned_branch_id = _validate_branch_admin_role_assignment(
        caller_role_name,
        current_user,
        role,
        payload.branch_id,
    )

    if assigned_branch_id is not None:
        branch = db.scalar(
            select(Branch).where(
                Branch.id == assigned_branch_id,
                Branch.church_id == current_user.church_id,
            )
        )
        if branch is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Branch does not belong to this church",
            )

    user = User(
        church_id=current_user.church_id,
        branch_id=assigned_branch_id,
        role_id=payload.role_id,
        full_name=payload.full_name.strip(),
        email=payload.email.lower().strip() if payload.email else None,
        phone=payload.phone.strip() if payload.phone else None,
        password_hash=hash_password(payload.password),
        must_change_password=payload.must_change_password,
        status="active",
    )
    db.add(user)

    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A user with this email or phone already exists",
        )

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=user.branch_id,
            user_id=current_user.id,
            action="user.created",
            table_name="users",
            record_id=user.id,
            new_value=_serialize_user(user),
        )
    )
    db.commit()
    db.refresh(user)
    return user


@router.patch("/users/{user_id}", response_model=UserAdminResponse)
def update_user(
    user_id: uuid.UUID,
    payload: UserUpdate,
    current_user: User = Depends(require_roles(*ADMIN_ROLES)),
    db: Session = Depends(get_db),
) -> User:
    user = db.scalar(
        select(User).where(
            User.id == user_id,
            User.church_id == current_user.church_id,
        )
    )
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    caller_role_name = _get_caller_role_name(db, current_user)
    if caller_role_name == "branch_admin" and user.branch_id != current_user.branch_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Branch admin can only update users in their own branch",
        )

    old_snapshot = _serialize_user(user)

    target_role = db.scalar(
        select(Role).where(
            Role.id == (payload.role_id if payload.role_id is not None else user.role_id),
            or_(Role.church_id.is_(None), Role.church_id == current_user.church_id),
        )
    )
    if payload.role_id is not None and target_role is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Role not found")

    next_branch_id = payload.branch_id if payload.branch_id is not None else user.branch_id
    if target_role is not None:
        next_branch_id = _validate_branch_admin_role_assignment(
            caller_role_name,
            current_user,
            target_role,
            next_branch_id,
        )

    if payload.role_id is not None:
        user.role_id = payload.role_id

    if payload.branch_id is not None or caller_role_name == "branch_admin":
        if next_branch_id is not None:
            branch = db.scalar(
                select(Branch).where(
                    Branch.id == next_branch_id,
                    Branch.church_id == current_user.church_id,
                )
            )
            if branch is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Branch does not belong to this church",
                )
        user.branch_id = next_branch_id

    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.email is not None:
        user.email = payload.email.lower().strip()
    if payload.phone is not None:
        user.phone = payload.phone.strip()
    if payload.status is not None:
        user.status = payload.status

    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A user with this email or phone already exists",
        )

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=user.branch_id,
            user_id=current_user.id,
            action="user.updated",
            table_name="users",
            record_id=user.id,
            old_value=old_snapshot,
            new_value=_serialize_user(user),
        )
    )
    db.commit()
    db.refresh(user)
    return user