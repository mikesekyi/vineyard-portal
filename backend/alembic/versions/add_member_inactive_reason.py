"""add inactive_reason to members

Revision ID: 7f4b2c9e1a8d
Revises: ca312b4277d0
Create Date: 2026-12-30 16:33:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "7f4b2c9e1a8d"
down_revision: Union[str, Sequence[str], None] = "ca312b4277d0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _column_exists(table_name: str, column_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    return any(col["name"] == column_name for col in inspector.get_columns(table_name))


def upgrade() -> None:
    if not _column_exists("members", "inactive_reason"):
        op.add_column(
            "members",
            sa.Column("inactive_reason", sa.Text(), nullable=True),
        )


def downgrade() -> None:
    if _column_exists("members", "inactive_reason"):
        op.drop_column("members", "inactive_reason")