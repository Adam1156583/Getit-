-- Phase 12: Deep Full-Stack Security, Integrity, Concurrency, GDPR, and UTF-8 Fixes
-- 1. waitlist_signups: add doi_sent_at rate-limit column, BEFORE INSERT normalization trigger, and strict RLS WITH CHECK
-- 2. revenuecat_webhook_events idempotency table + profiles.last_subscription_event_at_ms monotonic guard
-- 3. daily_habit_logs.max_steps_credited monotonic step tracking (prevents club/battle score inflation)
-- 4. Fix sync_habit, checkin_habit, complete_onboarding, update_habit_preferences, toggle_event_rsvp,
--    use_streak_freeze, get_today_habits, get_weekly_habit_summary, partner_get_dashboard,
--    partner_toggle_offer, partner_create_offer, partner_update_offer, partner_create_challenge,
--    create_running_club, export_gdpr_data, cleanup_before_profile_delete,
--    settle_expired_weekly_battles, and update_reminder_settings.

-- 1. Waitlist DOI hardening & rate-limit tracking
ALTER TABLE public.waitlist_signups
  ADD COLUMN IF NOT EXISTS doi_sent_at timestamptz;

UPDATE public.waitlist_signups
SET email = lower(btrim(email)),
    city = btrim(city)
WHERE email <> lower(btrim(email))
   OR city <> btrim(city);

CREATE OR REPLACE FUNCTION private.normalize_waitlist_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.email := lower(btrim(COALESCE(NEW.email, '')));
  NEW.city := btrim(COALESCE(NEW.city, ''));
  NEW.confirmed_at := NULL;
  NEW.double_opt_in_required := true;
  NEW.confirmation_token := gen_random_uuid();
  NEW.doi_sent_at := NULL;

  IF char_length(NEW.email) < 5 OR char_length(NEW.email) > 254 OR position('@' IN NEW.email) <= 1 THEN
    RAISE EXCEPTION 'INVALID_EMAIL: Please enter a valid email address.';
  END IF;

  IF char_length(NEW.city) < 2 OR char_length(NEW.city) > 80 THEN
    RAISE EXCEPTION 'INVALID_CITY: City must be between 2 and 80 characters.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.normalize_waitlist_signup() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_normalize_waitlist_signup ON public.waitlist_signups;
CREATE TRIGGER trg_normalize_waitlist_signup
  BEFORE INSERT ON public.waitlist_signups
  FOR EACH ROW
  EXECUTE FUNCTION private.normalize_waitlist_signup();

DROP POLICY IF EXISTS waitlist_insert_public ON public.waitlist_signups;
CREATE POLICY waitlist_insert_public ON public.waitlist_signups
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    age_16_plus_confirmed = true
    AND gdpr_consent_accepted = true
    AND confirmed_at IS NULL
    AND double_opt_in_required = true
  );

