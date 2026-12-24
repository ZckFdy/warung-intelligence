"""Optional volume pricing and explicit settlement of customer credit."""
from alembic import op

revision = "0009_payments"
down_revision = "0008_barcode"


def upgrade():
    op.execute("""
        ALTER TABLE products ADD wholesale_min integer NOT NULL DEFAULT 0,
            ADD wholesale_price bigint NOT NULL DEFAULT 0,
            ADD CONSTRAINT wholesale_valid CHECK (
                (wholesale_min = 0 AND wholesale_price = 0) OR
                (wholesale_min >= 2 AND wholesale_price > 0 AND wholesale_price < sale_price))
    """)
    op.execute("""
        ALTER TABLE sales DROP CONSTRAINT sales_check, DROP COLUMN change_due,
            ADD transfer bigint NOT NULL DEFAULT 0,
            ADD customer text,
            ADD CONSTRAINT payment_valid CHECK (
                transfer >= 0 AND transfer <= total AND transfer <= paid AND
                ((paid >= total AND customer IS NULL) OR
                 (paid < total AND customer IS NOT NULL AND length(btrim(customer)) BETWEEN 1 AND 100)))
    """)
    op.execute("""
        ALTER TABLE sales ADD change_due bigint GENERATED ALWAYS AS (greatest(paid-total, 0)) STORED,
            ADD credit bigint GENERATED ALWAYS AS (greatest(total-paid, 0)) STORED
    """)
    op.execute("""
        CREATE TABLE repayments (
            request_id bigint PRIMARY KEY REFERENCES requests,
            sale_id bigint NOT NULL REFERENCES sales,
            amount bigint NOT NULL CHECK (amount > 0),
            method text NOT NULL CHECK (method IN ('cash','transfer')),
            occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
        )
    """)
    op.execute("CREATE INDEX repayments_sale ON repayments(sale_id, occurred_at)")
    op.execute("CREATE INDEX repayments_time ON repayments(occurred_at)")


def downgrade():
    op.execute("""
        DO $$ BEGIN
          IF EXISTS (SELECT FROM sales WHERE credit > 0 OR transfer > 0)
             OR EXISTS (SELECT FROM products WHERE wholesale_min > 0)
             OR EXISTS (SELECT FROM repayments) THEN
            RAISE EXCEPTION 'Payment or wholesale data exists';
          END IF;
        END $$
    """)
    op.drop_table("repayments")
    op.execute("ALTER TABLE sales DROP change_due, DROP credit, DROP transfer, DROP customer")
    op.execute("""
        ALTER TABLE sales ADD CONSTRAINT sales_check CHECK (paid >= total),
            ADD change_due bigint GENERATED ALWAYS AS (paid - total) STORED
    """)
    op.execute("ALTER TABLE products DROP wholesale_min, DROP wholesale_price")
