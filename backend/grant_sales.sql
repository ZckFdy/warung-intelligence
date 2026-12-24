-- Run as the migration owner after 0003_sales and grant_purchases.sql.
GRANT INSERT, SELECT ON public.sales TO warung_app;
GRANT INSERT (sale_id, product_id, code, name, unit, quantity, unit_price, unit_cost),
      SELECT (id, sale_id, product_id, code, name, unit, quantity, unit_price, subtotal)
      ON public.sale_items TO warung_app;
