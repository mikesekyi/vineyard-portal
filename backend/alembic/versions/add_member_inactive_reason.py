"""add inactive_reason to members

Revision ID: <generate_rev_id>
Revises: ca312b4277d0
Create Date: 2026-12-30 16:33:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "<generate_rev_id>"
down_revision: Union[str, Sequence[str], None] = "ca312b4277d0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "members",
        sa.Column("inactive_reason", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("members", "inactive_reason")