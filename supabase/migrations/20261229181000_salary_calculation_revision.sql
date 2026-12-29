BEGIN;

-- A draft calculation reads multiple tables before the atomic persist call.
-- Concurrent edits and status changes must serialize through the same run row.
ALTER TABLE public.salary_runs
  ADD COLUMN input_revision bigint NOT NULL DEFAULT 0,
  ADD COLUMN calculated_revision bigint;
ALTER TABLE public.salary_line_items ADD COLUMN generated_benefit boolean NOT NULL DEFAULT false;

-- The benefit FK uses ON DELETE SET NULL. Preserve provenance on that update
-- so deleting the final benefit cannot turn a derived line into a manual one.
CREATE FUNCTION public.mark_generated_benefit() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF OLD.source_benefit_id IS NOT NULL THEN NEW.generated_benefit := true; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mark_generated_benefit BEFORE UPDATE OF source_benefit_id ON public.salary_line_items
  FOR EACH ROW EXECUTE FUNCTION public.mark_generated_benefit();

CREATE FUNCTION public.salary_inputs_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_company uuid := coalesce(NEW.company_id, OLD.company_id);
  v_run uuid;
  v_employee uuid;
  v_start date;
  v_end date;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'salary_line_items' THEN
      SELECT salary_run_id INTO v_run FROM public.salary_run_employees
        WHERE id=coalesce(NEW.salary_run_employee_id,OLD.salary_run_employee_id) AND company_id=v_company;
      IF NOT FOUND THEN RETURN NULL; END IF;
    WHEN 'salary_run_employees' THEN
      v_run := coalesce(NEW.salary_run_id,OLD.salary_run_id);
    WHEN 'employees' THEN
      v_employee := NEW.id;
    WHEN 'salary_worked_days' THEN
      v_employee := coalesce(NEW.employee_id,OLD.employee_id);
      v_start := least(NEW.work_date,OLD.work_date);
      v_end := greatest(NEW.work_date,OLD.work_date);
    WHEN 'salary_absence_days' THEN
      v_employee := coalesce(NEW.employee_id,OLD.employee_id);
      v_start := least(NEW.absence_date,OLD.absence_date);
      v_end := greatest(NEW.absence_date,OLD.absence_date) + 365;
    WHEN 'employee_benefits' THEN
      v_employee := coalesce(NEW.employee_id,OLD.employee_id);
    WHEN 'shift_premium_rules' THEN
      NULL;
  END CASE;
  UPDATE public.salary_runs r
     SET input_revision=r.input_revision+1, calculated_revision=NULL, status='draft',
         approved_at=NULL, approved_by=NULL, calculation_params=NULL,
         total_gross=0, total_tax=0, total_net=0, total_avgifter=0,
         total_vacation_accrual=0, total_employer_cost=0
   WHERE r.company_id=v_company AND r.status IN ('draft','review','approved')
     AND (v_run IS NULL OR r.id=v_run)
     AND (v_employee IS NULL OR EXISTS (
       SELECT FROM public.salary_run_employees s WHERE s.company_id=v_company
        AND s.salary_run_id=r.id AND s.employee_id=v_employee))
     AND (v_start IS NULL OR make_date(r.period_year,r.period_month,1)
         BETWEEN date_trunc('month',v_start)::date AND v_end);
  RETURN NULL;
END;
$$;

CREATE TRIGGER salary_input_lines AFTER INSERT OR UPDATE OR DELETE ON public.salary_line_items
  FOR EACH ROW EXECUTE FUNCTION public.salary_inputs_changed();
CREATE TRIGGER salary_input_roster AFTER INSERT OR DELETE OR UPDATE OF hours_worked,employee_id,employment_degree,monthly_salary,salary_type
  ON public.salary_run_employees FOR EACH ROW EXECUTE FUNCTION public.salary_inputs_changed();
CREATE TRIGGER salary_input_contract AFTER UPDATE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.salary_inputs_changed();
CREATE TRIGGER salary_input_hours AFTER INSERT OR UPDATE OR DELETE ON public.salary_worked_days
  FOR EACH ROW EXECUTE FUNCTION public.salary_inputs_changed();
