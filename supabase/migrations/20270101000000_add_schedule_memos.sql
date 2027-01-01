ALTER TABLE public.schedule_events
  ADD COLUMN memo text CHECK (char_length(memo) <= 4000),
  ADD COLUMN all_day boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT schedule_events_all_day_dates_check CHECK (
    NOT all_day OR (
      starts_at = date_trunc('day', starts_at, 'UTC')
      AND (ends_at IS NULL OR ends_at = date_trunc('day', ends_at, 'UTC'))
    )
  );

CREATE OR REPLACE FUNCTION public.prepare_schedule_ai_draft(p_entries jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  me uuid := auth.uid();
  draft_id uuid;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(p_entries) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid schedule draft'; END IF;
  IF jsonb_array_length(p_entries) NOT BETWEEN 1 AND 12 OR pg_column_size(p_entries) > 163840 THEN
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

CREATE OR REPLACE FUNCTION public.confirm_schedule_ai_draft(p_draft_id uuid)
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

  INSERT INTO public.schedule_events (
    owner_id, request_id, title, starts_at, all_day, memo, time_zone, category, location, reminder_minutes_before, shared_with_partner
  )
  SELECT me, entry.request_id, entry.title, entry.starts_at, COALESCE(entry.all_day, false), entry.memo,
         entry.time_zone, entry.category, entry.location, entry.reminder_minutes_before, true
  FROM jsonb_to_recordset(draft_entries) AS entry(
    request_id uuid, title text, starts_at timestamptz, all_day boolean, memo text,
    time_zone text, category text, location text, reminder_minutes_before integer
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

CREATE OR REPLACE FUNCTION public.get_schedule_widget_events(p_token text, p_time_zone text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH viewer AS (
    SELECT token.owner_id, other.id AS partner_id,
           date_trunc('day', now() AT TIME ZONE zone.name) AS local_today, zone.name AS zone_name
    FROM public.schedule_widget_tokens token
    JOIN pg_catalog.pg_timezone_names zone ON zone.name = p_time_zone
    LEFT JOIN public.profiles me ON me.id = token.owner_id
    LEFT JOIN public.profiles other ON other.id = me.partner_id AND other.partner_id = me.id
    WHERE p_token ~ '^[0-9a-f]{64}$'
      AND token.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  )
  SELECT jsonb_build_object('updatedAt', now(), 'events', COALESCE((
    SELECT jsonb_agg(to_jsonb(item) ORDER BY item.starts_at, item.id)
    FROM (
      SELECT e.id, e.title, e.starts_at, e.ends_at, e.category, e.all_day, e.owner_id = viewer.owner_id AS is_own
      FROM public.schedule_events e
      CROSS JOIN LATERAL (
        SELECT CASE WHEN e.all_day THEN 'UTC' ELSE viewer.zone_name END AS zone_name
      ) bounds
      WHERE (e.owner_id = viewer.owner_id OR (e.owner_id = viewer.partner_id AND e.shared_with_partner))
        AND (e.starts_at >= viewer.local_today AT TIME ZONE bounds.zone_name
          OR e.ends_at > viewer.local_today AT TIME ZONE bounds.zone_name)
        AND e.starts_at < (viewer.local_today + interval '7 days') AT TIME ZONE bounds.zone_name
      ORDER BY e.starts_at, e.id LIMIT 35
    ) item
  ), '[]'::jsonb))
  FROM viewer;
$$;
