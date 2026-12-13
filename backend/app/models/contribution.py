from datetime import date, datetime
from decimal import Decimal
from typing import Optional
import uuid

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database.connection import Base, CreatedAtMixin, UUIDPrimaryKeyMixin


class ContributionCategory(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    __tablename__ = "contribution_categories"
    __table_args__ = (
        UniqueConstraint("church_id", "name", name="uq_categories_church_name"),
        UniqueConstraint("id", "church_id", name="uq_categories_id_church"),
    )

    church_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("churches.id", ondelete="RESTRICT"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    show_on_member_dashboard: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
    )


class Contribution(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    __tablename__ = "contributions"
    __table_args__ = (
        UniqueConstraint("id", "church_id", name="uq_contributions_id_church"),
        UniqueConstraint("replaces_contribution_id", name="uq_contributions_replaces_id"),
        Index("ix_contributions_church_branch_date", "church_id", "branch_id", "transaction_date"),
        Index("ix_contributions_member_date", "member_id", "transaction_date"),
        ForeignKeyConstraint(
            ["branch_id", "church_id"],
            ["branches.id", "branches.church_id"],
            name="fk_contributions_branch_church",
        ),
        ForeignKeyConstraint(
            ["member_id", "church_id"],
            ["members.id", "members.church_id"],
            name="fk_contributions_member_church",
        ),
        ForeignKeyConstraint(
            ["department_id", "church_id"],
            ["departments.id", "departments.church_id"],
            name="fk_contributions_department_church",
        ),
        ForeignKeyConstraint(
            ["category_id", "church_id"],
            ["contribution_categories.id", "contribution_categories.church_id"],
            name="fk_contributions_category_church",
        ),
        ForeignKeyConstraint(
            ["recorded_by", "church_id"],
            ["users.id", "users.church_id"],
            name="fk_contributions_recorded_by_church",
        ),
        ForeignKeyConstraint(
            ["voided_by", "church_id"],
            ["users.id", "users.church_id"],
            name="fk_contributions_voided_by_church",
        ),
        ForeignKeyConstraint(
            ["replaces_contribution_id", "church_id"],
            ["contributions.id", "contributions.church_id"],
            name="fk_contributions_replaces_church",
        ),
    )

    church_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("churches.id", ondelete="RESTRICT"),
        nullable=False,
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    contributor_type: Mapped[str] = mapped_column(String(20), nullable=False)
    member_id: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True)
    contributor_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    department_id: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True)
    category_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    payment_method: Mapped[str] = mapped_column(String(50), nullable=False)
    transaction_date: Mapped[date] = mapped_column(Date, nullable=False)
    reference_number: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    recorded_by: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="posted")
    voided_by: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True)
    voided_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    void_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    replaces_contribution_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
    )


class Receipt(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    __tablename__ = "receipts"
    __table_args__ = (
        UniqueConstraint("contribution_id", name="uq_receipts_contribution_id"),
        UniqueConstraint("church_id", "receipt_number", name="uq_receipts_church_number"),
        ForeignKeyConstraint(
            ["contribution_id", "church_id"],
            ["contributions.id", "contributions.church_id"],
            name="fk_receipts_contribution_church",
        ),
    )

    church_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("churches.id", ondelete="RESTRICT"),
        nullable=False,
    )
    contribution_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    receipt_number: Mapped[str] = mapped_column(String(100), nullable=False)
    pdf_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    issued_date: Mapped[date] = mapped_column(Date, nullable=False)