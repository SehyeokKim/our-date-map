CREATE TABLE public.schedule_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 100),
  starts_at timestamptz NOT NULL CHECK (starts_at >= TIMESTAMPTZ '1000-01-01 00:00:00Z' AND starts_at < TIMESTAMPTZ '10000-01-01 00:00:00Z'),
  time_zone text NOT NULL CHECK (char_length(time_zone) BETWEEN 1 AND 80),
  location text CHECK (char_length(location) <= 160),
  reminder_minutes_before integer CHECK (reminder_minutes_before BETWEEN 0 AND 10080),
  shared_with_partner boolean NOT NULL DEFAULT true,
  UNIQUE (owner_id, request_id)
);

CREATE INDEX schedule_events_owner_start_idx ON public.schedule_events (owner_id, starts_at, id);
CREATE INDEX schedule_events_start_idx ON public.schedule_events (starts_at, id);

ALTER TABLE public.schedule_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.schedule_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.schedule_events TO authenticated;

CREATE POLICY "Owners and mutual partners read shared schedules"
  ON public.schedule_events FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()) OR (shared_with_partner AND public.is_me_or_partner(owner_id)));

CREATE POLICY "Owners insert own schedules"
  ON public.schedule_events FOR INSERT TO authenticated
  WITH CHECK (owner_id = (SELECT auth.uid()));

CREATE TABLE public.schedule_widget_tokens (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$')
);

ALTER TABLE public.schedule_widget_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.schedule_widget_tokens FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.replace_schedule_widget_token(p_enabled boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  me uuid := auth.uid();
  token text;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_enabled THEN
    token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    INSERT INTO public.schedule_widget_tokens (owner_id, token_hash)
      VALUES (me, encode(sha256(convert_to(token, 'UTF8')), 'hex'))
      ON CONFLICT (owner_id) DO UPDATE SET token_hash = EXCLUDED.token_hash;
  ELSE
    DELETE FROM public.schedule_widget_tokens WHERE owner_id = me;
  END IF;
  RETURN token;
END;
$$;

CREATE FUNCTION public.get_schedule_widget_events(p_token text, p_time_zone text)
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
      SELECT e.id, e.title, e.starts_at, e.owner_id = viewer.owner_id AS is_own
      FROM public.schedule_events e
      WHERE (e.owner_id = viewer.owner_id OR (e.owner_id = viewer.partner_id AND e.shared_with_partner))
        AND e.starts_at >= viewer.local_today AT TIME ZONE viewer.zone_name
        AND e.starts_at < (viewer.local_today + interval '7 days') AT TIME ZONE viewer.zone_name
      ORDER BY e.starts_at, e.id LIMIT 35
    ) item
  ), '[]'::jsonb))
  FROM viewer;
$$;

CREATE TABLE public.schedule_ai_usage (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_day date NOT NULL,
  request_count integer NOT NULL
);

ALTER TABLE public.schedule_ai_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.schedule_ai_usage FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.consume_schedule_ai_quota()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  me uuid := auth.uid();
  today date := (now() AT TIME ZONE 'UTC')::date;
BEGIN
  IF me IS NULL THEN RETURN false; END IF;
  INSERT INTO public.schedule_ai_usage AS usage (owner_id, usage_day, request_count)
    VALUES (me, today, 1)
    ON CONFLICT (owner_id) DO UPDATE SET
      usage_day = today,
      request_count = CASE WHEN usage.usage_day = today THEN usage.request_count + 1 ELSE 1 END
    WHERE usage.usage_day <> today OR usage.request_count < 30;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_schedule_widget_token(boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_schedule_widget_events(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.consume_schedule_ai_quota() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_schedule_widget_token(boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_schedule_widget_events(text, text) TO anon;
GRANT EXECUTE ON FUNCTION public.consume_schedule_ai_quota() TO authenticated;
