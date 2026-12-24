GRANT SELECT (wholesale_min, wholesale_price), INSERT (wholesale_min, wholesale_price),
      UPDATE (wholesale_min, wholesale_price) ON public.products TO warung_app;
GRANT SELECT, INSERT ON public.repayments TO warung_app;
