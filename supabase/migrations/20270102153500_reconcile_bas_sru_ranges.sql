-- Keep account defaults aligned with the period-independent INK2R and NE
-- mappings. Actual business use and the sign of a balance are assessed
-- separately on the report. Do not rewrite vouchers or saved declarations.
DO $ranges$
DECLARE
  changed integer;
BEGIN
  WITH overrides(entity_type, account_from, account_to, old_code, new_end) AS (
    VALUES ('aktiebolag', '2600', '2873', '7369', '2859'),
           ('aktiebolag', '4300', '4799', '7511', '4899'),
           ('enskild_firma', '3005', '3799', '7400', '3403'),
           ('enskild_firma', '3913', '3999', '7400', '3980')
  )
  UPDATE public.bas_sru_ranges r
     SET account_to = o.new_end
    FROM overrides o
   WHERE r.entity_type = o.entity_type AND r.account_from = o.account_from
     AND r.account_to = o.account_to AND r.sru_code = o.old_code;
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 4 THEN RAISE EXCEPTION 'Unexpected BAS SRU ranges'; END IF;

  INSERT INTO public.bas_sru_ranges (entity_type, account_from, account_to, sru_code) VALUES
    ('aktiebolag', '2860', '2872', '7367'),
    ('aktiebolag', '2873', '2873', '7369'),
    ('enskild_firma', '3404', '3404', '7401'),
    ('enskild_firma', '3405', '3799', '7400'),
    ('enskild_firma', '3981', '3981', '7401'),
    ('enskild_firma', '3982', '3999', '7400');
  IF EXISTS (
    SELECT 1 FROM public.bas_sru_ranges a JOIN public.bas_sru_ranges b
      ON b.entity_type = a.entity_type AND b.account_from > a.account_from
      AND b.account_from <= a.account_to
  ) THEN RAISE EXCEPTION 'Overlapping BAS SRU ranges'; END IF;

  -- Refresh the old default only. Keep other explicit SRU choices intact.
  UPDATE public.chart_of_accounts a
     SET sru_code = public.bas_sru_code(a.account_number, c.entity_type)
    FROM public.companies c
   WHERE a.company_id = c.id AND (
     (c.entity_type = 'aktiebolag' AND (
       (a.account_number BETWEEN '2860' AND '2872' AND a.sru_code = '7369')
       OR (a.account_number BETWEEN '4800' AND '4899' AND a.sru_code IS NULL)))
     OR (c.entity_type = 'enskild_firma' AND a.account_number IN ('3404', '3981') AND a.sru_code = '7400')
   );
END;
$ranges$;
