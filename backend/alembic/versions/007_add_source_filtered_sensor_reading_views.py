"""add source-filtered sensor reading views

Revision ID: 007
Revises: 006
Create Date: 2026-06-11

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "007"
down_revision: Union[str, None] = "006"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "sensor_readings" not in set(inspector.get_table_names()):
        return

    op.execute(
        """
        CREATE OR REPLACE VIEW hardware_sensor_readings AS
        SELECT *
        FROM sensor_readings
        WHERE lower(payload->>'source') = 'hardware'
        """
    )
    op.execute(
        """
        CREATE OR REPLACE VIEW simulation_sensor_readings AS
        SELECT *
        FROM sensor_readings
        WHERE coalesce(nullif(lower(payload->>'source'), ''), 'simulation') IN ('simulation', 'simulator')
        """
    )


def downgrade() -> None:
    op.execute("DROP VIEW IF EXISTS hardware_sensor_readings")
    op.execute("DROP VIEW IF EXISTS simulation_sensor_readings")
