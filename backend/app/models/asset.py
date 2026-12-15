from datetime import date, datetime
from decimal import Decimal
from typing import Optional
import uuid

from sqlalchemy import (
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.connection import Base, CreatedAtMixin, TimestampMixin, UUIDPrimaryKeyMixin


class AssetCategory(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    __tablename__ = "asset_categories"
    __table_args__ = (
        UniqueConstraint("church_id", "name", name="uq_asset_categories_church_name"),
        UniqueConstraint("id", "church_id", name="uq_asset_categories_id_church"),
    )

    church_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("churches.id", ondelete="RESTRICT"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    assets: Mapped[list["Asset"]] = relationship(back_populates="category")


class Asset(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "assets"
    __table_args__ = (
        UniqueConstraint("church_id", "asset_tag", name="uq_assets_church_tag"),
        UniqueConstraint("id", "church_id", name="uq_assets_id_church"),
        ForeignKeyConstraint(
            ["branch_id", "church_id"],
            ["branches.id", "branches.church_id"],
            name="fk_assets_branch_church",
        ),
        ForeignKeyConstraint(
            ["category_id", "church_id"],
            ["asset_categories.id", "asset_categories.church_id"],
            name="fk_assets_category_church",
        ),
        ForeignKeyConstraint(
            ["department_id", "church_id"],
            ["departments.id", "departments.church_id"],
            name="fk_assets_department_church",
        ),
        ForeignKeyConstraint(
            ["assigned_member_id", "church_id"],
            ["members.id", "members.church_id"],
            name="fk_assets_assigned_member_church",
        ),
    )

    church_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("churches.id", ondelete="RESTRICT"),
        nullable=False,
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    category_id: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True)
    department_id: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True)
    assigned_member_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True), nullable=True
    )

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    asset_tag: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    serial_number: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)
    location_detail: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)

    condition: Mapped[str] = mapped_column(String(30), nullable=False, default="good")
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="active")
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    purchase_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    purchase_cost: Mapped[Optional[Decimal]] = mapped_column(Numeric(12, 2), nullable=True)
    currency: Mapped[Optional[str]] = mapped_column(String(3), nullable=True)
    warranty_expiry: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    category: Mapped[Optional["AssetCategory"]] = relationship(back_populates="assets")
    logs: Mapped[list["AssetLog"]] = relationship(
        back_populates="asset",
        cascade="all, delete-orphan",
        order_by="AssetLog.created_at.desc()",
    )


class AssetLog(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    __tablename__ = "asset_logs"
    __table_args__ = (
        ForeignKeyConstraint(
            ["asset_id", "church_id"],
            ["assets.id", "assets.church_id"],
            name="fk_asset_logs_asset_church",
        ),
        ForeignKeyConstraint(
            ["branch_id", "church_id"],
            ["branches.id", "branches.church_id"],
            name="fk_asset_logs_branch_church",
        ),
        ForeignKeyConstraint(
            ["to_department_id", "church_id"],
            ["departments.id", "departments.church_id"],
            name="fk_asset_logs_to_dept_church",
        ),
        ForeignKeyConstraint(
            ["to_member_id", "church_id"],
            ["members.id", "members.church_id"],
            name="fk_asset_logs_to_member_church",
        ),
        ForeignKeyConstraint(
            ["recorded_by_user_id", "church_id"],
            ["users.id", "users.church_id"],
            name="fk_asset_logs_user_church",
        ),
    )

    church_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("churches.id", ondelete="RESTRICT"),
        nullable=False,
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    asset_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)

    action: Mapped[str] = mapped_column(String(50), nullable=False)
    condition_after: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    status_after: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    to_department_id: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True)
    to_member_id: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True)
    recorded_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True), nullable=True
    )
    cost: Mapped[Optional[Decimal]] = mapped_column(Numeric(12, 2), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    logged_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    asset: Mapped["Asset"] = relationship(back_populates="logs")