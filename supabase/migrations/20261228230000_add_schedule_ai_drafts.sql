CREATE TABLE public.schedule_ai_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entries jsonb NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 minutes'
);

CREATE INDEX schedule_ai_drafts_owner_expiry_idx ON public.schedule_ai_drafts (owner_id, expires_at);
ALTER TABLE public.schedule_ai_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.schedule_ai_drafts FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.prepare_schedule_ai_draft(p_entries jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  me uuid := auth.uid();
  draft_id uuid;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(p_entries) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid schedule draft'; END IF;
  IF jsonb_array_length(p_entries) NOT BETWEEN 1 AND 12 OR pg_column_size(p_entries) > 16384 THEN
    RAISE EXCEPTION 'Invalid schedule draft size';
  END IF;

  DELETE FROM public.schedule_ai_drafts WHERE owner_id = me AND expires_at <= now();
  INSERT INTO public.schedule_ai_drafts (owner_id, entries)
  SELECT me, jsonb_agg(entry || jsonb_build_object('request_id', gen_random_uuid()))
  FROM jsonb_array_elements(p_entries) AS entries(entry)
  RETURNING id INTO draft_id;
  RETURN draft_id;
END;
$$;

CREATE FUNCTION public.confirm_schedule_ai_draft(p_draft_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  me uuid := auth.uid();
  draft_entries jsonb;
  saved jsonb;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT entries INTO draft_entries FROM public.schedule_ai_drafts
    WHERE id = p_draft_id AND owner_id = me AND expires_at > now();
  IF NOT FOUND THEN RETURN NULL; END IF;

  INSERT INTO public.schedule_events (owner_id, request_id, title, starts_at, time_zone, category, location, reminder_minutes_before, shared_with_partner)
  SELECT me, entry.request_id, entry.title, entry.starts_at, entry.time_zone, entry.category, entry.location, entry.reminder_minutes_before, true
  FROM jsonb_to_recordset(draft_entries) AS entry(
    request_id uuid, title text, starts_at timestamptz, time_zone text, category text, location text, reminder_minutes_before integer
  )
  ORDER BY entry.request_id
  ON CONFLICT (owner_id, request_id) DO NOTHING;

  SELECT jsonb_agg(to_jsonb(event) - 'request_id' - 'time_zone' ORDER BY event.starts_at, event.id) INTO saved
  FROM public.schedule_events event
  JOIN jsonb_to_recordset(draft_entries) AS entry(request_id uuid) ON event.request_id = entry.request_id
  WHERE event.owner_id = me;
  RETURN saved;
END;
$$;

REVOKE ALL ON FUNCTION public.prepare_schedule_ai_draft(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_schedule_ai_draft(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_schedule_ai_draft(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_schedule_ai_draft(uuid) TO authenticated;
