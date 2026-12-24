"""Incremental returns for paid receipts."""
from alembic import op

revision = "0015_partial"
down_revision = "0014_reversals"


def upgrade():
    op.execute("""
        CREATE TABLE partial_returns (
            request_id bigint PRIMARY KEY REFERENCES requests,
            sale_id bigint NOT NULL,
            product_id bigint NOT NULL,
            quantity integer NOT NULL CHECK (quantity>0),
            amount bigint NOT NULL CHECK (amount>0),
            cash bigint NOT NULL CHECK (cash BETWEEN 0 AND amount),
            cogs numeric(28,0) NOT NULL CHECK (cogs>=0),
            reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 200),
            occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            UNIQUE(request_id,product_id,quantity),
            FOREIGN KEY(sale_id,product_id) REFERENCES sale_items(sale_id,product_id)
        );
        CREATE INDEX partial_sale ON partial_returns(sale_id,product_id);
        CREATE INDEX partial_time ON partial_returns(occurred_at);
        CREATE TABLE returned_lots (
            request_id bigint REFERENCES partial_returns,
            lot_id bigint REFERENCES stock_lots,
            quantity integer NOT NULL CHECK (quantity>0),
            PRIMARY KEY(request_id,lot_id)
        );
        ALTER TABLE stock_movements DROP CONSTRAINT movement_source,
            ADD partial_id bigint UNIQUE,
            ADD CONSTRAINT partial_line FOREIGN KEY (partial_id,product_id,delta)
                REFERENCES partial_returns(request_id,product_id,quantity),
            ADD CONSTRAINT movement_source CHECK (
                num_nonnulls(purchase_item_id,sale_item_id,count_id,opening_id,reversal_item_id,partial_id)=1 AND
                (partial_id IS NOT NULL OR reversal_item_id IS NOT NULL
                OR (opening_id IS NOT NULL AND opening_id=product_id AND delta>0)
                OR count_id IS NOT NULL OR (purchase_item_id IS NOT NULL AND delta>0)
                OR (sale_item_id IS NOT NULL AND delta<0)))
    """)


def downgrade():
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT FROM partial_returns) THEN
                RAISE EXCEPTION 'Partial return history exists';
            END IF;
        END $$;
        ALTER TABLE stock_movements DROP CONSTRAINT movement_source, DROP COLUMN partial_id,
            ADD CONSTRAINT movement_source CHECK (
                num_nonnulls(purchase_item_id,sale_item_id,count_id,opening_id,reversal_item_id)=1 AND
                (reversal_item_id IS NOT NULL OR (opening_id IS NOT NULL AND opening_id=product_id AND delta>0)
                OR count_id IS NOT NULL OR (purchase_item_id IS NOT NULL AND delta>0)
                OR (sale_item_id IS NOT NULL AND delta<0)));
        DROP TABLE returned_lots, partial_returns
    """)
