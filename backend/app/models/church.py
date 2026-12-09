from typing import Optional
import uuid

from sqlalchemy import (
    Boolean,
    CHAR,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.connection import Base, TimestampMixin, UUIDPrimaryKeyMixin


class Church(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "churches"

    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[Optional[str]] = mapped_column(String(120), nullable=True, unique=True)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    phone: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    email: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    logo_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    currency: Mapped[str] = mapped_column(CHAR(3), nullable=False, default="GHS")
    timezone: Mapped[str] = mapped_column(String(50), nullable=False, default="Africa/Accra")
    receipt_sequence: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")

    # Organization billing & exemption fields
    plan_name: Mapped[str] = mapped_column(String(50), nullable=False, default="pilot")
    billing_status: Mapped[str] = mapped_column(String(30), nullable=False, default="active")
    is_exempt: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    exemption_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    billing_cycle_end: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)

    branches: Mapped[list["Branch"]] = relationship(back_populates="church")


class Branch(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "branches"
    __table_args__ = (
        UniqueConstraint("church_id", "name", name="uq_branches_church_name"),
        UniqueConstraint("id", "church_id", name="uq_branches_id_church"),
    )

    church_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("churches.id", ondelete="RESTRICT"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    phone: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    currency: Mapped[str] = mapped_column(String(10), nullable=False, default="GHS")
    timezone: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    is_main: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")

    church: Mapped["Church"] = relationship(back_populates="branches")


class Role(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "roles"
    __table_args__ = (
        UniqueConstraint("church_id", "name", name="uq_roles_church_name"),
    )

    church_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("churches.id", ondelete="CASCADE"),
        nullable=True,
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False, unique=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    permissions: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)