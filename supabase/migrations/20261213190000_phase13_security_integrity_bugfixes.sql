-- Phase 13: Partner/Challenge Security, Atomic RevenueCat RPC, Streak Freeze & Battle Fixes, GDPR Completeness

-- ============================================================================
-- PART 1: Schema Columns, Backfills, Triggers & Atomic RevenueCat Webhook RPC
-- ============================================================================

-- 1. Verified flag on partners (backfill seeded catalog partners as verified)
ALTER TABLE public.partners
  ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false;

UPDATE public.partners
SET verified = true
WHERE id IN (
  '44444444-4444-4444-8444-444444444401',
  '44444444-4444-4444-8444-444444444402',
  '44444444-4444-4444-8444-444444444403',
  '44444444-4444-4444-8444-444444444404',
  '44444444-4444-4444-8444-444444444405',
  '44444444-4444-4444-8444-444444444406'
);

-- 2. Monthly freeze accounting, freeze date separation & club join timestamp on profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS last_freeze_date date,
  ADD COLUMN IF NOT EXISTS freezes_used_this_month integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS freezes_month text,
  ADD COLUMN IF NOT EXISTS club_joined_at timestamptz;

UPDATE public.profiles
SET club_joined_at = created_at
WHERE club_id IS NOT NULL
  AND club_joined_at IS NULL;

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
      OR NEW.last_freeze_date IS DISTINCT FROM OLD.last_freeze_date
      OR NEW.freezes_used_this_month IS DISTINCT FROM OLD.freezes_used_this_month
      OR NEW.freezes_month IS DISTINCT FROM OLD.freezes_month
      OR NEW.role IS DISTINCT FROM OLD.role
      OR NEW.tier IS DISTINCT FROM OLD.tier
      OR NEW.ad_free IS DISTINCT FROM OLD.ad_free
      OR NEW.age_verified_16_plus IS DISTINCT FROM OLD.age_verified_16_plus
      OR NEW.date_of_birth IS DISTINCT FROM OLD.date_of_birth
      OR NEW.onboarding_completed IS DISTINCT FROM OLD.onboarding_completed
      OR NEW.club_id IS DISTINCT FROM OLD.club_id
      OR NEW.club_joined_at IS DISTINCT FROM OLD.club_joined_at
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

REVOKE ALL ON FUNCTION private.guard_profile_server_fields() FROM PUBLIC, anon, authenticated;

-- 3. Harden waitlist_signups & b2b_inquiries normalization + strict bounds
UPDATE public.b2b_inquiries
SET contact_email = lower(btrim(contact_email)),
    organization_name = btrim(organization_name)
WHERE contact_email <> lower(btrim(contact_email))
   OR organization_name <> btrim(organization_name);

CREATE OR REPLACE FUNCTION private.normalize_waitlist_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.email := lower(btrim(COALESCE(NEW.email, '')));
  NEW.city := btrim(COALESCE(NEW.city, ''));
  NEW.referral_source := btrim(COALESCE(NEW.referral_source, 'landing_web'));
  NEW.consent_version := btrim(COALESCE(NEW.consent_version, '2026-12-v1'));
  NEW.confirmed_at := NULL;
  NEW.double_opt_in_required := true;
  NEW.confirmation_token := gen_random_uuid();
  NEW.doi_sent_at := NULL;

  IF char_length(NEW.email) < 5 OR char_length(NEW.email) > 254 OR NEW.email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' THEN
    RAISE EXCEPTION 'INVALID_EMAIL: Please enter a valid email address.';
  END IF;

  IF char_length(NEW.city) < 2 OR char_length(NEW.city) > 80 THEN
    RAISE EXCEPTION 'INVALID_CITY: City must be between 2 and 80 characters.';
  END IF;

  IF char_length(NEW.referral_source) > 64 OR char_length(NEW.consent_version) > 64 THEN
    RAISE EXCEPTION 'INVALID_WAITLIST_INPUT: Metadata fields must be 64 characters or fewer.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.normalize_waitlist_signup() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.normalize_b2b_inquiry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.organization_name := btrim(COALESCE(NEW.organization_name, ''));
  NEW.contact_email := lower(btrim(COALESCE(NEW.contact_email, '')));
  NEW.notes := btrim(COALESCE(NEW.notes, ''));
  NEW.consent_version := btrim(COALESCE(NEW.consent_version, '2026-12-v1'));

  IF char_length(NEW.organization_name) < 2 OR char_length(NEW.organization_name) > 120 THEN
    RAISE EXCEPTION 'INVALID_ORGANIZATION_NAME: Organization name must be between 2 and 120 characters.';
  END IF;

  IF char_length(NEW.contact_email) < 5 OR char_length(NEW.contact_email) > 254 OR NEW.contact_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' THEN
    RAISE EXCEPTION 'INVALID_EMAIL: Please enter a valid contact email address.';
  END IF;

  IF char_length(NEW.notes) > 1000 THEN
    RAISE EXCEPTION 'INVALID_NOTES: Notes must be 1,000 characters or fewer.';
  END IF;

  IF char_length(NEW.consent_version) > 64 THEN
    RAISE EXCEPTION 'INVALID_CONSENT_VERSION: Consent version must be 64 characters or fewer.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.normalize_b2b_inquiry() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_normalize_b2b_inquiry ON public.b2b_inquiries;
CREATE TRIGGER trg_normalize_b2b_inquiry
  BEFORE INSERT OR UPDATE ON public.b2b_inquiries
  FOR EACH ROW
  EXECUTE FUNCTION private.normalize_b2b_inquiry();

