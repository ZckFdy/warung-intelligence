-- Run as the catalog owner in the application database.
GRANT USAGE ON SCHEMA public TO warung_app;
GRANT INSERT (code, name, category, unit, sale_price, minimum_stock),
      SELECT (id, code, name, category, unit, sale_price, minimum_stock) ON public.products TO warung_app;
GRANT INSERT (product_id), SELECT (product_id, quantity, average_cost)
      ON public.stock_balances TO warung_app;
GRANT INSERT (name, note), SELECT (id, name, note) ON public.suppliers TO warung_app;
