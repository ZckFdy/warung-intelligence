"""Track supplier terms and subsequent payments separately from inventory."""
from alembic import op

revision = "0010_payables"
down_revision = "0009_payments"


def upgrade():
    op.execute("""
        ALTER TABLE purchases ADD due_on date, ADD advance bigint NOT NULL DEFAULT 0,
            ADD CONSTRAINT valid_terms CHECK (
                (due_on IS NULL AND advance = 0) OR
                (due_on IS NOT NULL AND due_on >= (occurred_at AT TIME ZONE 'Asia/Jakarta')::date
                 AND advance >= 0 AND advance < total))
    """)
    op.execute("""
        CREATE TABLE supplier_payments (
            request_id bigint PRIMARY KEY REFERENCES requests,
            purchase_id bigint NOT NULL REFERENCES purchases,
            amount bigint NOT NULL CHECK (amount > 0),
            method text NOT NULL CHECK (method IN ('cash','transfer')),
            occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
        )
    """)
    op.execute("CREATE INDEX supplier_purchase ON supplier_payments(purchase_id, occurred_at)")
    op.execute("CREATE INDEX supplier_paid_at ON supplier_payments(occurred_at)")


def downgrade():
    op.execute("""
        DO $$ BEGIN
          IF EXISTS (SELECT FROM purchases WHERE due_on IS NOT NULL)
             OR EXISTS (SELECT FROM supplier_payments) THEN
            RAISE EXCEPTION 'Supplier payment data exists';
          END IF;
        END $$
    """)
    op.drop_table("supplier_payments")
    op.execute("ALTER TABLE purchases DROP due_on, DROP advance")
