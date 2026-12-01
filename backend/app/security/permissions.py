from sqlalchemy import select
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
    "receipts.view",
    "events.view",
    "events.write",
    "attendance.checkin",
    "welfare.view",
    "welfare.escalate",
    "users.manage",
    "roles.manage",
    "branches.manage",
    "categories.manage",
    "audit.view",
]

DEFAULT_ROLE_PERMISSIONS: dict[str, list[str]] = {
    "super_admin": list(ALL_PERMISSIONS),
    "church_admin": [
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
        "receipts.view",
        "events.view",
        "events.write",
        "attendance.checkin",
        "welfare.view",
        "welfare.escalate",
        "users.manage",
        "roles.manage",
        "branches.manage",
        "categories.manage",
        "audit.view",
    ],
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
        "receipts.view",
        "events.view",
        "events.write",
        "attendance.checkin",
        "welfare.view",
        "welfare.escalate",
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
        "receipts.view",
    ],
    "auditor": [
        "dashboard.view",
        "reports.view",
        "exports.download",
        "members.view",
        "contributions.view",
        "receipts.view",
        "audit.view",
    ],
    "member": [
        "dashboard.view",
        "receipts.view",
        "attendance.checkin",
        "welfare.view",
    ],
}


def resolve_role_permissions(role: Role | None) -> list[str]:
    if role is None:
        return []
    role_key = (role.name or "").strip().lower()
    if role_key == "super_admin":
        return list(ALL_PERMISSIONS)
    stored = list(role.permissions or [])
    if stored:
        return sorted({p.strip() for p in stored if p and p.strip()})
    return list(DEFAULT_ROLE_PERMISSIONS.get(role_key, []))


def get_user_permissions(db: Session, user: User) -> tuple[str, set[str]]:
    role = db.scalar(select(Role).where(Role.id == user.role_id))
    role_name = (role.name or "").strip().lower() if role else ""
    return role_name, set(resolve_role_permissions(role))