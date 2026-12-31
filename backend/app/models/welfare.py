import uuid
from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import UUID

from app.database.connection import Base


class WelfareReport(Base):
    __tablename__ = "welfare_reports"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    church_id = Column(UUID(as_uuid=True), ForeignKey("churches.id", ondelete="CASCADE"), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True)
    department_id = Column(UUID(as_uuid=True), ForeignKey("departments.id", ondelete="CASCADE"), nullable=True, index=True)
    member_id = Column(UUID(as_uuid=True), ForeignKey("members.id", ondelete="CASCADE"), nullable=False, index=True)

    recipient_type = Column(String(30), nullable=False, default="welfare_officer", index=True)
    escalated_from_hod = Column(Boolean, nullable=False, default=False, index=True)

    wellbeing_status = Column(String(30), nullable=False, default="needs_support")
    category = Column(String(50), nullable=False, default="pastoral")
    summary = Column(String(250), nullable=False)
    details = Column(Text, nullable=True)

    stage = Column(String(30), nullable=False, default="hod", index=True)
    status = Column(String(30), nullable=False, default="open", index=True)

    hod_notes = Column(Text, nullable=True)
    hod_reviewed_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    hod_reviewed_at = Column(DateTime(timezone=True), nullable=True)

    welfare_admin_notes = Column(Text, nullable=True)
    welfare_reviewed_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    welfare_reviewed_at = Column(DateTime(timezone=True), nullable=True)

    church_admin_notes = Column(Text, nullable=True)
    church_admin_reviewed_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    church_admin_reviewed_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )