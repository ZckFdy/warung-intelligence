"""Create products, stock balances and suppliers."""
from alembic import op
import sqlalchemy as sa

revision = "0001_catalog"
down_revision = None


def upgrade() -> None:
    op.create_table(
        "products",
        sa.Column("id", sa.BigInteger, sa.Identity(), primary_key=True),
        sa.Column("code", sa.Text, nullable=False, unique=True),
        sa.Column("name", sa.Text, nullable=False),
        sa.Column("category", sa.Text),
        sa.Column("unit", sa.Text, nullable=False),
        sa.Column("sale_price", sa.BigInteger, nullable=False),
        sa.Column("minimum_stock", sa.Integer, nullable=False, server_default="0"),
        sa.CheckConstraint(
            "code <> '' AND code = upper(btrim(code)) AND code !~ '[[:space:]]$|^[[:space:]]'",
            name="ck_products_normalized_code",
        ),
        sa.CheckConstraint("name ~ '[^[:space:]]'", name="ck_products_name"),
        sa.CheckConstraint("unit ~ '[^[:space:]]'", name="ck_products_unit"),
        sa.CheckConstraint("sale_price > 0", name="ck_products_price"),
        sa.CheckConstraint("minimum_stock >= 0", name="ck_products_minimum"),
    )
    op.create_table(
        "stock_balances",
        sa.Column("product_id", sa.BigInteger, sa.ForeignKey("products.id"), primary_key=True),
        sa.Column("quantity", sa.Integer, nullable=False, server_default="0"),
        sa.Column("average_cost", sa.Numeric(24, 6), nullable=False, server_default="0"),
        sa.CheckConstraint("quantity >= 0", name="ck_balances_quantity"),
        sa.CheckConstraint(
            "average_cost >= 0 AND average_cost <> 'NaN'::numeric", name="ck_balances_cost"
        ),
    )
    op.create_table(
        "suppliers",
        sa.Column("id", sa.BigInteger, sa.Identity(), primary_key=True),
        sa.Column("name", sa.Text, nullable=False),
        sa.Column("note", sa.Text),
        sa.CheckConstraint("name ~ '[^[:space:]]'", name="ck_suppliers_name"),
    )


def downgrade() -> None:
    op.drop_table("suppliers")
    op.drop_table("stock_balances")
    op.drop_table("products")