-- 2. RevenueCat idempotency & stale-event ordering
CREATE TABLE IF NOT EXISTS public.revenuecat_webhook_events (
  event_id text PRIMARY KEY,
  app_user_id uuid,
  event_type text NOT NULL,
  event_timestamp_ms bigint,
  processed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.revenuecat_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.revenuecat_webhook_events FROM PUBLIC, anon, authenticated;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS last_subscription_event_at_ms bigint NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION private.guard_profile_server_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF current_user = 'authenticated' THEN
    IF NEW.points_balance IS DISTINCT FROM OLD.points_balance
      OR NEW.streak_count IS DISTINCT FROM OLD.streak_count
      OR NEW.longest_streak IS DISTINCT FROM OLD.longest_streak
      OR NEW.streak_freezes_remaining IS DISTINCT FROM OLD.streak_freezes_remaining
      OR NEW.last_completed_date IS DISTINCT FROM OLD.last_completed_date
      OR NEW.role IS DISTINCT FROM OLD.role
      OR NEW.tier IS DISTINCT FROM OLD.tier
      OR NEW.ad_free IS DISTINCT FROM OLD.ad_free
      OR NEW.age_verified_16_plus IS DISTINCT FROM OLD.age_verified_16_plus
      OR NEW.date_of_birth IS DISTINCT FROM OLD.date_of_birth
      OR NEW.onboarding_completed IS DISTINCT FROM OLD.onboarding_completed
      OR NEW.club_id IS DISTINCT FROM OLD.club_id
      OR NEW.referral_code IS DISTINCT FROM OLD.referral_code
      OR NEW.referred_by IS DISTINCT FROM OLD.referred_by
      OR NEW.consent_version IS DISTINCT FROM OLD.consent_version
      OR NEW.health_data_consent_at IS DISTINCT FROM OLD.health_data_consent_at
      OR NEW.terms_accepted_at IS DISTINCT FROM OLD.terms_accepted_at
      OR NEW.last_subscription_event_at_ms IS DISTINCT FROM OLD.last_subscription_event_at_ms
    THEN
      RAISE EXCEPTION 'Direct modification of server-managed profile fields is not allowed';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- 3. Monotonic step credit counter on daily_habit_logs
ALTER TABLE public.daily_habit_logs
  ADD COLUMN IF NOT EXISTS max_steps_credited integer NOT NULL DEFAULT 0;

UPDATE public.daily_habit_logs
SET max_steps_credited = GREATEST(max_steps_credited, ROUND(current_value)::integer)
WHERE pillar = 'movement'
  AND current_value > 0;

-- 4a. sync_habit: allow all 5 valid sources, guard NaN/negative, prevent club/battle step inflation
CREATE OR REPLACE FUNCTION public.sync_habit(
  p_pillar text,
  p_value numeric,
  p_mode text DEFAULT 'set'::text,
  p_source text DEFAULT 'manual'::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_log public.daily_habit_logs;
  v_max_val numeric;
  v_next_val numeric(10, 2);
  v_next_rounded integer;
  v_next_max_steps integer;
  v_prev_val numeric(10, 2);
  v_completed boolean;
  v_pts integer := 0;
  v_steps_delta integer := 0;
  v_pillar_pts integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF p_pillar NOT IN ('movement', 'sleep', 'screen_time') THEN
    RAISE EXCEPTION 'INVALID_PILLAR';
  END IF;
  IF p_mode NOT IN ('set', 'increment') THEN
    RAISE EXCEPTION 'INVALID_SYNC_MODE';
  END IF;
  IF p_source NOT IN ('manual', 'mock_healthkit', 'mock_health_connect', 'apple_healthkit', 'google_health_connect') THEN
    RAISE EXCEPTION 'INVALID_HEALTH_SOURCE';
  END IF;
  IF p_value IS NULL OR p_value = 'NaN'::numeric OR p_value < 0 THEN
    RAISE EXCEPTION 'INVALID_VALUE';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  IF COALESCE((v_profile.health_permissions ->> p_pillar)::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'HEALTH_CONSENT_REQUIRED: Please enable % consent in Profile (GDPR Art. 9(2)(a)).', p_pillar;
  END IF;

  v_max_val := CASE p_pillar
    WHEN 'movement' THEN 100000
    WHEN 'sleep' THEN 24
    ELSE 1440
  END;

  PERFORM private.ensure_today_logs(v_uid, current_date);
  SELECT * INTO v_log FROM public.daily_habit_logs
  WHERE user_id = v_uid AND log_date = current_date AND pillar = p_pillar
  FOR UPDATE;

  IF NOT FOUND OR NOT (p_pillar = ANY(v_profile.selected_pillars)) THEN
    RAISE EXCEPTION 'PILLAR_NOT_ACTIVE';
  END IF;

  v_prev_val := v_log.current_value;
  v_next_val := LEAST(v_max_val, GREATEST(0, CASE WHEN p_mode = 'increment' THEN v_prev_val + p_value ELSE p_value END));
  v_completed := CASE
    WHEN p_pillar = 'screen_time' THEN (v_next_val > 0 AND v_next_val <= v_log.target_value)
    ELSE (v_next_val >= v_log.target_value)
  END;

  v_pillar_pts := CASE p_pillar
    WHEN 'movement' THEN 50
    WHEN 'sleep' THEN 40
    ELSE 45
  END;

  IF v_completed AND v_log.points_awarded = 0 THEN
    v_pts := v_pillar_pts;
    PERFORM private.award_points(
      v_uid, v_pts, 'habit_completion',
      to_char(current_date, 'YYYY-MM-DD') || ':' || p_pillar,
      'Daily ' || p_pillar || ' goal completed'
    );
    PERFORM private.record_daily_completion(v_uid, current_date);
  END IF;

  v_next_rounded := ROUND(v_next_val)::integer;
  IF p_pillar = 'movement' THEN
    v_steps_delta := GREATEST(0, v_next_rounded - COALESCE(v_log.max_steps_credited, 0));
    v_next_max_steps := GREATEST(COALESCE(v_log.max_steps_credited, 0), v_next_rounded);
  ELSE
    v_steps_delta := 0;
    v_next_max_steps := COALESCE(v_log.max_steps_credited, 0);
  END IF;

  UPDATE public.daily_habit_logs
  SET current_value = v_next_val,
      source = p_source,
      completed = (v_completed OR v_log.points_awarded > 0),
      points_awarded = CASE WHEN v_pts > 0 THEN v_pts ELSE v_log.points_awarded END,
      max_steps_credited = v_next_max_steps,
      updated_at = now()
  WHERE id = v_log.id
  RETURNING * INTO v_log;

  IF p_pillar = 'movement' THEN
    PERFORM private.increment_club_score(v_profile.club_id, v_steps_delta, v_pts);
  ELSIF v_pts > 0 THEN
    PERFORM private.increment_club_score(v_profile.club_id, 0, v_pts);
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  RETURN jsonb_build_object('log', to_jsonb(v_log), 'pointsEarned', v_pts, 'user', to_jsonb(v_profile));
END;
$$;

-- 4b. checkin_habit: reject NaN before range checks
CREATE OR REPLACE FUNCTION public.checkin_habit(
  p_pillar text,
  p_checked_items text[] DEFAULT NULL::text[],
  p_value numeric DEFAULT NULL::numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_log public.daily_habit_logs;
  v_items text[];
  v_raw_val numeric;
  v_next_val numeric(10, 2);
  v_completed boolean;
  v_pts integer := 0;
  v_pillar_pts integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF p_pillar NOT IN ('nutrition', 'sleep', 'screen_time') THEN
    RAISE EXCEPTION 'INVALID_PILLAR';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  IF COALESCE((v_profile.health_permissions ->> p_pillar)::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'HEALTH_CONSENT_REQUIRED: Please enable % consent in Profile (GDPR Art. 9(2)(a)).', p_pillar;
  END IF;

  PERFORM private.ensure_today_logs(v_uid, current_date);
  SELECT * INTO v_log FROM public.daily_habit_logs
  WHERE user_id = v_uid AND log_date = current_date AND pillar = p_pillar
  FOR UPDATE;

  IF NOT FOUND OR NOT (p_pillar = ANY(v_profile.selected_pillars)) THEN
    RAISE EXCEPTION 'PILLAR_NOT_ACTIVE';
  END IF;

  IF p_pillar = 'nutrition' THEN
    SELECT ARRAY(
      SELECT DISTINCT x FROM unnest(COALESCE(p_checked_items, '{}'::text[])) AS x
      WHERE x IN ('fresh_fruit', 'whole_grain', 'hydration')
    ) INTO v_items;
    v_next_val := COALESCE(array_length(v_items, 1), 0);
  ELSE
    v_items := v_log.checked_items;
    v_raw_val := COALESCE(p_value, v_log.target_value);
    IF v_raw_val = 'NaN'::numeric THEN
      RAISE EXCEPTION 'INVALID_VALUE';
    END IF;
    IF p_pillar = 'sleep' AND (v_raw_val < 0 OR v_raw_val > 24) THEN
      RAISE EXCEPTION 'INVALID_VALUE: Sleep hours must be between 0 and 24.';
    END IF;
    IF p_pillar = 'screen_time' AND (v_raw_val < 0 OR v_raw_val > 1440) THEN
      RAISE EXCEPTION 'INVALID_VALUE: Screen time minutes must be between 0 and 1440.';
    END IF;
    v_next_val := v_raw_val;
  END IF;

  v_completed := CASE
    WHEN p_pillar = 'screen_time' THEN (v_next_val > 0 AND v_next_val <= v_log.target_value)
    ELSE (v_next_val >= v_log.target_value)
  END;

  v_pillar_pts := CASE p_pillar
    WHEN 'nutrition' THEN 40
    WHEN 'sleep' THEN 40
    ELSE 45
  END;

  IF v_completed AND v_log.points_awarded = 0 THEN
    v_pts := v_pillar_pts;
    PERFORM private.award_points(
      v_uid, v_pts, 'habit_completion',
      to_char(current_date, 'YYYY-MM-DD') || ':' || p_pillar,
      'Daily ' || p_pillar || ' check-in completed'
    );
    PERFORM private.record_daily_completion(v_uid, current_date);
    PERFORM private.increment_club_score(v_profile.club_id, 0, v_pts);
  END IF;

  UPDATE public.daily_habit_logs
  SET current_value = v_next_val,
      checked_items = v_items,
      completed = (v_completed OR v_log.points_awarded > 0),
      points_awarded = CASE WHEN v_pts > 0 THEN v_pts ELSE v_log.points_awarded END,
      updated_at = now()
  WHERE id = v_log.id
  RETURNING * INTO v_log;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  RETURN jsonb_build_object('log', to_jsonb(v_log), 'pointsEarned', v_pts, 'user', to_jsonb(v_profile));
END;
$$;

-- 4c. complete_onboarding & update_habit_preferences: sanitize pillar_targets keys, block NaN, enforce health_permissions
CREATE OR REPLACE FUNCTION public.complete_onboarding(
  p_pillars text[],
  p_targets jsonb DEFAULT NULL::jsonb
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean_pillars text[];
  v_merged_targets jsonb;
  v_clean_targets jsonb;
  v_movement numeric;
  v_nutrition numeric;
  v_sleep numeric;
  v_screen_time numeric;
  v_profile public.profiles;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT ARRAY(
    SELECT DISTINCT p FROM unnest(p_pillars) AS p
    WHERE p IN ('movement', 'nutrition', 'sleep', 'screen_time')
  ) INTO v_clean_pillars;

  IF COALESCE(array_length(v_clean_pillars, 1), 0) < 2 THEN
    RAISE EXCEPTION 'MIN_TWO_PILLARS_REQUIRED: Please select at least 2 of the 4 habit pillars.';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  v_merged_targets := COALESCE(v_profile.pillar_targets, '{}'::jsonb) || COALESCE(p_targets, '{}'::jsonb);

  v_movement := COALESCE((v_merged_targets ->> 'movement')::numeric, 8000);
  v_nutrition := COALESCE((v_merged_targets ->> 'nutrition')::numeric, 3);
  v_sleep := COALESCE((v_merged_targets ->> 'sleep')::numeric, 7.5);
  v_screen_time := COALESCE((v_merged_targets ->> 'screen_time')::numeric, 180);

  IF v_movement = 'NaN'::numeric OR v_movement < 1000 OR v_movement > 50000 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Movement target must be between 1,000 and 50,000 steps.';
  END IF;
  IF v_nutrition = 'NaN'::numeric OR v_nutrition < 1 OR v_nutrition > 3 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Nutrition target must be between 1 and 3 checks.';
  END IF;
  IF v_sleep = 'NaN'::numeric OR v_sleep < 4 OR v_sleep > 12 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Sleep target must be between 4 and 12 hours.';
  END IF;
  IF v_screen_time = 'NaN'::numeric OR v_screen_time < 30 OR v_screen_time > 600 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Screen time limit must be between 30 and 600 minutes.';
  END IF;

  v_clean_targets := jsonb_build_object(
    'movement', v_movement,
    'nutrition', v_nutrition,
    'sleep', v_sleep,
    'screen_time', v_screen_time
  );

  UPDATE public.profiles
  SET selected_pillars = v_clean_pillars,
      pillar_targets = v_clean_targets,
      onboarding_completed = true
  WHERE id = v_uid;

  PERFORM private.ensure_today_logs(v_uid, current_date);

  IF NOT EXISTS (
    SELECT 1 FROM public.points_ledger WHERE user_id = v_uid AND type = 'welcome_bonus'
  ) THEN
    PERFORM private.award_points(v_uid, 150, 'welcome_bonus', NULL, 'Welcome & goal setup bonus');
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  RETURN v_profile;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_habit_preferences(p_pillars text[], p_targets jsonb)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text[];
  v_profile public.profiles;
  v_merged_targets jsonb;
  v_clean_targets jsonb;
  v_movement numeric;
  v_nutrition numeric;
  v_sleep numeric;
  v_screen_time numeric;
  v_pillar text;
  v_log public.daily_habit_logs;
  v_new_target numeric(10, 2);
  v_has_consent boolean;
  v_now_completed boolean;
  v_pts integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT ARRAY(
    SELECT DISTINCT p FROM unnest(p_pillars) AS p
    WHERE p IN ('movement', 'nutrition', 'sleep', 'screen_time')
  ) INTO v_clean;

  IF COALESCE(array_length(v_clean, 1), 0) < 2 THEN
    RAISE EXCEPTION 'MIN_TWO_PILLARS_REQUIRED: Please keep at least 2 active habit pillars.';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  v_merged_targets := COALESCE(v_profile.pillar_targets, '{}'::jsonb) || COALESCE(p_targets, '{}'::jsonb);

  v_movement := COALESCE((v_merged_targets ->> 'movement')::numeric, 8000);
  v_nutrition := COALESCE((v_merged_targets ->> 'nutrition')::numeric, 3);
  v_sleep := COALESCE((v_merged_targets ->> 'sleep')::numeric, 7.5);
  v_screen_time := COALESCE((v_merged_targets ->> 'screen_time')::numeric, 180);

  IF v_movement = 'NaN'::numeric OR v_movement < 1000 OR v_movement > 50000 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Movement target must be between 1,000 and 50,000 steps.';
  END IF;
  IF v_nutrition = 'NaN'::numeric OR v_nutrition < 1 OR v_nutrition > 3 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Nutrition target must be between 1 and 3 checks.';
  END IF;
  IF v_sleep = 'NaN'::numeric OR v_sleep < 4 OR v_sleep > 12 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Sleep target must be between 4 and 12 hours.';
  END IF;
  IF v_screen_time = 'NaN'::numeric OR v_screen_time < 30 OR v_screen_time > 600 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Screen time limit must be between 30 and 600 minutes.';
  END IF;

  v_clean_targets := jsonb_build_object(
    'movement', v_movement,
    'nutrition', v_nutrition,
    'sleep', v_sleep,
    'screen_time', v_screen_time
  );

  UPDATE public.profiles
  SET selected_pillars = v_clean,
      pillar_targets = v_clean_targets
  WHERE id = v_uid;

  PERFORM private.ensure_today_logs(v_uid, current_date);

  FOREACH v_pillar IN ARRAY v_clean LOOP
    SELECT * INTO v_log
    FROM public.daily_habit_logs
    WHERE user_id = v_uid AND log_date = current_date AND pillar = v_pillar
    FOR UPDATE;

    IF FOUND THEN
      v_new_target := COALESCE((v_clean_targets ->> v_pillar)::numeric, v_log.target_value);
      v_has_consent := COALESCE((v_profile.health_permissions ->> v_pillar)::boolean, false);
      v_now_completed := CASE
        WHEN NOT v_has_consent THEN false
        WHEN v_pillar = 'screen_time' THEN (v_log.current_value > 0 AND v_log.current_value <= v_new_target)
        ELSE (v_log.current_value >= v_new_target)
      END;

      v_pts := 0;
      IF v_now_completed AND v_log.points_awarded = 0 THEN
        v_pts := CASE v_pillar
          WHEN 'movement' THEN 50
          WHEN 'nutrition' THEN 40
          WHEN 'sleep' THEN 40
          ELSE 45
        END;
        PERFORM private.award_points(
          v_uid, v_pts, 'habit_completion',
          to_char(current_date, 'YYYY-MM-DD') || ':' || v_pillar,
          'Daily ' || v_pillar || ' goal completed'
        );
        PERFORM private.record_daily_completion(v_uid, current_date);
        PERFORM private.increment_club_score(v_profile.club_id, 0, v_pts);
      END IF;

      UPDATE public.daily_habit_logs
      SET target_value = v_new_target,
          completed = (v_now_completed OR v_log.points_awarded > 0),
          points_awarded = CASE WHEN v_pts > 0 THEN v_pts ELSE v_log.points_awarded END,
          updated_at = now()
      WHERE id = v_log.id;
    END IF;
  END LOOP;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  RETURN v_profile;
END;
$$;

-- 4d. toggle_event_rsvp: reject past events server-side
CREATE OR REPLACE FUNCTION public.toggle_event_rsvp(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rsvped boolean;
  v_count integer;
  v_evt record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT e.*, c.name AS club_name INTO v_evt
  FROM public.club_events e
  JOIN public.running_clubs c ON c.id = e.club_id
  WHERE e.id = p_event_id
  FOR UPDATE OF e;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EVENT_NOT_FOUND';
  END IF;

  IF v_evt.date_time <= now() THEN
    RAISE EXCEPTION 'EVENT_ALREADY_PASSED: Cannot change RSVP for a past event.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.club_event_rsvps WHERE event_id = p_event_id AND user_id = v_uid) THEN
    DELETE FROM public.club_event_rsvps WHERE event_id = p_event_id AND user_id = v_uid;
    v_rsvped := false;
  ELSE
    INSERT INTO public.club_event_rsvps (event_id, user_id)
    VALUES (p_event_id, v_uid)
    ON CONFLICT (event_id, user_id) DO NOTHING;
    v_rsvped := true;
  END IF;

  SELECT COUNT(*)::integer INTO v_count
  FROM public.club_event_rsvps
  WHERE event_id = p_event_id;

  UPDATE public.club_events SET rsvp_count = v_count WHERE id = p_event_id;

  RETURN jsonb_build_object(
    'id', v_evt.id,
    'clubId', v_evt.club_id,
    'clubName', v_evt.club_name,
    'title', v_evt.title,
    'dateTime', v_evt.date_time,
    'location', v_evt.location,
    'sponsorName', v_evt.sponsor_name,
    'rsvpCount', v_count,
    'userRsvped', v_rsvped
  );
END;
$$;

-- 4e. use_streak_freeze: validate active protectable streak
CREATE OR REPLACE FUNCTION public.use_streak_freeze()
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  IF v_profile.last_completed_date = current_date THEN
    RAISE EXCEPTION 'ALREADY_PROTECTED_TODAY: Today is already completed or protected by a streak freeze.';
  END IF;

  IF v_profile.streak_count <= 0 THEN
    RAISE EXCEPTION 'NO_ACTIVE_STREAK: Complete at least one habit day before using a streak freeze.';
  END IF;

  IF v_profile.last_completed_date IS NULL OR v_profile.last_completed_date < (current_date - 1) THEN
    RAISE EXCEPTION 'STREAK_ALREADY_BROKEN: A streak freeze can only protect an active streak from yesterday.';
  END IF;

  IF v_profile.streak_freezes_remaining <= 0 THEN
    RAISE EXCEPTION 'NO_STREAK_FREEZES: No streak freezes remaining. Upgrade to Premium for 3 monthly freezes.';
  END IF;

  UPDATE public.profiles
  SET streak_freezes_remaining = streak_freezes_remaining - 1,
      last_completed_date = current_date
  WHERE id = v_uid
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;

-- 4f. get_today_habits: check NOT FOUND
CREATE OR REPLACE FUNCTION public.get_today_habits()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_logs jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  PERFORM private.ensure_today_logs(v_uid, current_date);

  SELECT COALESCE(jsonb_agg(l ORDER BY l.pillar), '[]'::jsonb)
  INTO v_logs
  FROM public.daily_habit_logs l
  WHERE l.user_id = v_uid
    AND l.log_date = current_date
    AND l.pillar = ANY(v_profile.selected_pillars);

  RETURN jsonb_build_object('user', to_jsonb(v_profile), 'logs', v_logs);
END;
$$;

-- 4g. get_weekly_habit_summary: prevent completedPillars > totalPillars after mid-week pillar removal
CREATE OR REPLACE FUNCTION public.get_weekly_habit_summary()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_total_pillars integer;
  v_days jsonb;
  v_active_days integer := 0;
  v_total_points integer := 0;
  v_consistency integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT GREATEST(1, COALESCE(array_length(selected_pillars, 1), 2))
  INTO v_total_pillars
  FROM public.profiles
  WHERE id = v_uid;

  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  WITH series AS (
    SELECT generate_series(current_date - 6, current_date, interval '1 day')::date AS day_date
  ),
  agg AS (
    SELECT
      s.day_date,
      COALESCE(COUNT(*) FILTER (WHERE l.completed), 0)::integer AS completed_pillars,
      COALESCE(SUM(l.points_awarded), 0)::integer AS points_earned,
      COALESCE(SUM(CASE WHEN l.pillar = 'movement' THEN l.current_value ELSE 0 END), 0)::integer AS steps
    FROM series s
    LEFT JOIN public.daily_habit_logs l
      ON l.user_id = v_uid AND l.log_date = s.day_date
    GROUP BY s.day_date
    ORDER BY s.day_date ASC
  )
  SELECT
    COALESCE(jsonb_agg(jsonb_build_object(
      'date', to_char(a.day_date, 'YYYY-MM-DD'),
      'completedPillars', a.completed_pillars,
      'totalPillars', GREATEST(v_total_pillars, a.completed_pillars),
      'pointsEarned', a.points_earned,
      'steps', a.steps
    ) ORDER BY a.day_date ASC), '[]'::jsonb),
    COALESCE(COUNT(*) FILTER (WHERE a.completed_pillars > 0), 0)::integer,
    COALESCE(SUM(a.points_earned), 0)::integer
  INTO v_days, v_active_days, v_total_points
  FROM agg a;

  v_consistency := ROUND((v_active_days::numeric / 7.0) * 100)::integer;

  RETURN jsonb_build_object(
    'days', v_days,
    'activeDays', v_active_days,
    'totalWeeklyPoints', v_total_points,
    'consistencyPct', v_consistency
  );
END;
$$;

-- 4h. partner_get_dashboard: scope voucher expiration update to caller's partners
CREATE OR REPLACE FUNCTION public.partner_get_dashboard()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_partner_ids uuid[];
  v_redemptions integer;
  v_revenue numeric(10, 2);
  v_active_offers integer;
  v_challenges_count integer;
  v_donated integer;
  v_partners jsonb;
  v_offers jsonb;
  v_challenges jsonb;
  v_samples jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT ARRAY(SELECT partner_id FROM public.partner_members WHERE user_id = v_uid) INTO v_partner_ids;

  IF COALESCE(array_length(v_partner_ids, 1), 0) > 0 THEN
    UPDATE public.vouchers
    SET status = 'expired'
    WHERE status = 'active'
      AND expires_at <= now()
      AND reward_id IN (
        SELECT id FROM public.rewards WHERE partner_id = ANY(v_partner_ids)
      );
  END IF;

  SELECT COUNT(*)::integer, COALESCE(SUM(v.commission_recorded_eur), 0)::numeric(10, 2)
  INTO v_redemptions, v_revenue
  FROM public.vouchers v
  JOIN public.rewards r ON r.id = v.reward_id
  WHERE v.status = 'redeemed' AND r.partner_id = ANY(v_partner_ids);

  SELECT COUNT(*)::integer INTO v_active_offers
  FROM public.rewards WHERE active = true AND partner_id = ANY(v_partner_ids);

  SELECT COUNT(*)::integer INTO v_challenges_count
  FROM public.sponsored_challenges WHERE active = true AND partner_id = ANY(v_partner_ids);

  SELECT COALESCE(SUM(ABS(delta)), 0)::integer INTO v_donated
  FROM public.points_ledger WHERE type = 'charity_donation';

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'name', p.name,
    'category', p.category,
    'commissionEurPerRedemption', p.commission_eur_per_redemption
  ) ORDER BY p.name), '[]'::jsonb)
  INTO v_partners
  FROM public.partners p
  WHERE p.id = ANY(v_partner_ids);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'partnerId', r.partner_id,
    'partnerName', p.name,
    'title', r.title,
    'description', r.description,
    'category', r.category,
    'pointsCost', r.points_cost,
    'discountLabel', r.discount_label,
    'expiryHours', r.expiry_hours,
    'stockRemaining', r.stock_remaining,
    'active', r.active,
    'isSponsored', r.is_sponsored
  ) ORDER BY r.created_at DESC), '[]'::jsonb)
  INTO v_offers
  FROM public.rewards r
  JOIN public.partners p ON p.id = r.partner_id
  WHERE r.partner_id = ANY(v_partner_ids);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'partnerId', c.partner_id,
    'partnerName', p.name,
    'title', c.title,
    'pillar', c.pillar,
    'goalDescription', c.goal_description,
    'bonusPoints', c.bonus_points,
    'budgetEur', c.budget_eur,
    'participantsCount', c.participants_count,
    'active', c.active
  ) ORDER BY c.created_at DESC), '[]'::jsonb)
  INTO v_challenges
  FROM public.sponsored_challenges c
  JOIN public.partners p ON p.id = c.partner_id
  WHERE c.partner_id = ANY(v_partner_ids);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'code', v.code,
    'title', r.title,
    'partnerName', p.name,
    'expiresAt', v.expires_at
  ) ORDER BY v.created_at DESC), '[]'::jsonb)
  INTO v_samples
  FROM (
    SELECT v.*
    FROM public.vouchers v
    JOIN public.rewards r ON r.id = v.reward_id
    WHERE v.status = 'active' AND r.partner_id = ANY(v_partner_ids)
    ORDER BY v.created_at DESC
    LIMIT 10
  ) v
  JOIN public.rewards r ON r.id = v.reward_id
  JOIN public.partners p ON p.id = r.partner_id;

  RETURN jsonb_build_object(
    'kpis', jsonb_build_object(
      'totalRedemptions', v_redemptions,
      'commissionRevenueEur', v_revenue,
      'activeOffersCount', v_active_offers,
      'sponsoredChallengesCount', v_challenges_count,
      'donatedPointsTotal', v_donated,
      'b2bSchoolMonthlyEur', 1.0,
      'b2bEmployerMonthlyEur', 2.0
    ),
    'partners', v_partners,
    'offers', v_offers,
    'challenges', v_challenges,
    'activeSampleVouchers', v_samples
  );
