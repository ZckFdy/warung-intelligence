"""Split stock by receipt, expiry date and location."""
from alembic import op

revision = "0007_locations"
down_revision = "0006_units"


def upgrade():
    op.execute("""
        CREATE TABLE stock_lots (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            product_id bigint NOT NULL REFERENCES products,
            purchase_item_id bigint UNIQUE REFERENCES purchase_items,
            received_at text NOT NULL CHECK (received_at IN ('shelf','warehouse')),
            expires_on date,
            shelf integer NOT NULL CHECK (shelf >= 0),
            warehouse integer NOT NULL CHECK (warehouse >= 0)
        )
    """)
    op.execute("""
        INSERT INTO stock_lots(product_id, received_at, shelf, warehouse)
        SELECT product_id, 'shelf', quantity, 0 FROM stock_balances WHERE quantity > 0
    """)
    op.execute("CREATE INDEX lot_product_expiry ON stock_lots(product_id, expires_on, id)")
    op.execute("""
        CREATE TABLE location_transfers (
            request_id bigint PRIMARY KEY REFERENCES requests,
            lot_id bigint NOT NULL REFERENCES stock_lots,
            shelf_delta integer NOT NULL CHECK (shelf_delta <> 0),
            warehouse_delta integer GENERATED ALWAYS AS (-shelf_delta) STORED,
            occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
        )
    """)
    op.execute("""
        CREATE TABLE sale_allocations (
            sale_item_id bigint NOT NULL REFERENCES sale_items,
            lot_id bigint NOT NULL REFERENCES stock_lots,
            quantity integer NOT NULL CHECK (quantity > 0),
            PRIMARY KEY (sale_item_id, lot_id)
        )
    """)


def downgrade():
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT FROM location_transfers) OR EXISTS (SELECT FROM sale_allocations)
               OR EXISTS (SELECT FROM stock_lots WHERE purchase_item_id IS NOT NULL) THEN
                RAISE EXCEPTION 'Location history exists';
            END IF;
        END $$
    """)
    for table in ("sale_allocations", "location_transfers", "stock_lots"):
        op.drop_table(table)
