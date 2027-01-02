GRANT SELECT (pack_barcode, case_barcode, brand, photo_url),
      INSERT (pack_barcode, case_barcode, brand, photo_url),
      UPDATE (pack_barcode, case_barcode) ON public.products TO warung_app;