CREATE TRIGGER salary_input_absence AFTER INSERT OR UPDATE OR DELETE ON public.salary_absence_days
  FOR EACH ROW EXECUTE FUNCTION public.salary_inputs_changed();
CREATE TRIGGER salary_input_benefits AFTER INSERT OR UPDATE OR DELETE ON public.employee_benefits
  FOR EACH ROW EXECUTE FUNCTION public.salary_inputs_changed();
CREATE TRIGGER salary_input_premiums AFTER INSERT OR UPDATE OR DELETE ON public.shift_premium_rules
  FOR EACH ROW EXECUTE FUNCTION public.salary_inputs_changed();

CREATE FUNCTION public.salary_check_revision() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF (NEW.period_year,NEW.period_month,NEW.payment_date) IS DISTINCT FROM
     (OLD.period_year,OLD.period_month,OLD.payment_date) THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Endast utkast kan byta period eller betalningsdatum' USING ERRCODE='55000';
    END IF;
    NEW.input_revision := OLD.input_revision+1;
    NEW.calculated_revision := NULL;
    NEW.calculation_params := NULL;
    NEW.total_gross := 0; NEW.total_tax := 0; NEW.total_net := 0;
    NEW.total_avgifter := 0; NEW.total_vacation_accrual := 0; NEW.total_employer_cost := 0;
  END IF;
  IF OLD.status IN ('draft','review') AND NEW.status IN ('review','approved')
     AND NEW.status IS DISTINCT FROM OLD.status AND
     (NEW.calculated_revision IS DISTINCT FROM NEW.input_revision OR
      NOT EXISTS (SELECT FROM public.salary_run_employees WHERE salary_run_id=NEW.id AND company_id=NEW.company_id)
      OR EXISTS (SELECT FROM public.salary_run_employees WHERE salary_run_id=NEW.id AND company_id=NEW.company_id
        AND calculation_breakdown IS NULL)) THEN
    RAISE EXCEPTION 'Underlaget har ändrats. Beräkna om lönen före granskning.' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER salary_check_revision BEFORE UPDATE OF status,payment_date,period_year,period_month ON public.salary_runs
  FOR EACH ROW EXECUTE FUNCTION public.salary_check_revision();

