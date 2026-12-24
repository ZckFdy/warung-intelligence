-- Run after 0002_purchases as the migration owner.
GRANT SELECT, INSERT ON public.requests, public.purchases, public.purchase_items,
    public.stock_movements TO warung_app;
GRANT UPDATE (quantity, average_cost) ON public.stock_balances TO warung_app;