END;
$$;

-- 4i. partner_toggle_offer: reject NULL p_active
CREATE OR REPLACE FUNCTION public.partner_toggle_offer(p_reward_id uuid, p_active boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reward public.rewards;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF p_active IS NULL THEN RAISE EXCEPTION 'INVALID_ACTIVE_FLAG'; END IF;

  SELECT * INTO v_reward FROM public.rewards WHERE id = p_reward_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'REWARD_NOT_FOUND'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.partner_members WHERE partner_id = v_reward.partner_id AND user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS';
  END IF;

  UPDATE public.rewards SET active = p_active WHERE id = p_reward_id RETURNING * INTO v_reward;
  RETURN to_jsonb(v_reward);
END;
$$;

-- 4j. Upper text bounds on partner_create_offer, partner_update_offer, partner_create_challenge, create_running_club
CREATE OR REPLACE FUNCTION public.partner_create_offer(
  p_partner_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_points_cost integer,
  p_discount_label text,
  p_expiry_hours integer DEFAULT 48
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_title text := btrim(COALESCE(p_title, ''));
  v_desc text := btrim(COALESCE(p_description, ''));
  v_discount text := btrim(COALESCE(p_discount_label, ''));
  v_expiry integer := COALESCE(p_expiry_hours, 48);
  v_partner public.partners;
  v_reward public.rewards;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.partner_members WHERE partner_id = p_partner_id AND user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS';
  END IF;
  IF char_length(v_title) < 2 OR char_length(v_title) > 120
     OR char_length(v_desc) < 2 OR char_length(v_desc) > 500
     OR char_length(v_discount) < 2 OR char_length(v_discount) > 60 THEN
    RAISE EXCEPTION 'INVALID_OFFER_INPUT: Title (2-120), description (2-500), and discount label (2-60) are required.';
  END IF;
  IF p_points_cost IS NULL OR p_points_cost < 50 OR p_points_cost > 100000 THEN
    RAISE EXCEPTION 'INVALID_POINTS_COST: Points cost must be between 50 and 100,000.';
  END IF;
  IF v_expiry < 1 OR v_expiry > 8760 THEN
    RAISE EXCEPTION 'INVALID_EXPIRY_HOURS: Expiry hours must be between 1 and 8,760 (1 year).';
  END IF;
  IF p_category NOT IN ('fresh_food', 'drugstore', 'sports_wellness', 'donation') THEN
    RAISE EXCEPTION 'INVALID_OFFER_CATEGORY';
  END IF;

  SELECT * INTO v_partner FROM public.partners WHERE id = p_partner_id;

  INSERT INTO public.rewards (partner_id, title, description, category, points_cost, discount_label, expiry_hours, stock_remaining, active, is_sponsored)
  VALUES (p_partner_id, v_title, v_desc, p_category, p_points_cost, v_discount, v_expiry, 100, true, true)
  RETURNING * INTO v_reward;

  RETURN jsonb_build_object(
    'id', v_reward.id,
    'partnerId', v_reward.partner_id,
    'partnerName', v_partner.name,
    'title', v_reward.title,
    'description', v_reward.description,
    'category', v_reward.category,
    'pointsCost', v_reward.points_cost,
    'discountLabel', v_reward.discount_label,
    'expiryHours', v_reward.expiry_hours,
    'stockRemaining', v_reward.stock_remaining,
    'active', v_reward.active,
    'isSponsored', v_reward.is_sponsored
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.partner_update_offer(
  p_reward_id uuid,
  p_stock_delta integer DEFAULT 0,
  p_points_cost integer DEFAULT NULL::integer,
  p_discount_label text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reward public.rewards;
  v_partner public.partners;
  v_delta integer := COALESCE(p_stock_delta, 0);
  v_next_stock integer;
  v_next_cost integer;
  v_trimmed_discount text;
  v_next_discount text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT * INTO v_reward FROM public.rewards WHERE id = p_reward_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REWARD_NOT_FOUND'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.partner_members WHERE partner_id = v_reward.partner_id AND user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS';
  END IF;

  IF v_delta < -100000 OR v_delta > 100000 THEN
    RAISE EXCEPTION 'INVALID_STOCK: Stock delta must be between -100,000 and 100,000.';
  END IF;

  v_next_stock := v_reward.stock_remaining + v_delta;
  IF v_next_stock < 0 OR v_next_stock > 1000000 THEN
    RAISE EXCEPTION 'INVALID_STOCK: Stock remaining must be between 0 and 1,000,000.';
  END IF;

  v_next_cost := COALESCE(p_points_cost, v_reward.points_cost);
  IF v_next_cost < 50 OR v_next_cost > 100000 THEN
    RAISE EXCEPTION 'INVALID_POINTS_COST: Points cost must be between 50 and 100,000.';
  END IF;

  IF p_discount_label IS NOT NULL THEN
    v_trimmed_discount := btrim(p_discount_label);
    IF char_length(v_trimmed_discount) < 2 OR char_length(v_trimmed_discount) > 60 THEN
      RAISE EXCEPTION 'INVALID_OFFER_INPUT: Discount label must be between 2 and 60 characters.';
    END IF;
    v_next_discount := v_trimmed_discount;
  ELSE
    v_next_discount := v_reward.discount_label;
  END IF;

  UPDATE public.rewards
  SET stock_remaining = v_next_stock,
      points_cost = v_next_cost,
      discount_label = v_next_discount
  WHERE id = p_reward_id
  RETURNING * INTO v_reward;

  SELECT * INTO v_partner FROM public.partners WHERE id = v_reward.partner_id;

  RETURN jsonb_build_object(
    'id', v_reward.id,
    'partnerId', v_reward.partner_id,
    'partnerName', v_partner.name,
    'title', v_reward.title,
    'description', v_reward.description,
    'category', v_reward.category,
    'pointsCost', v_reward.points_cost,
    'discountLabel', v_reward.discount_label,
    'expiryHours', v_reward.expiry_hours,
    'stockRemaining', v_reward.stock_remaining,
    'active', v_reward.active,
    'isSponsored', v_reward.is_sponsored
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.partner_create_challenge(
  p_partner_id uuid,
  p_title text,
  p_pillar text,
  p_goal_description text,
  p_bonus_points integer,
  p_budget_eur numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_title text := btrim(COALESCE(p_title, ''));
  v_goal text := btrim(COALESCE(p_goal_description, ''));
  v_partner public.partners;
  v_chal public.sponsored_challenges;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.partner_members WHERE partner_id = p_partner_id AND user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS';
  END IF;
  IF char_length(v_title) < 2 OR char_length(v_title) > 120 OR char_length(v_goal) < 2 OR char_length(v_goal) > 500 THEN
    RAISE EXCEPTION 'INVALID_CHALLENGE_INPUT: Title (2-120) and goal description (2-500) are required.';
  END IF;
  IF p_pillar NOT IN ('movement', 'nutrition', 'sleep', 'screen_time') THEN
    RAISE EXCEPTION 'INVALID_PILLAR';
  END IF;
  IF p_bonus_points IS NULL OR p_bonus_points < 10 OR p_bonus_points > 1000 THEN
    RAISE EXCEPTION 'INVALID_BONUS_POINTS: Bonus points must be between 10 and 1000.';
  END IF;
  IF p_budget_eur IS NULL OR p_budget_eur = 'NaN'::numeric OR p_budget_eur < 0 OR p_budget_eur > 1000000 THEN
    RAISE EXCEPTION 'INVALID_BUDGET_EUR: Budget must be between 0 and 1,000,000 EUR.';
  END IF;

  SELECT * INTO v_partner FROM public.partners WHERE id = p_partner_id;

  INSERT INTO public.sponsored_challenges (partner_id, title, pillar, goal_description, bonus_points, budget_eur, participants_count, active)
  VALUES (p_partner_id, v_title, p_pillar, v_goal, p_bonus_points, p_budget_eur, 0, true)
  RETURNING * INTO v_chal;

  RETURN jsonb_build_object(
    'id', v_chal.id,
    'partnerId', v_chal.partner_id,
    'partnerName', v_partner.name,
    'title', v_chal.title,
    'pillar', v_chal.pillar,
    'goalDescription', v_chal.goal_description,
    'bonusPoints', v_chal.bonus_points,
    'budgetEur', v_chal.budget_eur,
    'participantsCount', v_chal.participants_count,
    'active', v_chal.active
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_running_club(
  p_name text,
  p_city text,
  p_institution text,
  p_description text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := btrim(COALESCE(p_name, ''));
  v_city text := btrim(COALESCE(p_city, ''));
  v_inst text := btrim(COALESCE(p_institution, ''));
  v_desc text := btrim(COALESCE(p_description, ''));
  v_profile public.profiles;
  v_club public.running_clubs;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 80
     OR char_length(v_city) < 2 OR char_length(v_city) > 80
     OR char_length(v_inst) < 2 OR char_length(v_inst) > 120
     OR char_length(v_desc) < 2 OR char_length(v_desc) > 500 THEN
    RAISE EXCEPTION 'INVALID_CLUB_INPUT: Club name (2-80), city (2-80), institution (2-120), and description (2-500) are required.';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  IF v_profile.club_id IS NOT NULL THEN
    UPDATE public.running_clubs SET member_count = GREATEST(0, member_count - 1) WHERE id = v_profile.club_id;
  END IF;

  INSERT INTO public.running_clubs (name, city, institution, description, member_count)
  VALUES (v_name, v_city, v_inst, v_desc, 1)
  RETURNING * INTO v_club;

  UPDATE public.profiles SET club_id = v_club.id WHERE id = v_uid RETURNING * INTO v_profile;
  RETURN jsonb_build_object('club', to_jsonb(v_club), 'user', to_jsonb(v_profile));
END;
$$;

-- 4k. export_gdpr_data: include waitlistSignups (redacted confirmation_token) and partnerInvitesCreated
CREATE OR REPLACE FUNCTION public.export_gdpr_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_logs jsonb;
  v_ledger jsonb;
  v_vouchers jsonb;
  v_rsvps jsonb;
  v_challenges jsonb;
  v_partners jsonb;
  v_waitlist jsonb;
  v_invites jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  SELECT COALESCE(jsonb_agg(l), '[]'::jsonb) INTO v_logs
  FROM public.daily_habit_logs l WHERE l.user_id = v_uid;

  SELECT COALESCE(jsonb_agg(p), '[]'::jsonb) INTO v_ledger
  FROM public.points_ledger p WHERE p.user_id = v_uid;

  SELECT COALESCE(jsonb_agg(v), '[]'::jsonb) INTO v_vouchers
  FROM public.vouchers v WHERE v.user_id = v_uid;

  SELECT COALESCE(jsonb_agg(r), '[]'::jsonb) INTO v_rsvps
  FROM public.club_event_rsvps r WHERE r.user_id = v_uid;

  SELECT COALESCE(jsonb_agg(cp), '[]'::jsonb) INTO v_challenges
  FROM public.challenge_participations cp WHERE cp.user_id = v_uid;

  SELECT COALESCE(jsonb_agg(pm), '[]'::jsonb) INTO v_partners
  FROM public.partner_members pm WHERE pm.user_id = v_uid;

  SELECT COALESCE(jsonb_agg(w), '[]'::jsonb) INTO v_waitlist
  FROM (
    SELECT id, email, city, age_16_plus_confirmed, gdpr_consent_accepted,
           gdpr_consent_at, referral_source, consent_version, confirmed_at, created_at
    FROM public.waitlist_signups
    WHERE lower(email) = lower(btrim(v_profile.email))
  ) w;

  SELECT COALESCE(jsonb_agg(pi), '[]'::jsonb) INTO v_invites
  FROM (
    SELECT id, partner_id, invite_code, expires_at, used_at, created_at
    FROM public.partner_invites
    WHERE created_by = v_uid
  ) pi;

  RETURN jsonb_build_object(
    'exportedAt', now(),
    'euStorageRegion', v_profile.eu_region,
    'gdprArticle', 'Art. 15 & Art. 20 GDPR Data Portability Export',
    'consentAudit', jsonb_build_object(
      'consentVersion', v_profile.consent_version,
      'gdprConsentAt', v_profile.gdpr_consent_at,
      'healthDataConsentAt', v_profile.health_data_consent_at,
      'termsAcceptedAt', v_profile.terms_accepted_at,
      'ageVerified16Plus', v_profile.age_verified_16_plus
    ),
    'profile', to_jsonb(v_profile),
    'habitLogs', v_logs,
    'pointsLedger', v_ledger,
    'vouchers', v_vouchers,
    'clubEventRsvps', v_rsvps,
    'challengeParticipations', v_challenges,
    'partnerMemberships', v_partners,
    'waitlistSignups', v_waitlist,
    'partnerInvitesCreated', v_invites
  );
END;
$$;

-- 4l. cleanup_before_profile_delete: also purge matching b2b_inquiries by email
CREATE OR REPLACE FUNCTION private.cleanup_before_profile_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.email IS NOT NULL AND btrim(OLD.email) <> '' THEN
    DELETE FROM public.waitlist_signups WHERE lower(email) = lower(btrim(OLD.email));
    DELETE FROM public.b2b_inquiries WHERE lower(contact_email) = lower(btrim(OLD.email));
  END IF;

  IF OLD.club_id IS NOT NULL THEN
    UPDATE public.running_clubs
    SET member_count = GREATEST(0, member_count - 1)
    WHERE id = OLD.club_id;
  END IF;

  UPDATE public.club_events
  SET rsvp_count = GREATEST(0, rsvp_count - 1)
  WHERE id IN (
    SELECT event_id FROM public.club_event_rsvps WHERE user_id = OLD.id
  );

  UPDATE public.sponsored_challenges
  SET participants_count = GREATEST(0, participants_count - 1)
  WHERE id IN (
    SELECT challenge_id FROM public.challenge_participations WHERE user_id = OLD.id
  );

  RETURN OLD;
END;
$$;

-- 4m. Fix live UTF-8 mojibake & club counter reset timing in settle_expired_weekly_battles
CREATE OR REPLACE FUNCTION private.settle_expired_weekly_battles()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_battle record;
  v_settled_count integer := 0;
  v_pts integer;
  v_winning_clubs uuid[];
  v_user record;
  v_club_a uuid;
  v_club_b uuid;
  v_week_label text;
BEGIN
  FOR v_battle IN
    SELECT *
    FROM public.weekly_battles
    WHERE status = 'active' AND ends_at <= now()
    FOR UPDATE SKIP LOCKED
  LOOP
    IF v_battle.club_a_score > v_battle.club_b_score THEN
      v_winning_clubs := ARRAY[v_battle.club_a_id];
      v_pts := v_battle.reward_points;
    ELSIF v_battle.club_b_score > v_battle.club_a_score THEN
      v_winning_clubs := ARRAY[v_battle.club_b_id];
      v_pts := v_battle.reward_points;
    ELSE
      v_winning_clubs := ARRAY[v_battle.club_a_id, v_battle.club_b_id];
      v_pts := GREATEST(1, v_battle.reward_points / 2);
    END IF;

    FOR v_user IN
      SELECT id
      FROM public.profiles
      WHERE club_id = ANY(v_winning_clubs)
    LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM public.points_ledger
        WHERE user_id = v_user.id
          AND type = 'battle_reward'
          AND reference_id = v_battle.id::text
      ) THEN
        PERFORM private.award_points(
          v_user.id,
          v_pts,
          'battle_reward',
          v_battle.id::text,
          'Weekly club battle reward: ' || v_battle.week_label
        );
      END IF;
    END LOOP;

    UPDATE public.weekly_battles
    SET status = 'completed'
    WHERE id = v_battle.id;

    v_settled_count := v_settled_count + 1;
  END LOOP;

  IF v_settled_count > 0 THEN
    IF NOT EXISTS (SELECT 1 FROM public.weekly_battles WHERE status = 'active') THEN
      UPDATE public.running_clubs
      SET weekly_steps = 0,
          weekly_points = 0;

      SELECT id INTO v_club_a
      FROM public.running_clubs
      ORDER BY member_count DESC, created_at ASC
      LIMIT 1;

      SELECT id INTO v_club_b
      FROM public.running_clubs
      WHERE id IS DISTINCT FROM v_club_a
      ORDER BY member_count DESC, created_at ASC
      LIMIT 1;

      IF v_club_a IS NOT NULL AND v_club_b IS NOT NULL THEN
        v_week_label := 'Week ' || to_char(now(), 'IW') || E' \u2022 Club Battle';
        INSERT INTO public.weekly_battles (
          week_label, club_a_id, club_b_id, club_a_score, club_b_score, ends_at, reward_points, status
        ) VALUES (
          v_week_label, v_club_a, v_club_b, 0, 0, now() + interval '7 days', 200, 'active'
        );
      END IF;
    END IF;
  END IF;

  RETURN v_settled_count;
END;
$$;

-- 4n. Fix UTF-8 mojibake in update_reminder_settings
CREATE OR REPLACE FUNCTION public.update_reminder_settings(p_enabled boolean, p_time text)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_time text := btrim(COALESCE(p_time, ''));
  v_profile public.profiles;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF v_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'INVALID_REMINDER_TIME: Reminder time must be in 24h HH:MM format (00:00-23:59).';
  END IF;

  UPDATE public.profiles
  SET daily_reminder_enabled = COALESCE(p_enabled, false),
      daily_reminder_time = v_time
  WHERE id = v_uid
  RETURNING * INTO v_profile;

  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;
  RETURN v_profile;
END;
$$;
