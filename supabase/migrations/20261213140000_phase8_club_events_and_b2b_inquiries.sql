-- Phase 8: Community Club Run Event Scheduling + GDPR-compliant B2B Pilot Inquiries

CREATE TABLE IF NOT EXISTS public.b2b_inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_name text NOT NULL CHECK (char_length(trim(organization_name)) BETWEEN 2 AND 120),
  organization_type text NOT NULL CHECK (organization_type IN ('school', 'university', 'employer', 'retail_partner')),
  contact_email text NOT NULL CHECK (char_length(trim(contact_email)) BETWEEN 5 AND 254 AND position('@' in contact_email) > 1),
  estimated_seats integer NOT NULL DEFAULT 100 CHECK (estimated_seats BETWEEN 1 AND 100000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  gdpr_consent_accepted boolean NOT NULL CHECK (gdpr_consent_accepted = true),
  consent_version text NOT NULL DEFAULT '2026-12-v1',
  source text NOT NULL DEFAULT 'landing_web' CHECK (source IN ('landing_web', 'partner_portal')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_b2b_inquiries_created_at
  ON public.b2b_inquiries (created_at DESC);

ALTER TABLE public.b2b_inquiries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.b2b_inquiries FROM PUBLIC, anon, authenticated;
GRANT INSERT ON public.b2b_inquiries TO anon, authenticated;

DROP POLICY IF EXISTS b2b_inquiries_insert_consented ON public.b2b_inquiries;
CREATE POLICY b2b_inquiries_insert_consented
  ON public.b2b_inquiries
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (gdpr_consent_accepted = true);

CREATE OR REPLACE FUNCTION public.create_club_event(
  p_club_id uuid,
  p_title text,
  p_location text,
  p_date_time timestamptz,
  p_sponsor_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_user_club_id uuid;
  v_club_name text;
  v_title text := trim(coalesce(p_title, ''));
  v_location text := trim(coalesce(p_location, ''));
  v_sponsor text := NULLIF(trim(coalesce(p_sponsor_name, '')), '');
  v_event public.club_events%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  SELECT club_id INTO v_user_club_id
  FROM public.profiles
  WHERE id = v_uid;

  IF v_user_club_id IS NULL OR v_user_club_id <> p_club_id THEN
    RAISE EXCEPTION 'MUST_BE_CLUB_MEMBER';
  END IF;

  IF char_length(v_title) < 2 OR char_length(v_title) > 100 THEN
    RAISE EXCEPTION 'INVALID_EVENT_TITLE';
  END IF;

  IF char_length(v_location) < 2 OR char_length(v_location) > 120 THEN
    RAISE EXCEPTION 'INVALID_EVENT_LOCATION';
  END IF;

  IF v_sponsor IS NOT NULL AND char_length(v_sponsor) > 80 THEN
    RAISE EXCEPTION 'INVALID_SPONSOR_NAME';
  END IF;

  IF p_date_time IS NULL OR p_date_time <= now() THEN
    RAISE EXCEPTION 'EVENT_MUST_BE_IN_FUTURE';
  END IF;

  IF p_date_time > now() + interval '1 year' THEN
    RAISE EXCEPTION 'EVENT_TOO_FAR_IN_FUTURE';
  END IF;

  SELECT name INTO v_club_name
  FROM public.running_clubs
  WHERE id = p_club_id;

  IF v_club_name IS NULL THEN
    RAISE EXCEPTION 'CLUB_NOT_FOUND';
  END IF;

  INSERT INTO public.club_events (
    club_id,
    title,
    date_time,
    location,
    sponsor_name,
    rsvp_count
  ) VALUES (
    p_club_id,
    v_title,
    p_date_time,
    v_location,
    v_sponsor,
    1
  )
  RETURNING * INTO v_event;

  INSERT INTO public.club_event_rsvps (event_id, user_id)
  VALUES (v_event.id, v_uid)
  ON CONFLICT DO NOTHING;

  RETURN jsonb_build_object(
    'id', v_event.id,
    'clubId', v_event.club_id,
    'clubName', v_club_name,
    'title', v_event.title,
    'dateTime', v_event.date_time,
    'location', v_event.location,
    'sponsorName', v_event.sponsor_name,
    'rsvpCount', v_event.rsvp_count,
    'userRsvped', true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_club_event(uuid, text, text, timestamptz, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_club_event(uuid, text, text, timestamptz, text) TO authenticated;
