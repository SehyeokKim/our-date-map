ALTER TABLE public.schedule_events
  ADD COLUMN ends_at timestamptz,
  ADD COLUMN category text NOT NULL DEFAULT 'personal' CHECK (category IN ('personal', 'shared')),
  ADD CONSTRAINT schedule_events_range_check CHECK (
    ends_at IS NULL OR (ends_at > starts_at AND ends_at < TIMESTAMPTZ '10000-01-01 00:00:00Z')
  );

CREATE INDEX schedule_events_end_idx ON public.schedule_events (ends_at) WHERE ends_at IS NOT NULL;

-- Historical private rows retain their permissions; all newly created schedules are visible to mutual partners.
ALTER POLICY "Owners insert own schedules" ON public.schedule_events
  WITH CHECK (owner_id = (SELECT auth.uid()) AND shared_with_partner);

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
      SELECT e.id, e.title, e.starts_at, e.ends_at, e.category, e.owner_id = viewer.owner_id AS is_own
      FROM public.schedule_events e
      WHERE (e.owner_id = viewer.owner_id OR (e.owner_id = viewer.partner_id AND e.shared_with_partner))
        AND (e.starts_at >= viewer.local_today AT TIME ZONE viewer.zone_name
          OR e.ends_at > viewer.local_today AT TIME ZONE viewer.zone_name)
        AND e.starts_at < (viewer.local_today + interval '7 days') AT TIME ZONE viewer.zone_name
      ORDER BY e.starts_at, e.id LIMIT 35
    ) item
  ), '[]'::jsonb))
  FROM viewer;
$$;
