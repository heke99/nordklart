-- Keep the existing opt-out semantics of the notification scheduler.
ALTER TABLE public.notification_settings
  ADD COLUMN missing_underlag_enabled boolean NOT NULL DEFAULT true;
NOTIFY pgrst, 'reload schema';
