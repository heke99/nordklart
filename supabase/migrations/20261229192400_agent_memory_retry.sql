-- A retry of one user action is idempotent. Separate actions may use identical text.
ALTER TABLE public.agent_memory ADD COLUMN IF NOT EXISTS request_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS agent_memory_request_key
  ON public.agent_memory(company_id, created_by_user_id, request_id) WHERE request_id IS NOT NULL;
