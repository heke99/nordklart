-- F69. Count and sum before PostgREST pagination. Scope mirrors writeDocuments.
CREATE FUNCTION public.archive_document_totals(p_company_id uuid, p_period_id uuid DEFAULT NULL)
RETURNS TABLE(document_count bigint, document_bytes numeric)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT count(*), coalesce(sum(d.file_size_bytes), 0)::numeric
  FROM public.document_attachments d
  WHERE d.company_id = p_company_id AND d.journal_entry_id IS NOT NULL
    AND (p_period_id IS NULL OR EXISTS (
      SELECT 1 FROM public.journal_entries e
      WHERE e.id = d.journal_entry_id AND e.company_id = p_company_id
        AND e.fiscal_period_id = p_period_id AND e.status IN ('posted','reversed')
    ));
$$;
REVOKE ALL ON FUNCTION public.archive_document_totals(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.archive_document_totals(uuid,uuid) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
