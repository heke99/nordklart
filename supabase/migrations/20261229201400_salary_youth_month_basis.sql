BEGIN;

-- Two drafts can be calculated before either payroll is booked. Serialize
-- transitions for the payment month and check the basis observed by the engine.
CREATE FUNCTION public.salary_check_youth_month() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  month_start date := date_trunc('month',NEW.payment_date::timestamp)::date;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status
     OR NEW.payment_date NOT BETWEEN DATE '2026-04-01' AND DATE '2027-09-30'
     OR NEW.status NOT IN ('review','approved','paid','booked','corrected')
     OR NOT EXISTS (
       SELECT FROM public.salary_run_employees s WHERE s.company_id=NEW.company_id
        AND s.salary_run_id=NEW.id AND s.avgifter_category='youth'
     ) THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('salary-youth:' || NEW.company_id::text ||
    ':' || (month_start - DATE '2000-01-01')::text,0));

  IF EXISTS (
    SELECT FROM public.salary_run_employees s
    CROSS JOIN LATERAL (
      SELECT bool_or(r.status IN ('review','approved','paid')) AS pending,
        sum(coalesce(other.avgifter_basis_override,other.avgifter_basis))
          FILTER (WHERE r.status='booked' AND other.removed_from_agi IS NOT TRUE) AS booked
      FROM public.salary_runs r
      JOIN public.salary_run_employees other ON other.salary_run_id=r.id AND other.company_id=r.company_id
      WHERE r.company_id=NEW.company_id AND r.id<>NEW.id AND other.employee_id=s.employee_id
        AND r.payment_date>=month_start AND r.payment_date<month_start+interval '1 month'
    ) history
    WHERE s.company_id=NEW.company_id AND s.salary_run_id=NEW.id AND s.avgifter_category='youth'
      AND (history.pending OR (
        NEW.status<>'corrected' AND s.removed_from_agi IS NOT TRUE AND
        coalesce((s.calculation_breakdown->>'bookedMonthAvgifterBasis')::numeric,0)
          <>coalesce(history.booked,0)
      ))
  ) THEN
    RAISE EXCEPTION 'Stäm av övriga löner för personen i utbetalningsmånaden och beräkna om ungdomsavgiften.' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.salary_check_youth_month() FROM PUBLIC, anon;
CREATE TRIGGER salary_check_youth_month BEFORE UPDATE OF status ON public.salary_runs
  FOR EACH ROW EXECUTE FUNCTION public.salary_check_youth_month();

COMMIT;