-- 4. Atomic service_role-only RevenueCat webhook processing RPC
CREATE OR REPLACE FUNCTION public.service_process_revenuecat_webhook(
  p_event_id text,
  p_event_type text,
  p_app_user_id uuid,
  p_new_tier text,
  p_event_timestamp_ms bigint,
  p_product_id text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_profile public.profiles;
  v_inserted integer := 0;
  v_month text;
  v_used integer;
  v_allowance integer;
  v_next_freezes integer;
  v_event_id text := btrim(COALESCE(p_event_id, ''));
BEGIN
  IF p_app_user_id IS NULL THEN
    RETURN jsonb_build_object('processed', false, 'reason', 'missing_app_user_id');
  END IF;

  IF p_new_tier NOT IN ('free', 'premium_monthly', 'premium_yearly') THEN
    RAISE EXCEPTION 'INVALID_TIER';
  END IF;

  IF v_event_id = '' THEN
    RAISE EXCEPTION 'INVALID_EVENT_ID';
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = p_app_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('processed', false, 'reason', 'user_not_found');
  END IF;

  IF p_event_timestamp_ms IS NOT NULL
     AND v_profile.last_subscription_event_at_ms IS NOT NULL
     AND v_profile.last_subscription_event_at_ms > 0
     AND p_event_timestamp_ms < v_profile.last_subscription_event_at_ms THEN
    RETURN jsonb_build_object(
      'processed', false,
      'reason', 'stale_event',
      'userId', p_app_user_id
    );
  END IF;

  INSERT INTO public.revenuecat_webhook_events (event_id, app_user_id, event_type, event_timestamp_ms)
  VALUES (v_event_id, p_app_user_id, COALESCE(NULLIF(btrim(p_event_type), ''), 'UNKNOWN'), p_event_timestamp_ms)
  ON CONFLICT (event_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    RETURN jsonb_build_object(
      'processed', false,
      'reason', 'duplicate_event',
      'eventId', v_event_id
    );
  END IF;

  v_month := to_char((now() AT TIME ZONE 'UTC'), 'YYYY-MM');
  v_used := CASE
    WHEN v_profile.freezes_month = v_month THEN GREATEST(0, COALESCE(v_profile.freezes_used_this_month, 0))
    ELSE 0
  END;
  v_allowance := CASE WHEN p_new_tier = 'free' THEN 1 ELSE 3 END;
  v_next_freezes := GREATEST(0, v_allowance - v_used);

  UPDATE public.profiles
  SET tier = p_new_tier,
      ad_free = (p_new_tier <> 'free'),
      streak_freezes_remaining = v_next_freezes,
      freezes_used_this_month = v_used,
      freezes_month = v_month,
      last_subscription_event_at_ms = GREATEST(
        COALESCE(v_profile.last_subscription_event_at_ms, 0),
        COALESCE(p_event_timestamp_ms, 0)
      )
  WHERE id = p_app_user_id;

  RETURN jsonb_build_object(
    'processed', true,
    'userId', p_app_user_id,
    'tier', p_new_tier,
    'adFree', (p_new_tier <> 'free'),
    'freezesRemaining', v_next_freezes,
    'productId', p_product_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.service_process_revenuecat_webhook(text, text, uuid, text, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_process_revenuecat_webhook(text, text, uuid, text, bigint, text) TO service_role;


-- ============================================================================
-- PART 2: Streak, Habit, Battle, Partner, Event, and GDPR RPC Hardening
-- ============================================================================

-- 5. Fix increment_club_score (expiry check + include movement completion bonus points)
CREATE OR REPLACE FUNCTION private.increment_club_score(p_club_id uuid, p_steps_delta integer, p_points_delta integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_battle record;
  v_steps integer := GREATEST(0, COALESCE(p_steps_delta, 0));
  v_pts integer := GREATEST(0, COALESCE(p_points_delta, 0));
  v_boost integer;
BEGIN
  IF p_club_id IS NULL OR (v_steps <= 0 AND v_pts <= 0) THEN
    RETURN;
  END IF;

  UPDATE public.running_clubs
  SET weekly_steps = weekly_steps + v_steps,
      weekly_points = weekly_points + v_pts
  WHERE id = p_club_id;

  v_boost := v_steps + (v_pts * 10);

  FOR v_battle IN
    SELECT id, club_a_id, club_b_id
    FROM public.weekly_battles
    WHERE status = 'active'
      AND ends_at > now()
      AND (club_a_id = p_club_id OR club_b_id = p_club_id)
  LOOP
    IF v_battle.club_a_id = p_club_id THEN
      UPDATE public.weekly_battles SET club_a_score = club_a_score + v_boost WHERE id = v_battle.id;
    ELSE
      UPDATE public.weekly_battles SET club_b_score = club_b_score + v_boost WHERE id = v_battle.id;
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION private.increment_club_score(uuid, integer, integer) FROM PUBLIC, anon, authenticated;

-- 6. Recreate record_daily_completion returning streak bonus points and honoring last_freeze_date
DROP FUNCTION IF EXISTS private.record_daily_completion(uuid, date);

CREATE FUNCTION private.record_daily_completion(p_user_id uuid, p_date date)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_streak integer;
  v_longest integer;
  v_last date;
  v_last_freeze date;
  v_next_streak integer;
  v_bonus integer := 0;
BEGIN
  SELECT streak_count, longest_streak, last_completed_date, last_freeze_date
  INTO v_streak, v_longest, v_last, v_last_freeze
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND OR v_last = p_date THEN
    RETURN 0;
  END IF;

  IF (v_last IS NOT NULL AND (p_date - v_last) = 1)
     OR (v_last_freeze IS NOT NULL AND v_last_freeze = (p_date - 1) AND v_streak > 0) THEN
    v_next_streak := v_streak + 1;
  ELSE
    v_next_streak := 1;
  END IF;

  UPDATE public.profiles
  SET streak_count = v_next_streak,
      longest_streak = GREATEST(v_longest, v_next_streak),
      last_completed_date = p_date
  WHERE id = p_user_id;

  IF v_next_streak > 0 AND (v_next_streak % 7) = 0 THEN
    v_bonus := 50;
    PERFORM private.award_points(
      p_user_id,
      v_bonus,
      'streak_bonus',
      'streak-' || v_next_streak::text,
      v_next_streak::text || '-day streak milestone bonus'
    );
  END IF;

  RETURN v_bonus;
END;
$$;

REVOKE ALL ON FUNCTION private.record_daily_completion(uuid, date) FROM PUBLIC, anon, authenticated;

-- 7. Separate last_freeze_date in use_streak_freeze & decay stale streaks in get_today_habits
CREATE OR REPLACE FUNCTION public.use_streak_freeze()
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_month text := to_char((now() AT TIME ZONE 'UTC'), 'YYYY-MM');
  v_used integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  IF v_profile.last_completed_date = current_date OR v_profile.last_freeze_date = current_date THEN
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

  v_used := CASE
    WHEN v_profile.freezes_month = v_month THEN GREATEST(0, COALESCE(v_profile.freezes_used_this_month, 0))
    ELSE 0
  END + 1;

  UPDATE public.profiles
  SET streak_freezes_remaining = streak_freezes_remaining - 1,
      last_freeze_date = current_date,
      freezes_used_this_month = v_used,
      freezes_month = v_month
  WHERE id = v_uid
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;

-- Close premium -> free -> premium infinite freeze reset while keeping sandbox billing functional
CREATE OR REPLACE FUNCTION public.set_subscription_tier(p_tier text)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_month text := to_char((now() AT TIME ZONE 'UTC'), 'YYYY-MM');
  v_used integer;
  v_allowance integer;
  v_next_freezes integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF p_tier NOT IN ('free', 'premium_monthly', 'premium_yearly') THEN
    RAISE EXCEPTION 'INVALID_TIER';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  IF v_profile.tier = p_tier THEN
    RETURN v_profile;
  END IF;

  v_used := CASE
    WHEN v_profile.freezes_month = v_month THEN GREATEST(0, COALESCE(v_profile.freezes_used_this_month, 0))
    ELSE 0
  END;
  v_allowance := CASE WHEN p_tier = 'free' THEN 1 ELSE 3 END;
  v_next_freezes := GREATEST(0, v_allowance - v_used);

  UPDATE public.profiles
  SET tier = p_tier,
      ad_free = (p_tier <> 'free'),
      streak_freezes_remaining = v_next_freezes,
      freezes_used_this_month = v_used,
      freezes_month = v_month
  WHERE id = v_uid
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;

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

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  IF v_profile.streak_count > 0
     AND (v_profile.last_completed_date IS NULL OR v_profile.last_completed_date < (current_date - 1))
     AND (v_profile.last_freeze_date IS NULL OR v_profile.last_freeze_date < (current_date - 1)) THEN
    UPDATE public.profiles
    SET streak_count = 0
    WHERE id = v_uid
    RETURNING * INTO v_profile;
  END IF;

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

-- 8. Sync / Checkin / Onboarding / Preferences / Health Permissions / Signup hardening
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
  v_streak_bonus integer := 0;
  v_total_pts integer := 0;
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
  IF p_value IS NULL
     OR p_value = 'NaN'::numeric
     OR p_value = 'Infinity'::numeric
     OR p_value = '-Infinity'::numeric
     OR p_value < 0 THEN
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
    v_streak_bonus := COALESCE(private.record_daily_completion(v_uid, current_date), 0);
    v_total_pts := v_pts + v_streak_bonus;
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
    PERFORM private.increment_club_score(v_profile.club_id, v_steps_delta, v_total_pts);
  ELSIF v_total_pts > 0 THEN
    PERFORM private.increment_club_score(v_profile.club_id, 0, v_total_pts);
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  RETURN jsonb_build_object('log', to_jsonb(v_log), 'pointsEarned', v_total_pts, 'user', to_jsonb(v_profile));
END;
$$;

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
  v_streak_bonus integer := 0;
  v_total_pts integer := 0;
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
    IF v_raw_val = 'NaN'::numeric OR v_raw_val = 'Infinity'::numeric OR v_raw_val = '-Infinity'::numeric THEN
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
    v_streak_bonus := COALESCE(private.record_daily_completion(v_uid, current_date), 0);
    v_total_pts := v_pts + v_streak_bonus;
    PERFORM private.increment_club_score(v_profile.club_id, 0, v_total_pts);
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
  RETURN jsonb_build_object('log', to_jsonb(v_log), 'pointsEarned', v_total_pts, 'user', to_jsonb(v_profile));
END;
$$;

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
  v_pillar text;
  v_profile public.profiles;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF p_targets IS NOT NULL AND jsonb_typeof(p_targets) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Targets must be a JSON object.';
  END IF;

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

  BEGIN
    v_movement := COALESCE((v_merged_targets ->> 'movement')::numeric, 8000);
    v_nutrition := COALESCE((v_merged_targets ->> 'nutrition')::numeric, 3);
    v_sleep := COALESCE((v_merged_targets ->> 'sleep')::numeric, 7.5);
    v_screen_time := COALESCE((v_merged_targets ->> 'screen_time')::numeric, 180);
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Habit targets must be valid numbers.';
  END;

  IF v_movement = 'NaN'::numeric OR v_movement = 'Infinity'::numeric OR v_movement = '-Infinity'::numeric OR v_movement < 1000 OR v_movement > 50000 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Movement target must be between 1,000 and 50,000 steps.';
  END IF;
  IF v_nutrition = 'NaN'::numeric OR v_nutrition = 'Infinity'::numeric OR v_nutrition = '-Infinity'::numeric OR v_nutrition < 1 OR v_nutrition > 3 OR v_nutrition <> trunc(v_nutrition) THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Nutrition target must be a whole number between 1 and 3 checks.';
  END IF;
  IF v_sleep = 'NaN'::numeric OR v_sleep = 'Infinity'::numeric OR v_sleep = '-Infinity'::numeric OR v_sleep < 4 OR v_sleep > 12 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Sleep target must be between 4 and 12 hours.';
  END IF;
  IF v_screen_time = 'NaN'::numeric OR v_screen_time = 'Infinity'::numeric OR v_screen_time = '-Infinity'::numeric OR v_screen_time < 30 OR v_screen_time > 600 THEN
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

  FOREACH v_pillar IN ARRAY v_clean_pillars LOOP
    UPDATE public.daily_habit_logs
    SET target_value = COALESCE((v_clean_targets ->> v_pillar)::numeric(10, 2), target_value),
        updated_at = now()
    WHERE user_id = v_uid
      AND log_date = current_date
      AND pillar = v_pillar;
  END LOOP;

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
  v_streak_bonus integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF p_targets IS NOT NULL AND jsonb_typeof(p_targets) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Targets must be a JSON object.';
  END IF;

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

  BEGIN
    v_movement := COALESCE((v_merged_targets ->> 'movement')::numeric, 8000);
    v_nutrition := COALESCE((v_merged_targets ->> 'nutrition')::numeric, 3);
    v_sleep := COALESCE((v_merged_targets ->> 'sleep')::numeric, 7.5);
    v_screen_time := COALESCE((v_merged_targets ->> 'screen_time')::numeric, 180);
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Habit targets must be valid numbers.';
  END;

  IF v_movement = 'NaN'::numeric OR v_movement = 'Infinity'::numeric OR v_movement = '-Infinity'::numeric OR v_movement < 1000 OR v_movement > 50000 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Movement target must be between 1,000 and 50,000 steps.';
  END IF;
  IF v_nutrition = 'NaN'::numeric OR v_nutrition = 'Infinity'::numeric OR v_nutrition = '-Infinity'::numeric OR v_nutrition < 1 OR v_nutrition > 3 OR v_nutrition <> trunc(v_nutrition) THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Nutrition target must be a whole number between 1 and 3 checks.';
  END IF;
  IF v_sleep = 'NaN'::numeric OR v_sleep = 'Infinity'::numeric OR v_sleep = '-Infinity'::numeric OR v_sleep < 4 OR v_sleep > 12 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Sleep target must be between 4 and 12 hours.';
  END IF;
  IF v_screen_time = 'NaN'::numeric OR v_screen_time = 'Infinity'::numeric OR v_screen_time = '-Infinity'::numeric OR v_screen_time < 30 OR v_screen_time > 600 THEN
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
      v_streak_bonus := 0;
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
        v_streak_bonus := COALESCE(private.record_daily_completion(v_uid, current_date), 0);
        PERFORM private.increment_club_score(v_profile.club_id, 0, v_pts + v_streak_bonus);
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

CREATE OR REPLACE FUNCTION public.update_health_permissions(p_permissions jsonb)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean jsonb;
  v_any_enabled boolean;
  v_profile public.profiles;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF p_permissions IS NULL OR jsonb_typeof(p_permissions) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_PERMISSIONS: Health permissions must be a JSON object.';
  END IF;

  BEGIN
    v_clean := jsonb_build_object(
      'movement', COALESCE((p_permissions ->> 'movement')::boolean, false),
      'nutrition', COALESCE((p_permissions ->> 'nutrition')::boolean, false),
      'sleep', COALESCE((p_permissions ->> 'sleep')::boolean, false),
      'screen_time', COALESCE((p_permissions ->> 'screen_time')::boolean, false)
    );
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'INVALID_PERMISSIONS: Health permission flags must be booleans.';
  END;

  v_any_enabled := (v_clean ->> 'movement')::boolean
    OR (v_clean ->> 'nutrition')::boolean
    OR (v_clean ->> 'sleep')::boolean
    OR (v_clean ->> 'screen_time')::boolean;

  UPDATE public.profiles
  SET health_permissions = v_clean,
      health_data_consent_at = CASE
        WHEN v_any_enabled THEN COALESCE(health_data_consent_at, now())
        ELSE NULL
      END
  WHERE id = v_uid
  RETURNING * INTO v_profile;

  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;
  RETURN v_profile;
END;
$$;

CREATE OR REPLACE FUNCTION private.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_dob_text text;
  v_dob date;
  v_display_name text;
  v_raw_perms jsonb;
  v_health_perms jsonb;
  v_consent_version text;
  v_health_consent_at timestamptz;
  v_health_accepted boolean;
  v_gdpr_accepted boolean;
  v_terms_accepted boolean;
  v_ref_code text;
  v_attempt integer := 0;
BEGIN
  v_dob_text := btrim(COALESCE(NEW.raw_user_meta_data ->> 'date_of_birth', ''));
  IF v_dob_text !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RAISE EXCEPTION 'AGE_RESTRICTION_16_PLUS: Valid date_of_birth (YYYY-MM-DD) is required.';
  END IF;

  BEGIN
    v_dob := v_dob_text::date;
  EXCEPTION WHEN invalid_text_representation OR datetime_field_overflow THEN
    RAISE EXCEPTION 'AGE_RESTRICTION_16_PLUS: Valid date_of_birth (YYYY-MM-DD) is required.';
  END;

  IF v_dob > (current_date - interval '16 years')::date THEN
    RAISE EXCEPTION 'AGE_RESTRICTION_16_PLUS: Under EU GDPR Art. 8, you must be at least 16 years old.';
  END IF;

  BEGIN
    v_gdpr_accepted := COALESCE((NEW.raw_user_meta_data ->> 'gdpr_consent_accepted')::boolean, false);
    v_terms_accepted := COALESCE((NEW.raw_user_meta_data ->> 'terms_accepted')::boolean, false);
    v_health_accepted := COALESCE((NEW.raw_user_meta_data ->> 'health_data_consent_accepted')::boolean, false);
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'GDPR_CONSENT_REQUIRED: Consent flags must be valid booleans.';
  END;

  IF v_gdpr_accepted IS NOT TRUE THEN
    RAISE EXCEPTION 'GDPR_CONSENT_REQUIRED: Explicit EU data-processing consent is required.';
  END IF;

  IF v_terms_accepted IS NOT TRUE THEN
    RAISE EXCEPTION 'TERMS_REQUIRED: Acceptance of Terms of Use is required.';
  END IF;

  v_display_name := NULLIF(btrim(COALESCE(NEW.raw_user_meta_data ->> 'display_name', '')), '');
  IF v_display_name IS NULL THEN
    v_display_name := NULLIF(btrim(split_part(COALESCE(NEW.email, ''), '@', 1)), '');
  END IF;
  IF v_display_name IS NULL OR char_length(v_display_name) < 2 THEN
    v_display_name := 'getit! User';
  END IF;
  v_display_name := left(v_display_name, 60);

  v_raw_perms := NEW.raw_user_meta_data -> 'health_permissions';
  IF v_raw_perms IS NULL OR jsonb_typeof(v_raw_perms) <> 'object' THEN
    v_raw_perms := '{}'::jsonb;
  END IF;

  IF v_health_accepted THEN
    BEGIN
      v_health_perms := jsonb_build_object(
        'movement', COALESCE((v_raw_perms ->> 'movement')::boolean, false),
        'nutrition', COALESCE((v_raw_perms ->> 'nutrition')::boolean, false),
        'sleep', COALESCE((v_raw_perms ->> 'sleep')::boolean, false),
        'screen_time', COALESCE((v_raw_perms ->> 'screen_time')::boolean, false)
      );
    EXCEPTION WHEN invalid_text_representation THEN
      v_health_perms := '{"movement":false,"nutrition":false,"sleep":false,"screen_time":false}'::jsonb;
    END;
    v_health_consent_at := now();
  ELSE
    v_health_perms := '{"movement":false,"nutrition":false,"sleep":false,"screen_time":false}'::jsonb;
    v_health_consent_at := NULL;
  END IF;

  v_consent_version := COALESCE(
    NULLIF(left(btrim(COALESCE(NEW.raw_user_meta_data ->> 'consent_version', '')), 64), ''),
    '2026-12-v1'
  );

  LOOP
    v_attempt := v_attempt + 1;
    v_ref_code := upper(substr(md5(NEW.id::text || ':' || clock_timestamp()::text || ':' || random()::text || ':' || v_attempt::text), 1, 8));
    BEGIN
      INSERT INTO public.profiles (
        id, email, display_name, date_of_birth, age_verified_16_plus,
        gdpr_consent_at, eu_region, health_permissions,
        consent_version, health_data_consent_at, terms_accepted_at, referral_code
      )
      VALUES (
        NEW.id,
        COALESCE(NEW.email, ''),
        v_display_name,
        v_dob,
        true,
        now(),
        'eu-west-1',
        v_health_perms,
        v_consent_version,
        v_health_consent_at,
        now(),
        v_ref_code
      );
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_attempt >= 5 THEN
        RAISE;
      END IF;
    END;
  END LOOP;

  RETURN NEW;
END;
$$;

-- 9. Harden battle settlement (advisory lock + pre-expiry club membership check)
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
  PERFORM pg_advisory_xact_lock(hashtext('settle_expired_weekly_battles'));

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
        AND (club_joined_at IS NULL OR club_joined_at < v_battle.ends_at)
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

REVOKE ALL ON FUNCTION private.settle_expired_weekly_battles() FROM PUBLIC, anon, authenticated;

-- 10. Partner authorization, verified gates, voucher masking, self-claim block & invite fixes
CREATE OR REPLACE FUNCTION public.partner_claim_demo_partner(p_partner_id uuid)
RETURNS public.partners
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_partner public.partners;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  IF v_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_ONLY: Only platform admins can claim demo partner organizations.';
  END IF;

  SELECT * INTO v_partner FROM public.partners WHERE id = p_partner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PARTNER_NOT_FOUND'; END IF;

  IF v_partner.is_demo IS NOT TRUE THEN
    RAISE EXCEPTION 'DEMO_PARTNER_ONLY: Only seeded demo partners can be claimed directly.';
  END IF;

  INSERT INTO public.partner_members (partner_id, user_id, member_role)
  VALUES (p_partner_id, v_uid, 'owner')
  ON CONFLICT (partner_id, user_id) DO NOTHING;

  RETURN v_partner;
END;
$$;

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
    'code', left(v.code, 10) || '****',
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

CREATE OR REPLACE FUNCTION public.partner_validate_voucher(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_raw text := btrim(COALESCE(p_code, ''));
  v_code text;
  v_row record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.partner_members WHERE user_id = v_uid) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS';
  END IF;

  IF left(v_raw, 1) = '{' THEN
    BEGIN
      v_code := COALESCE(NULLIF(upper(btrim(v_raw::jsonb ->> 'code')), ''), upper(v_raw));
    EXCEPTION WHEN OTHERS THEN
      v_code := upper(v_raw);
    END;
  ELSE
    v_code := upper(v_raw);
  END IF;

  UPDATE public.vouchers v
  SET status = 'expired'
  FROM public.rewards r
  WHERE v.reward_id = r.id
    AND v.code = v_code
    AND v.status = 'active'
    AND v.expires_at <= now()
    AND EXISTS (
      SELECT 1 FROM public.partner_members pm WHERE pm.partner_id = r.partner_id AND pm.user_id = v_uid
    );

  SELECT v.*, r.title AS reward_title, r.discount_label, r.category, r.partner_id, p.name AS partner_name
  INTO v_row
  FROM public.vouchers v
  JOIN public.rewards r ON r.id = v.reward_id
  JOIN public.partners p ON p.id = r.partner_id
  WHERE v.code = v_code;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VOUCHER_NOT_FOUND';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.partner_members WHERE partner_id = v_row.partner_id AND user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS';
  END IF;

  RETURN jsonb_build_object(
    'valid', (v_row.status = 'active' AND v_row.expires_at > now()),
    'reason', CASE
      WHEN v_row.status = 'active' AND v_row.expires_at > now() THEN NULL
      WHEN v_row.expires_at <= now() AND v_row.status = 'active' THEN 'Voucher is expired'
      ELSE 'Voucher is ' || v_row.status
    END,
    'voucher', jsonb_build_object(
      'id', v_row.id,
      'userId', NULL,
      'rewardId', v_row.reward_id,
      'rewardTitle', v_row.reward_title,
      'partnerName', v_row.partner_name,
      'discountLabel', v_row.discount_label,
      'category', v_row.category,
      'code', v_row.code,
      'qrPayload', v_row.qr_payload,
      'status', CASE WHEN v_row.status = 'active' AND v_row.expires_at <= now() THEN 'expired' ELSE v_row.status END,
      'expiresAt', v_row.expires_at,
      'redeemedAt', v_row.redeemed_at,
      'commissionRecordedEur', v_row.commission_recorded_eur,
      'createdAt', v_row.created_at
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.partner_redeem_voucher(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_raw text := btrim(COALESCE(p_code, ''));
  v_code text;
  v_row record;
  v_commission numeric(10, 2);
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.partner_members WHERE user_id = v_uid) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS';
  END IF;

  IF left(v_raw, 1) = '{' THEN
    BEGIN
      v_code := COALESCE(NULLIF(upper(btrim(v_raw::jsonb ->> 'code')), ''), upper(v_raw));
    EXCEPTION WHEN OTHERS THEN
      v_code := upper(v_raw);
    END;
  ELSE
    v_code := upper(v_raw);
  END IF;

  SELECT v.*, r.title AS reward_title, r.discount_label, r.category, r.partner_id,
         p.name AS partner_name, p.commission_eur_per_redemption
  INTO v_row
  FROM public.vouchers v
  JOIN public.rewards r ON r.id = v.reward_id
  JOIN public.partners p ON p.id = r.partner_id
  WHERE v.code = v_code
  FOR UPDATE OF v;

  IF NOT FOUND THEN RAISE EXCEPTION 'VOUCHER_NOT_FOUND'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.partner_members WHERE partner_id = v_row.partner_id AND user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS';
  END IF;

  IF v_row.status = 'redeemed' THEN
    RAISE EXCEPTION 'ALREADY_REDEEMED: This voucher was already redeemed.';
  END IF;

  IF v_row.status = 'expired' OR v_row.expires_at <= now() THEN
    RAISE EXCEPTION 'VOUCHER_EXPIRED: This voucher has expired.';
  END IF;

  v_commission := COALESCE(v_row.commission_eur_per_redemption, 1.50);

  UPDATE public.vouchers
  SET status = 'redeemed',
      redeemed_at = now(),
      redeemed_by_partner_id = v_row.partner_id,
      commission_recorded_eur = v_commission
  WHERE id = v_row.id;

  RETURN jsonb_build_object(
    'commissionEarnedEur', v_commission,
    'voucher', jsonb_build_object(
      'id', v_row.id,
      'userId', NULL,
      'rewardId', v_row.reward_id,
      'rewardTitle', v_row.reward_title,
      'partnerName', v_row.partner_name,
      'discountLabel', v_row.discount_label,
      'category', v_row.category,
      'code', v_row.code,
      'qrPayload', v_row.qr_payload,
      'status', 'redeemed',
      'expiresAt', v_row.expires_at,
      'redeemedAt', now(),
      'commissionRecordedEur', v_commission,
      'createdAt', v_row.created_at
    )
  );
END;
$$;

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
  v_role text;
  v_title text := btrim(COALESCE(p_title, ''));
  v_desc text := btrim(COALESCE(p_description, ''));
  v_discount text := btrim(COALESCE(p_discount_label, ''));
  v_expiry integer := COALESCE(p_expiry_hours, 48);
  v_partner public.partners;
  v_reward public.rewards;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;

  IF v_role IS DISTINCT FROM 'admin' AND NOT EXISTS (
    SELECT 1 FROM public.partner_members
    WHERE partner_id = p_partner_id AND user_id = v_uid AND member_role = 'owner'
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS: Only an organization owner or admin can create offers.';
  END IF;

  SELECT * INTO v_partner FROM public.partners WHERE id = p_partner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PARTNER_NOT_FOUND'; END IF;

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

  INSERT INTO public.rewards (partner_id, title, description, category, points_cost, discount_label, expiry_hours, stock_remaining, active, is_sponsored)
  VALUES (p_partner_id, v_title, v_desc, p_category, p_points_cost, v_discount, v_expiry, 100, (v_partner.verified IS TRUE OR v_role = 'admin'), true)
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

CREATE OR REPLACE FUNCTION public.partner_toggle_offer(p_reward_id uuid, p_active boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_reward public.rewards;
  v_partner public.partners;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF p_active IS NULL THEN RAISE EXCEPTION 'INVALID_ACTIVE_FLAG'; END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  SELECT * INTO v_reward FROM public.rewards WHERE id = p_reward_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'REWARD_NOT_FOUND'; END IF;

  IF v_role IS DISTINCT FROM 'admin' AND NOT EXISTS (
    SELECT 1 FROM public.partner_members
    WHERE partner_id = v_reward.partner_id AND user_id = v_uid AND member_role = 'owner'
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS: Only an organization owner or admin can toggle offers.';
  END IF;

  SELECT * INTO v_partner FROM public.partners WHERE id = v_reward.partner_id;
  IF p_active IS TRUE AND v_partner.verified IS NOT TRUE AND v_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'PARTNER_NOT_VERIFIED: Partner organization must be verified before activating live marketplace offers.';
  END IF;

  UPDATE public.rewards SET active = p_active WHERE id = p_reward_id RETURNING * INTO v_reward;
  RETURN to_jsonb(v_reward);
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
  v_role text;
  v_reward public.rewards;
  v_partner public.partners;
  v_delta integer := COALESCE(p_stock_delta, 0);
  v_next_stock integer;
  v_next_cost integer;
  v_trimmed_discount text;
  v_next_discount text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;

  SELECT * INTO v_reward FROM public.rewards WHERE id = p_reward_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REWARD_NOT_FOUND'; END IF;

  IF v_role IS DISTINCT FROM 'admin' AND NOT EXISTS (
    SELECT 1 FROM public.partner_members
    WHERE partner_id = v_reward.partner_id AND user_id = v_uid AND member_role = 'owner'
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS: Only an organization owner or admin can update offers.';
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
  v_role text;
  v_title text := btrim(COALESCE(p_title, ''));
  v_goal text := btrim(COALESCE(p_goal_description, ''));
  v_partner public.partners;
  v_chal public.sponsored_challenges;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;

  IF v_role IS DISTINCT FROM 'admin' AND NOT EXISTS (
    SELECT 1 FROM public.partner_members
    WHERE partner_id = p_partner_id AND user_id = v_uid AND member_role = 'owner'
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS: Only an organization owner or admin can create challenges.';
  END IF;

  SELECT * INTO v_partner FROM public.partners WHERE id = p_partner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PARTNER_NOT_FOUND'; END IF;

  IF v_partner.verified IS NOT TRUE AND v_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'PARTNER_NOT_VERIFIED: Partner organization must be verified before launching sponsored challenges.';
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
  IF p_budget_eur IS NULL OR p_budget_eur = 'NaN'::numeric OR p_budget_eur = 'Infinity'::numeric OR p_budget_eur < 100 OR p_budget_eur > 1000000 THEN
    RAISE EXCEPTION 'INVALID_CHALLENGE_BUDGET: Sponsored challenge budget must be between 100 and 1,000,000 EUR.';
  END IF;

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

CREATE OR REPLACE FUNCTION public.claim_sponsored_challenge(p_challenge_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_chal public.sponsored_challenges;
  v_part public.challenge_participations;
  v_habit_done boolean := false;
  v_profile public.profiles;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT * INTO v_chal FROM public.sponsored_challenges WHERE id = p_challenge_id AND active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'CHALLENGE_NOT_FOUND'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.partner_members WHERE partner_id = v_chal.partner_id AND user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_SELF_CLAIM: Partner members cannot claim points from their own organization challenges.';
  END IF;

  SELECT * INTO v_part
  FROM public.challenge_participations
  WHERE challenge_id = p_challenge_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_JOINED_CHALLENGE'; END IF;
  IF v_part.completed THEN RAISE EXCEPTION 'CHALLENGE_ALREADY_CLAIMED'; END IF;

  SELECT COALESCE(l.completed, false) INTO v_habit_done
  FROM public.daily_habit_logs l
  WHERE l.user_id = v_uid AND l.log_date = current_date AND l.pillar = v_chal.pillar;

  IF NOT COALESCE(v_habit_done, false) THEN
    RAISE EXCEPTION 'HABIT_NOT_COMPLETED_TODAY: Complete today''s % habit first to claim +% pts.', v_chal.pillar, v_chal.bonus_points;
  END IF;

  UPDATE public.challenge_participations
  SET completed = true, completed_at = now()
  WHERE challenge_id = p_challenge_id AND user_id = v_uid;

  PERFORM private.award_points(
    v_uid,
    v_chal.bonus_points,
    'battle_reward',
    v_chal.id::text,
    'Sponsored challenge bonus: ' || v_chal.title
  );

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  RETURN jsonb_build_object('bonusAwarded', v_chal.bonus_points, 'user', to_jsonb(v_profile));
END;
$$;

CREATE OR REPLACE FUNCTION public.partner_create_invite(p_partner_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_invite public.partner_invites;
  v_attempt integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;

  IF v_role IS DISTINCT FROM 'admin' AND NOT EXISTS (
    SELECT 1
    FROM public.partner_members
    WHERE partner_id = p_partner_id AND user_id = v_uid AND member_role = 'owner'
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS: Only an organization owner or admin can create staff invites.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.partners WHERE id = p_partner_id) THEN
    RAISE EXCEPTION 'PARTNER_NOT_FOUND';
  END IF;

  LOOP
    v_attempt := v_attempt + 1;
    BEGIN
      INSERT INTO public.partner_invites (partner_id, created_by)
      VALUES (p_partner_id, v_uid)
      RETURNING * INTO v_invite;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_attempt >= 5 THEN
        RAISE;
      END IF;
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'inviteCode', v_invite.invite_code,
    'partnerId', v_invite.partner_id,
    'expiresAt', v_invite.expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.partner_accept_invite(p_invite_code text)
RETURNS public.partners
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(COALESCE(p_invite_code, ''), '\s+', '', 'g'));
  v_invite public.partner_invites;
  v_partner public.partners;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF v_code = '' THEN RAISE EXCEPTION 'INVALID_INVITE_CODE'; END IF;

  SELECT * INTO v_invite
  FROM public.partner_invites
  WHERE invite_code = v_code
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'INVITE_NOT_FOUND'; END IF;
  IF v_invite.used_at IS NOT NULL THEN RAISE EXCEPTION 'INVITE_ALREADY_USED'; END IF;
  IF v_invite.expires_at <= now() THEN RAISE EXCEPTION 'INVITE_EXPIRED'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.partner_members WHERE partner_id = v_invite.partner_id AND user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'ALREADY_PARTNER_MEMBER: You are already a member of this organization.';
  END IF;

  INSERT INTO public.partner_members (partner_id, user_id, member_role)
  VALUES (v_invite.partner_id, v_uid, 'staff');

  UPDATE public.profiles SET role = 'partner' WHERE id = v_uid AND role = 'user';

  UPDATE public.partner_invites
  SET used_by = v_uid,
      used_at = now()
  WHERE id = v_invite.id;

  SELECT * INTO v_partner FROM public.partners WHERE id = v_invite.partner_id;
  RETURN v_partner;
END;
$$;

-- 11. Clubs, Events, Selected Pillars, Admin Overview & GDPR Completeness
CREATE OR REPLACE FUNCTION public.toggle_event_rsvp(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rsvped boolean;
  v_changed integer := 0;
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
    GET DIAGNOSTICS v_changed = ROW_COUNT;
    v_count := GREATEST(0, v_evt.rsvp_count - v_changed);
    v_rsvped := false;
  ELSE
    INSERT INTO public.club_event_rsvps (event_id, user_id)
    VALUES (p_event_id, v_uid)
    ON CONFLICT (event_id, user_id) DO NOTHING;
    GET DIAGNOSTICS v_changed = ROW_COUNT;
    v_count := v_evt.rsvp_count + v_changed;
    v_rsvped := true;
  END IF;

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

CREATE OR REPLACE FUNCTION public.join_running_club(p_club_id uuid)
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
  IF NOT EXISTS (SELECT 1 FROM public.running_clubs WHERE id = p_club_id) THEN
    RAISE EXCEPTION 'CLUB_NOT_FOUND';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  IF v_profile.club_id IS DISTINCT FROM p_club_id THEN
    PERFORM 1
    FROM public.running_clubs
    WHERE id IN (v_profile.club_id, p_club_id)
    ORDER BY id ASC
    FOR UPDATE;

    IF v_profile.club_id IS NOT NULL THEN
      UPDATE public.running_clubs SET member_count = GREATEST(0, member_count - 1) WHERE id = v_profile.club_id;
    END IF;
    UPDATE public.running_clubs SET member_count = member_count + 1 WHERE id = p_club_id;
    UPDATE public.profiles
    SET club_id = p_club_id,
        club_joined_at = now()
    WHERE id = v_uid
    RETURNING * INTO v_profile;
  END IF;

  RETURN v_profile;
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
    PERFORM 1 FROM public.running_clubs WHERE id = v_profile.club_id FOR UPDATE;
    UPDATE public.running_clubs SET member_count = GREATEST(0, member_count - 1) WHERE id = v_profile.club_id;
  END IF;

  INSERT INTO public.running_clubs (name, city, institution, description, member_count)
  VALUES (v_name, v_city, v_inst, v_desc, 1)
  RETURNING * INTO v_club;

  UPDATE public.profiles
  SET club_id = v_club.id,
      club_joined_at = now()
  WHERE id = v_uid
  RETURNING * INTO v_profile;

  RETURN jsonb_build_object('club', to_jsonb(v_club), 'user', to_jsonb(v_profile));
END;
$$;

REVOKE ALL ON FUNCTION public.create_club_event(uuid, text, text, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_club_event(uuid, text, text, timestamptz, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_selected_pillars(p_pillars text[])
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text[];
  v_profile public.profiles;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT ARRAY(
    SELECT DISTINCT p FROM unnest(p_pillars) AS p
    WHERE p IN ('movement', 'nutrition', 'sleep', 'screen_time')
  ) INTO v_clean;

  IF COALESCE(array_length(v_clean, 1), 0) < 2 THEN
    RAISE EXCEPTION 'MIN_TWO_PILLARS_REQUIRED';
  END IF;

  UPDATE public.profiles
  SET selected_pillars = v_clean
  WHERE id = v_uid
  RETURNING * INTO v_profile;

  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  PERFORM private.ensure_today_logs(v_uid, current_date);
  RETURN v_profile;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_overview()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_users integer := 0;
  v_partners integer := 0;
  v_waitlist_total integer := 0;
  v_waitlist_confirmed integer := 0;
  v_b2b_count integer := 0;
  v_inquiries jsonb := '[]'::jsonb;
  v_battles jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  IF v_role IS DISTINCT FROM 'admin' THEN
    RETURN jsonb_build_object('isAdmin', false);
  END IF;

  SELECT COUNT(*)::integer INTO v_users FROM public.profiles;
  SELECT COUNT(*)::integer INTO v_partners FROM public.partners;
  SELECT COUNT(*)::integer, COUNT(*) FILTER (WHERE confirmed_at IS NOT NULL)::integer
  INTO v_waitlist_total, v_waitlist_confirmed
  FROM public.waitlist_signups;
  SELECT COUNT(*)::integer INTO v_b2b_count FROM public.b2b_inquiries;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', b.id,
    'organizationName', b.organization_name,
    'organizationType', b.organization_type,
    'contactEmail', b.contact_email,
    'estimatedSeats', b.estimated_seats,
    'notes', b.notes,
    'source', b.source,
    'createdAt', b.created_at
  ) ORDER BY b.created_at DESC), '[]'::jsonb)
  INTO v_inquiries
  FROM (
    SELECT * FROM public.b2b_inquiries ORDER BY created_at DESC LIMIT 30
  ) b;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', wb.id,
    'weekLabel', wb.week_label,
    'clubAName', ca.name,
    'clubBName', cb.name,
    'clubAScore', wb.club_a_score,
    'clubBScore', wb.club_b_score,
    'endsAt', wb.ends_at,
    'status', wb.status
  ) ORDER BY wb.ends_at DESC), '[]'::jsonb)
  INTO v_battles
  FROM (
    SELECT * FROM public.weekly_battles
    WHERE status = 'active'
    ORDER BY ends_at DESC
    LIMIT 20
  ) wb
  JOIN public.running_clubs ca ON ca.id = wb.club_a_id
  JOIN public.running_clubs cb ON cb.id = wb.club_b_id;

  RETURN jsonb_build_object(
    'isAdmin', true,
    'counts', jsonb_build_object(
      'users', v_users,
      'partners', v_partners,
      'waitlistTotal', v_waitlist_total,
      'waitlistConfirmed', v_waitlist_confirmed,
      'b2bInquiriesCount', v_b2b_count
    ),
    'recentB2bInquiries', v_inquiries,
    'activeBattles', v_battles
  );
END;
$$;

CREATE OR REPLACE FUNCTION private.cleanup_before_profile_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.email IS NOT NULL AND btrim(OLD.email) <> '' THEN
    DELETE FROM public.waitlist_signups WHERE lower(btrim(email)) = lower(btrim(OLD.email));
    DELETE FROM public.b2b_inquiries WHERE lower(btrim(contact_email)) = lower(btrim(OLD.email));
  END IF;

  UPDATE public.revenuecat_webhook_events
  SET app_user_id = NULL
  WHERE app_user_id = OLD.id;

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

REVOKE ALL ON FUNCTION private.cleanup_before_profile_delete() FROM PUBLIC, anon, authenticated;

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
  v_b2b jsonb;
  v_rc_events jsonb;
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
    WHERE lower(btrim(email)) = lower(btrim(v_profile.email))
  ) w;

  SELECT COALESCE(jsonb_agg(pi), '[]'::jsonb) INTO v_invites
  FROM (
    SELECT id, partner_id, invite_code, expires_at, used_at, created_at
    FROM public.partner_invites
    WHERE created_by = v_uid
  ) pi;

  SELECT COALESCE(jsonb_agg(b), '[]'::jsonb) INTO v_b2b
  FROM (
    SELECT id, organization_name, organization_type, contact_email, estimated_seats,
           notes, consent_version, source, created_at
    FROM public.b2b_inquiries
    WHERE lower(btrim(contact_email)) = lower(btrim(v_profile.email))
  ) b;

  SELECT COALESCE(jsonb_agg(rc), '[]'::jsonb) INTO v_rc_events
  FROM (
    SELECT event_id, event_type, event_timestamp_ms, processed_at
    FROM public.revenuecat_webhook_events
    WHERE app_user_id = v_uid
  ) rc;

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
    'partnerInvitesCreated', v_invites,
    'b2bInquiries', v_b2b,
    'subscriptionWebhookEvents', v_rc_events
  );
END;
$$;
