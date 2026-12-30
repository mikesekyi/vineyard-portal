from typing import Optional
import uuid

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models.church import Role
from app.models.user import User

ALL_PERMISSIONS: list[str] = [
    "dashboard.view",
    "reports.view",
    "exports.download",
    "members.view",
    "members.write",
    "departments.view",
    "departments.write",
    "departments.assign_roles",
    "contributions.view",
    "contributions.write",
    "contributions.void",
    "expenses.view",
    "expenses.write",
    "expenses.void",
    "assets.view",
    "assets.write",
    "receipts.view",
    "events.view",
    "events.write",
    "attendance.checkin",
    "welfare.view",
    "welfare.escalate",
    "announcements.write",
    "users.manage",
    "roles.manage",
    "branches.manage",
    "categories.manage",
    "audit.view",
]

DEFAULT_ROLE_PERMISSIONS: dict[str, list[str]] = {
    "super_admin": list(ALL_PERMISSIONS),
    "church_admin": list(ALL_PERMISSIONS),
    "branch_admin": [
        "dashboard.view",
        "reports.view",
        "exports.download",
        "members.view",
        "members.write",
        "departments.view",
        "departments.write",
        "departments.assign_roles",
        "contributions.view",
        "contributions.write",
        "contributions.void",
        "expenses.view",
        "expenses.write",
        "expenses.void",
        "assets.view",
        "assets.write",
        "receipts.view",
        "events.view",
        "events.write",
        "attendance.checkin",
        "welfare.view",
        "welfare.escalate",
        "announcements.write",
        "users.manage",
    ],
    "treasurer": [
        "dashboard.view",
        "reports.view",
        "exports.download",
        "members.view",
        "contributions.view",
        "contributions.write",
        "contributions.void",
        "expenses.view",
        "expenses.write",
        "expenses.void",
        "assets.view",
        "assets.write",
        "receipts.view",
    ],
    "auditor": [
        "dashboard.view",
        "reports.view",
        "exports.download",
        "members.view",
        "contributions.view",
        "expenses.view",
        "assets.view",
        "receipts.view",
        "audit.view",
    ],
    "member": [
        "dashboard.view",
        "receipts.view",
        "events.view",
        "attendance.checkin",
        "welfare.view",
    ],
}

CHURCH_WIDE_ROLES = {"super_admin", "church_admin"}


def resolve_role_permissions(role: Role | None) -> list[str]:
    if role is None:
        return []
    role_key = (role.name or "").strip().lower()
    if role_key == "super_admin":
        return list(ALL_PERMISSIONS)

    raw = role.permissions
    if isinstance(raw, dict):
        stored = [str(k).strip() for k, enabled in raw.items() if enabled and str(k).strip()]
    else:
        stored = [str(p).strip() for p in (raw or []) if p and str(p).strip()]

    if stored:
        return sorted(set(stored))
    return list(DEFAULT_ROLE_PERMISSIONS.get(role_key, []))


def get_user_permissions(db: Session, user: User) -> tuple[str, set[str]]:
    role = db.scalar(select(Role).where(Role.id == user.role_id))
    role_name = (role.name or "").strip().lower() if role else ""
    return role_name, set(resolve_role_permissions(role))


def is_church_wide_user(db: Session, user: User) -> bool:
    role_name, _ = get_user_permissions(db, user)
    return role_name in CHURCH_WIDE_ROLES


def get_effective_branch_id(db: Session, user: User) -> Optional[uuid.UUID]:
    if is_church_wide_user(db, user):
        return None
    return user.branch_id


def apply_rls_scope(
    query,
    model,
    db: Session,
    user: User,
    *,
    allow_null_branch: bool = False,
):
    if hasattr(model, "church_id"):
        query = query.filter(model.church_id == user.church_id)
    elif getattr(model, "__tablename__", None) == "churches" and hasattr(model, "id"):
        query = query.filter(model.id == user.church_id)

    effective_branch = get_effective_branch_id(db, user)
    if effective_branch is not None and hasattr(model, "branch_id"):
        if allow_null_branch:
            query = query.filter(
                or_(
                    model.branch_id == effective_branch,
                    model.branch_id.is_(None),
                )
            )
        else:
            query = query.filter(model.branch_id == effective_branch)

    return query