CREATE OR REPLACE FUNCTION public.persist_salary_run_calculation(
  p_company_id uuid,
  p_run_id uuid,
  p_employees jsonb,
  p_totals jsonb,
  p_calculation_params jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_run public.salary_runs%ROWTYPE;
  v_emp jsonb;
  v_sre_id uuid;
  v_upd public.salary_run_employees%ROWTYPE;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.user_can_write_company(p_company_id) THEN
    RAISE EXCEPTION 'write access required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_run FROM public.salary_runs
   WHERE id = p_run_id AND company_id = p_company_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'salary run not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_run.status <> 'draft' THEN
    RAISE EXCEPTION 'salary run is not a draft (status %)', v_run.status USING ERRCODE = '55000';
  END IF;

  IF v_run.input_revision IS DISTINCT FROM (p_totals->>'input_revision')::bigint THEN
    RAISE EXCEPTION 'Löneunderlaget ändrades under beräkning' USING ERRCODE='40001';
  END IF;
  IF jsonb_array_length(p_employees) <> (SELECT count(*) FROM public.salary_run_employees
    WHERE salary_run_id=p_run_id AND company_id=p_company_id)
    OR jsonb_array_length(p_employees) <> (SELECT count(DISTINCT value->>'salary_run_employee_id') FROM jsonb_array_elements(p_employees))
  THEN
    RAISE EXCEPTION 'Beräkningen måste omfatta alla anställda' USING ERRCODE='22023';
  END IF;

  FOR v_emp IN SELECT * FROM jsonb_array_elements(coalesce(p_employees, '[]'::jsonb)) LOOP
    v_sre_id := (v_emp->>'salary_run_employee_id')::uuid;

    IF NOT EXISTS (
      SELECT 1 FROM public.salary_run_employees
       WHERE id = v_sre_id AND salary_run_id = p_run_id AND company_id = p_company_id
    ) THEN
      RAISE EXCEPTION 'employee % is not on salary run %', v_sre_id, p_run_id USING ERRCODE = '22023';
    END IF;

    -- Replace every derived line item type the calculation owns.
    DELETE FROM public.salary_line_items li
     WHERE li.salary_run_employee_id = v_sre_id
       AND li.company_id = p_company_id
       AND (
         li.item_type IN (SELECT jsonb_array_elements_text(coalesce(v_emp->'replace_item_types', '[]'::jsonb)))
         OR ((v_emp->>'replace_benefit_rows')::boolean IS TRUE AND (li.source_benefit_id IS NOT NULL OR li.generated_benefit))
       );

    INSERT INTO public.salary_line_items (
      salary_run_employee_id, company_id, item_type, description, quantity, amount,
      is_taxable, is_avgift_basis, is_vacation_basis, is_gross_deduction, is_net_deduction,
      account_number, sort_order, source_benefit_id
    )
    SELECT v_sre_id, p_company_id, r.item_type, r.description, r.quantity, r.amount,
           coalesce(r.is_taxable, true), coalesce(r.is_avgift_basis, true), coalesce(r.is_vacation_basis, true),
           coalesce(r.is_gross_deduction, false), coalesce(r.is_net_deduction, false),
           r.account_number, coalesce(r.sort_order, 0), r.source_benefit_id
      FROM jsonb_populate_recordset(NULL::public.salary_line_items, coalesce(v_emp->'insert_lines', '[]'::jsonb)) r;

    -- Keys absent from the payload keep their current value.
    SELECT * INTO v_upd FROM public.salary_run_employees WHERE id = v_sre_id;
    v_upd := jsonb_populate_record(v_upd, coalesce(v_emp->'update', '{}'::jsonb));
    UPDATE public.salary_run_employees s
       SET hours_worked = v_upd.hours_worked,
           salary_type = v_upd.salary_type,
           employment_degree = v_upd.employment_degree,
           monthly_salary = v_upd.monthly_salary,
           gross_salary = v_upd.gross_salary,
           gross_deductions = v_upd.gross_deductions,
           benefit_values = v_upd.benefit_values,
           taxable_income = v_upd.taxable_income,
           tax_withheld = v_upd.tax_withheld,
           net_deductions = v_upd.net_deductions,
           net_salary = v_upd.net_salary,
           avgifter_rate = v_upd.avgifter_rate,
           avgifter_amount = v_upd.avgifter_amount,
           avgifter_basis = v_upd.avgifter_basis,
           avgifter_category = v_upd.avgifter_category,
           vacation_accrual = v_upd.vacation_accrual,
           vacation_accrual_avgifter = v_upd.vacation_accrual_avgifter,
           tax_table_number = v_upd.tax_table_number,
           tax_column = v_upd.tax_column,
           tax_table_year = v_upd.tax_table_year,
           sick_days = v_upd.sick_days,
           vab_days = v_upd.vab_days,
           parental_days = v_upd.parental_days,
           vacation_days_taken = v_upd.vacation_days_taken,
           calculation_breakdown = v_upd.calculation_breakdown,
           ytd_gross = v_upd.ytd_gross,
           ytd_tax = v_upd.ytd_tax,
           ytd_net = v_upd.ytd_net
     WHERE s.id = v_sre_id AND s.company_id = p_company_id;
  END LOOP;

  UPDATE public.salary_runs r
     SET calculated_revision = r.input_revision,
         total_gross = coalesce((p_totals->>'total_gross')::numeric, r.total_gross),
         total_tax = coalesce((p_totals->>'total_tax')::numeric, r.total_tax),
         total_net = coalesce((p_totals->>'total_net')::numeric, r.total_net),
         total_avgifter = coalesce((p_totals->>'total_avgifter')::numeric, r.total_avgifter),
         total_vacation_accrual = coalesce((p_totals->>'total_vacation_accrual')::numeric, r.total_vacation_accrual),
         total_employer_cost = coalesce((p_totals->>'total_employer_cost')::numeric, r.total_employer_cost),
         calculation_params = coalesce(p_calculation_params, r.calculation_params)
   WHERE r.id = p_run_id AND r.company_id = p_company_id
  RETURNING * INTO v_run;

  RETURN to_jsonb(v_run);
END;
$$;

REVOKE ALL ON FUNCTION public.persist_salary_run_calculation(uuid, uuid, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.persist_salary_run_calculation(uuid, uuid, jsonb, jsonb, jsonb) TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
