CREATE TABLE public.site_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  session_id text NOT NULL CHECK (char_length(session_id) BETWEEN 8 AND 64),
  name text NOT NULL CHECK (name IN (
    'page_view',
    'estimator_used',
    'enquiry_submitted',
    'assistant_opened',
    'assistant_message',
    'whatsapp_click',
    'call_click'
  )),
  path text NOT NULL CHECK (char_length(path) BETWEEN 1 AND 200),
  referrer_host text NULL CHECK (referrer_host IS NULL OR char_length(referrer_host) <= 120),
  utm_source text NULL CHECK (utm_source IS NULL OR char_length(utm_source) <= 80),
  utm_medium text NULL CHECK (utm_medium IS NULL OR char_length(utm_medium) <= 80),
  utm_campaign text NULL CHECK (utm_campaign IS NULL OR char_length(utm_campaign) <= 80),
  device text NOT NULL CHECK (device IN ('mobile', 'tablet', 'desktop'))
);

CREATE INDEX site_events_created_at_idx ON public.site_events (created_at DESC);
CREATE INDEX site_events_name_created_at_idx ON public.site_events (name, created_at DESC);
CREATE INDEX site_events_session_id_created_at_idx ON public.site_events (session_id, created_at DESC);

REVOKE ALL ON public.site_events FROM public, anon, authenticated;
GRANT SELECT ON public.site_events TO authenticated;
GRANT ALL ON public.site_events TO service_role;

ALTER TABLE public.site_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view site events"
ON public.site_events
FOR SELECT
TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE OR REPLACE FUNCTION public.site_event_daily(_days integer)
RETURNS TABLE (
  day date,
  name text,
  events bigint,
  sessions bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    (e.created_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
    e.name,
    COUNT(*)::bigint AS events,
    COUNT(DISTINCT e.session_id)::bigint AS sessions
  FROM public.site_events e
  WHERE public.has_role(auth.uid(), 'admin')
    AND e.created_at >= now() - make_interval(days => LEAST(GREATEST(COALESCE(_days, 30), 1), 366))
  GROUP BY 1, 2
  ORDER BY 1 DESC, 2 ASC;
$$;

REVOKE EXECUTE ON FUNCTION public.site_event_daily(integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.site_event_daily(integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.site_event_breakdown(_days integer)
RETURNS TABLE (
  dimension text,
  value text,
  sessions bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH scoped AS (
    SELECT e.session_id, e.name, e.path, e.referrer_host, e.utm_source, e.device
    FROM public.site_events e
    WHERE public.has_role(auth.uid(), 'admin')
      AND e.created_at >= now() - make_interval(days => LEAST(GREATEST(COALESCE(_days, 30), 1), 366))
  ),
  referrers AS (
    SELECT
      'referrer'::text AS dimension,
      COALESCE(s.referrer_host, 'direct') AS value,
      COUNT(DISTINCT s.session_id)::bigint AS sessions
    FROM scoped s
    GROUP BY 2
    ORDER BY 3 DESC, 2 ASC
    LIMIT 20
  ),
  utm_sources AS (
    SELECT
      'utm_source'::text AS dimension,
      s.utm_source AS value,
      COUNT(DISTINCT s.session_id)::bigint AS sessions
    FROM scoped s
    WHERE s.utm_source IS NOT NULL
    GROUP BY 2
    ORDER BY 3 DESC, 2 ASC
    LIMIT 20
  ),
  paths AS (
    SELECT
      'path'::text AS dimension,
      s.path AS value,
      COUNT(DISTINCT s.session_id)::bigint AS sessions
    FROM scoped s
    WHERE s.name = 'page_view'
    GROUP BY 2
    ORDER BY 3 DESC, 2 ASC
    LIMIT 20
  ),
  devices AS (
    SELECT
      'device'::text AS dimension,
      s.device AS value,
      COUNT(DISTINCT s.session_id)::bigint AS sessions
    FROM scoped s
    GROUP BY 2
    ORDER BY 3 DESC, 2 ASC
    LIMIT 20
  )
  SELECT * FROM referrers
  UNION ALL
  SELECT * FROM utm_sources
  UNION ALL
  SELECT * FROM paths
  UNION ALL
  SELECT * FROM devices;
$$;

REVOKE EXECUTE ON FUNCTION public.site_event_breakdown(integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.site_event_breakdown(integer) TO authenticated, service_role;