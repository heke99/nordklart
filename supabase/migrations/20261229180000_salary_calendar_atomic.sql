BEGIN;

-- A replacement must retain the original UUID, audit number and day if
-- validation fails. Serialize both kinds of input on the same employee/day.
CREATE OR REPLACE FUNCTION public.save_salary_day(
  p_company_id uuid, p_employee_id uuid, p_date date, p_hours numeric,
  p_absence_type text DEFAULT NULL, p_notes text DEFAULT NULL,
  p_run_employee_id uuid DEFAULT NULL, p_start time DEFAULT NULL, p_end time DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_row jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.user_can_write_company(p_company_id) THEN
    RAISE EXCEPTION 'write access required' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT FROM public.employees WHERE company_id=p_company_id AND id=p_employee_id)
    OR (p_run_employee_id IS NOT NULL AND NOT EXISTS (
      SELECT FROM public.salary_run_employees WHERE company_id=p_company_id
        AND id=p_run_employee_id AND employee_id=p_employee_id
    )) THEN
    RAISE EXCEPTION 'Anställd eller lönerad saknas' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_employee_id::text, p_date - DATE '2000-01-01'));
  IF p_absence_type IS NULL THEN
    UPDATE public.salary_worked_days d
      SET hours=p_hours, notes=p_notes, salary_run_employee_id=p_run_employee_id,
          start_time=p_start, end_time=p_end
      WHERE company_id=p_company_id AND employee_id=p_employee_id AND work_date=p_date
      RETURNING to_jsonb(d) INTO v_row;
    IF NOT FOUND THEN
      INSERT INTO public.salary_worked_days AS d
        (company_id,employee_id,work_date,hours,notes,salary_run_employee_id,start_time,end_time)
      VALUES (p_company_id,p_employee_id,p_date,p_hours,p_notes,p_run_employee_id,p_start,p_end)
      RETURNING to_jsonb(d) INTO v_row;
    END IF;
  ELSE
    UPDATE public.salary_absence_days d
      SET hours=p_hours, notes=p_notes, salary_run_employee_id=p_run_employee_id
      WHERE company_id=p_company_id AND employee_id=p_employee_id AND absence_date=p_date AND absence_type=p_absence_type
      RETURNING to_jsonb(d) INTO v_row;
    IF NOT FOUND THEN
      INSERT INTO public.salary_absence_days AS d
        (company_id,employee_id,absence_date,absence_type,hours,notes,salary_run_employee_id)
      VALUES (p_company_id,p_employee_id,p_date,p_absence_type,p_hours,p_notes,p_run_employee_id)
      RETURNING to_jsonb(d) INTO v_row;
    END IF;
  END IF;
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION public.save_salary_day(uuid,uuid,date,numeric,text,text,uuid,time,time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_salary_day(uuid,uuid,date,numeric,text,text,uuid,time,time) TO authenticated, service_role;

-- Only the trigger can append assignments to the immutable audit log. Include
-- deleted days in the high-water mark to avoid recycling a reported number.
CREATE OR REPLACE FUNCTION public.assign_franvaro_specifikationsnummer()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_month text := to_char(NEW.absence_date,'YYYY-MM');
  v_start date := date_trunc('month',NEW.absence_date)::date;
BEGIN
  IF NEW.absence_type NOT IN ('vab','parental') THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT FROM public.employees WHERE id=NEW.employee_id AND company_id=NEW.company_id) THEN
    RAISE EXCEPTION 'Anställd saknas' USING ERRCODE='22023';
  END IF;
  IF TG_OP='UPDATE' AND OLD.franvaro_specifikationsnummer IS NOT NULL
      AND OLD.employee_id=NEW.employee_id AND to_char(OLD.absence_date,'YYYY-MM')=v_month THEN
    NEW.franvaro_specifikationsnummer := OLD.franvaro_specifikationsnummer;
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.employee_id::text || v_month, 0));
  SELECT greatest(
    (SELECT max(franvaro_specifikationsnummer) FROM public.salary_absence_days
      WHERE employee_id=NEW.employee_id AND absence_date>=v_start AND absence_date<v_start + interval '1 month'),
    (SELECT max(new_specifikationsnummer) FROM public.salary_absence_franvaro_audit
      WHERE employee_id=NEW.employee_id AND year_month=v_month),0
  ) + 1 INTO NEW.franvaro_specifikationsnummer;
  INSERT INTO public.salary_absence_franvaro_audit
    (absence_day_id,employee_id,absence_date,year_month,old_specifikationsnummer,new_specifikationsnummer,trigger_op)
  VALUES (NEW.id,NEW.employee_id,NEW.absence_date,v_month,
    CASE WHEN TG_OP='UPDATE' THEN OLD.franvaro_specifikationsnummer END,NEW.franvaro_specifikationsnummer,lower(TG_OP));
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.assign_franvaro_specifikationsnummer() FROM PUBLIC, anon, authenticated;
DROP TRIGGER salary_absence_days_assign_franvaro_specnum_update ON public.salary_absence_days;
CREATE TRIGGER salary_absence_days_assign_franvaro_specnum_update
  BEFORE UPDATE OF absence_type,absence_date,employee_id,franvaro_specifikationsnummer ON public.salary_absence_days
  FOR EACH ROW EXECUTE FUNCTION public.assign_franvaro_specifikationsnummer();

NOTIFY pgrst, 'reload schema';
COMMIT;
