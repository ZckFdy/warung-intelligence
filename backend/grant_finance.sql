-- Run as the migration owner after 0004_expenses.
GRANT SELECT, INSERT (request_id, category, amount, note) ON public.expenses TO warung_app;
GRANT SELECT (cogs) ON public.sale_items TO warung_app;
GRANT UPDATE (sale_price, minimum_stock) ON public.products TO warung_app;
