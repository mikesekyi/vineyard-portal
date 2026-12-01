from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.connection import SessionLocal
from app.models.church import Branch, Church, Role
from app.models.contribution import ContributionCategory
from app.models.user import User
from app.security.password import hash_password

DEFAULT_ROLES = [
    ("super_admin", "Full system and church-wide administration"),
    ("church_admin", "Church-wide operations, users, and financial oversight"),
    ("branch_admin", "Branch-level operations and member management"),
    ("treasurer", "Records contributions, issues receipts, and manages voids"),
    ("auditor", "Read-only access to financial records and audit logs"),
    ("member", "Church member with self-service access"),
]

DEFAULT_CATEGORIES = [
    ("Tithe", "Regular member tithes"),
    ("Offering", "General service offerings"),
    ("Thanksgiving", "Special thanksgiving offerings"),
    ("Building Fund", "Church construction and facility development"),
    ("Missions", "Outreach and missionary support"),
]


def seed_initial_data(db: Session) -> None:
    role_map: dict[str, Role] = {}
    for name, description in DEFAULT_ROLES:
        role = db.scalar(select(Role).where(Role.name == name))
        if role is None:
            role = Role(name=name, description=description)
            db.add(role)
            db.flush()
        role_map[name] = role

    church = db.scalar(select(Church).where(Church.name == "VineYard Main Church"))
    if church is None:
        church = Church(
            name="VineYard Main Church",
            currency="GHS",
            timezone="Africa/Accra",
            receipt_sequence=0,
            status="active",
        )
        db.add(church)
        db.flush()

    branch = db.scalar(
        select(Branch).where(Branch.church_id == church.id, Branch.name == "Main Branch")
    )
    if branch is None:
        branch = Branch(
            church_id=church.id,
            name="Main Branch",
            is_main=True,
            status="active",
        )
        db.add(branch)
        db.flush()

    for cat_name, cat_desc in DEFAULT_CATEGORIES:
        existing_cat = db.scalar(
            select(ContributionCategory).where(
                ContributionCategory.church_id == church.id,
                ContributionCategory.name == cat_name,
            )
        )
        if existing_cat is None:
            db.add(
                ContributionCategory(
                    church_id=church.id,
                    name=cat_name,
                    description=cat_desc,
                    is_active=True,
                )
            )

    admin_email = "admin@vineyard.local"
    admin_user = db.scalar(select(User).where(User.email == admin_email))
    if admin_user is None:
        admin_user = User(
            church_id=church.id,
            branch_id=branch.id,
            role_id=role_map["super_admin"].id,
            full_name="VineYard Administrator",
            email=admin_email,
            password_hash=hash_password("ChangeMe123!"),
            must_change_password=True,
            status="active",
        )
        db.add(admin_user)

    db.commit()
    print("SEED_COMPLETE:", admin_email)


if __name__ == "__main__":
    with SessionLocal() as session:
        seed_initial_data(session)