from datetime import date
import secrets
from typing import Optional
import uuid

from sqlalchemy import (
    Boolean,
    Date,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.connection import Base, CreatedAtMixin, TimestampMixin, UUIDPrimaryKeyMixin


class FamilyGroup(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "family_groups"
    __table_args__ = (
        UniqueConstraint("id", "church_id", name="uq_family_groups_id_church"),
        ForeignKeyConstraint(
            ["branch_id", "church_id"],
            ["branches.id", "branches.church_id"],
            name="fk_family_groups_branch_church",
        ),
    )

    church_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("churches.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False, index=True)
    family_name: Mapped[str] = mapped_column(String(150), nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    members: Mapped[list["Member"]] = relationship(back_populates="family_group")


class Department(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    __tablename__ = "departments"
    __table_args__ = (
        UniqueConstraint("branch_id", "name", name="uq_departments_branch_name"),
        UniqueConstraint("id", "church_id", name="uq_departments_id_church"),
        ForeignKeyConstraint(
            ["branch_id", "church_id"],
            ["branches.id", "branches.church_id"],
            name="fk_departments_branch_church",
        ),
    )

    church_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("churches.id", ondelete="RESTRICT"),
        nullable=False,
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class Member(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "members"
    __table_args__ = (
        UniqueConstraint("id", "church_id", name="uq_members_id_church"),
        UniqueConstraint("user_id", name="uq_members_user_id"),
        UniqueConstraint("qr_token", name="uq_members_qr_token"),
        ForeignKeyConstraint(
            ["branch_id", "church_id"],
            ["branches.id", "branches.church_id"],
            name="fk_members_branch_church",
        ),
        ForeignKeyConstraint(
            ["user_id", "church_id"],
            ["users.id", "users.church_id"],
            name="fk_members_user_church",
        ),
        Index(
            "ix_members_church_branch_status",
            "church_id",
            "branch_id",
            "membership_status",
        ),
    )

    church_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("churches.id", ondelete="RESTRICT"),
        nullable=False,
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    user_id: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True)
    family_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("family_groups.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    family_role: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    first_name: Mapped[str] = mapped_column(String(100), nullable=False)
    other_names: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)
    last_name: Mapped[str] = mapped_column(String(100), nullable=False)
    country_code: Mapped[str] = mapped_column(
        String(8),
        nullable=False,
        default="+233",
        server_default="+233",
    )
    phone: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    email: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    gender: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    date_of_birth: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    emergency_contact_name: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    emergency_contact_country_code: Mapped[Optional[str]] = mapped_column(
        String(8),
        nullable=True,
        default="+233",
    )
    emergency_contact_phone: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    membership_status: Mapped[str] = mapped_column(String(50), nullable=False, default="active")
    inactive_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    qr_token: Mapped[str] = mapped_column(
        String(128),
        nullable=False,
        index=True,
        default=lambda: secrets.token_urlsafe(12),
    )

    family_group: Mapped[Optional["FamilyGroup"]] = relationship(back_populates="members")


class MemberDepartment(CreatedAtMixin, Base):
    __tablename__ = "member_departments"
    __table_args__ = (
        ForeignKeyConstraint(
            ["member_id", "church_id"],
            ["members.id", "members.church_id"],
            name="fk_member_departments_member_church",
        ),
        ForeignKeyConstraint(
            ["department_id", "church_id"],
            ["departments.id", "departments.church_id"],
            name="fk_member_departments_department_church",
        ),
    )

    church_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("churches.id", ondelete="RESTRICT"),
        nullable=False,
    )
    member_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    department_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    role: Mapped[str] = mapped_column(String(50), nullable=False, default="member")
    is_primary: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)