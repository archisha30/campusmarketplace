"""add college_requests (colleges people ask for on the Sign up page)

Revision ID: c1f5a8d3e746
Revises: b9d4e1f6a258
Create Date: 2026-12-10 14:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'c1f5a8d3e746'
down_revision: Union[str, Sequence[str], None] = 'b9d4e1f6a258'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        'college_requests',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('domain', sa.String(length=253), nullable=False),
        sa.Column('college', sa.String(length=120), nullable=False),
        sa.Column('times_asked', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('last_asked_at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('domain'),
    )
    # Locked away from Supabase's Data API like every other table (see c7f2a9d4e318).
    op.execute('ALTER TABLE public."college_requests" ENABLE ROW LEVEL SECURITY')


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('college_requests')
