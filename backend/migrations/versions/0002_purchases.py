"""Cash purchases and their inventory ledger."""
from alembic import op

revision = "0002_purchases"
down_revision = "0001_catalog"


def upgrade():
    op.execute("""
        CREATE TABLE requests (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            key text UNIQUE NOT NULL,
            operation text NOT NULL,
            payload_fingerprint text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now()
        )
    """)
    op.execute("""
        CREATE TABLE purchases (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            number text UNIQUE NOT NULL,
            supplier_id bigint NOT NULL REFERENCES suppliers,
            supplier_name text NOT NULL,
            occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            total bigint NOT NULL CHECK (total >= 0),
            request_id bigint UNIQUE NOT NULL REFERENCES requests,
            actor text NOT NULL DEFAULT 'operator'
        )
    """)
    op.execute("CREATE INDEX purchases_time ON purchases(occurred_at, id)")
    op.execute("""
        CREATE TABLE purchase_items (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            purchase_id bigint NOT NULL REFERENCES purchases,
            product_id bigint NOT NULL REFERENCES products,
            code text NOT NULL, name text NOT NULL, unit text NOT NULL,
            quantity integer NOT NULL CHECK (quantity > 0),
            unit_cost bigint NOT NULL CHECK (unit_cost >= 0),
            subtotal bigint GENERATED ALWAYS AS (quantity * unit_cost) STORED,
            UNIQUE (purchase_id, product_id),
            UNIQUE (id, product_id, quantity)
        )
    """)
    op.execute("""
        CREATE TABLE stock_movements (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            product_id bigint NOT NULL REFERENCES products,
            purchase_item_id bigint UNIQUE NOT NULL,
            delta integer NOT NULL CHECK (delta > 0),
            occurred_at timestamptz NOT NULL,
            FOREIGN KEY (purchase_item_id, product_id, delta)
                REFERENCES purchase_items (id, product_id, quantity)
        )
    """)
    op.execute("CREATE INDEX movements_product_time ON stock_movements(product_id, occurred_at, id)")


def downgrade():
    for table in ("stock_movements", "purchase_items", "purchases", "requests"):
        op.drop_table(table)
