"""Record full receipt reversals and staff activity without rewriting receipts."""
from alembic import op

revision = "0014_reversals"
down_revision = "0013_opening"


def upgrade():
    op.execute("""
        ALTER TABLE requests ADD staff_role text CHECK (staff_role IN ('owner','helper'));
        CREATE TABLE staff_activity (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            staff_role text NOT NULL CHECK (staff_role IN ('owner','helper')),
            action text NOT NULL,
            reference text,
            occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
        );
        CREATE INDEX activity_time ON staff_activity(occurred_at);
        CREATE TABLE reversals (
            request_id bigint PRIMARY KEY REFERENCES requests,
            sale_id bigint NOT NULL UNIQUE REFERENCES sales,
            kind text NOT NULL CHECK (kind IN ('return','void')),
            reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 200),
            occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
        );
        CREATE INDEX reversal_time ON reversals(occurred_at);
        ALTER TABLE sale_items ADD CONSTRAINT returned_units UNIQUE(id,product_id,quantity);
        ALTER TABLE stock_movements DROP CONSTRAINT movement_source,
            ADD reversal_item_id bigint UNIQUE,
            ADD CONSTRAINT reversal_line FOREIGN KEY (reversal_item_id,product_id,delta)
                REFERENCES sale_items(id,product_id,quantity),
            ADD CONSTRAINT movement_source CHECK (
                num_nonnulls(purchase_item_id,sale_item_id,count_id,opening_id,reversal_item_id)=1 AND
                (reversal_item_id IS NOT NULL OR (opening_id IS NOT NULL AND opening_id=product_id AND delta>0)
                OR count_id IS NOT NULL OR (purchase_item_id IS NOT NULL AND delta>0)
                OR (sale_item_id IS NOT NULL AND delta<0)))
    """)


def downgrade():
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT FROM reversals) OR EXISTS (SELECT FROM staff_activity)
                OR EXISTS (SELECT FROM requests WHERE staff_role IS NOT NULL) THEN
                RAISE EXCEPTION 'Staff activity or reversal history exists';
            END IF;
        END $$;
        ALTER TABLE stock_movements DROP CONSTRAINT movement_source, DROP COLUMN reversal_item_id,
            ADD CONSTRAINT movement_source CHECK (
                num_nonnulls(purchase_item_id,sale_item_id,count_id,opening_id)=1 AND
                ((opening_id IS NOT NULL AND opening_id=product_id AND delta>0)
                OR count_id IS NOT NULL OR (purchase_item_id IS NOT NULL AND delta>0)
                OR (sale_item_id IS NOT NULL AND delta<0)));
        ALTER TABLE sale_items DROP CONSTRAINT returned_units;
        DROP TABLE reversals, staff_activity;
        ALTER TABLE requests DROP COLUMN staff_role
    """)
