-- Phase 9: Security, GDPR, Concurrency, and Integrity Bugfixes
-- 1. partner_claim_demo_partner(): restrict claiming strictly to seeded is_demo = true partners
-- 2. complete_onboarding(): enforce identical numeric target bounds as update_habit_preferences()
-- 3. sync_habit() & checkin_habit(): validate p_mode, p_source, and safe upper/lower value bounds
-- 4. BEFORE DELETE trigger on public.profiles: delete waitlist_signups & decrement club/event/challenge counters
-- 5. apply_referral_code(): deterministic ascending UUID locking (prevent deadlock) & block mutual A<->B loops
-- 6. get_community_impact(): count only v.status = 'redeemed' fresh_food vouchers
-- 7. partner_create_challenge(), join_running_club(), create_running_club(): fix initial/min counters & bounds

-- 1. Restrict demo partner claiming strictly to demo partners
ALTER TABLE public.partners
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

UPDATE public.partners
SET is_demo = true
WHERE id IN (
  '44444444-4444-4444-8444-444444444401',
  '44444444-4444-4444-8444-444444444402',
  '44444444-4444-4444-8444-444444444403',
  '44444444-4444-4444-8444-444444444404',
  '44444444-4444-4444-8444-444444444405',
  '44444444-4444-4444-8444-444444444406'
);

CREATE OR REPLACE FUNCTION public.partner_claim_demo_partner(p_partner_id uuid)
RETURNS public.partners
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_partner public.partners;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT * INTO v_partner FROM public.partners WHERE id = p_partner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PARTNER_NOT_FOUND'; END IF;

  IF v_partner.is_demo IS NOT TRUE THEN
    RAISE EXCEPTION 'DEMO_PARTNER_ONLY: Only seeded demo partners can be claimed directly.';
  END IF;

  INSERT INTO public.partner_members (partner_id, user_id, member_role)
  VALUES (p_partner_id, v_uid, 'owner')
  ON CONFLICT (partner_id, user_id) DO NOTHING;

  UPDATE public.profiles SET role = 'partner' WHERE id = v_uid AND role = 'user';
  RETURN v_partner;
END;
$$;

-- 2. Enforce target bounds in complete_onboarding()
CREATE OR REPLACE FUNCTION public.complete_onboarding(p_pillars text[], p_targets jsonb DEFAULT NULL)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean_pillars text[];
  v_merged_targets jsonb;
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

  IF v_movement < 1000 OR v_movement > 50000 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Movement target must be between 1,000 and 50,000 steps.';
  END IF;
  IF v_nutrition < 1 OR v_nutrition > 3 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Nutrition target must be between 1 and 3 checks.';
  END IF;
  IF v_sleep < 4 OR v_sleep > 12 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Sleep target must be between 4 and 12 hours.';
  END IF;
  IF v_screen_time < 30 OR v_screen_time > 600 THEN
    RAISE EXCEPTION 'INVALID_TARGET_BOUNDS: Screen time limit must be between 30 and 600 minutes.';
  END IF;

  UPDATE public.profiles
  SET selected_pillars = v_clean_pillars,
      pillar_targets = v_merged_targets,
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

-- 3. Harden sync_habit() & checkin_habit() against out-of-range values and invalid mode/source
CREATE OR REPLACE FUNCTION public.sync_habit(
  p_pillar text,
  p_value numeric,
  p_mode text DEFAULT 'set',
  p_source text DEFAULT 'manual'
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
  IF p_source NOT IN ('manual', 'mock_healthkit', 'mock_health_connect') THEN
    RAISE EXCEPTION 'INVALID_HEALTH_SOURCE';
  END IF;
  IF p_value IS NULL THEN
    RAISE EXCEPTION 'INVALID_VALUE';
  END IF;

  v_max_val := CASE p_pillar
    WHEN 'movement' THEN 100000
    WHEN 'sleep' THEN 24
    ELSE 1440
  END;

  PERFORM private.ensure_today_logs(v_uid, current_date);
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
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

  UPDATE public.daily_habit_logs
  SET current_value = v_next_val,
      source = p_source,
      completed = (v_completed OR v_log.points_awarded > 0),
      points_awarded = CASE WHEN v_pts > 0 THEN v_pts ELSE v_log.points_awarded END,
      updated_at = now()
  WHERE id = v_log.id
  RETURNING * INTO v_log;

  IF p_pillar = 'movement' THEN
    v_steps_delta := GREATEST(0, ROUND(v_next_val - v_prev_val)::integer);
    PERFORM private.increment_club_score(v_profile.club_id, v_steps_delta, v_pts);
  ELSIF v_pts > 0 THEN
    PERFORM private.increment_club_score(v_profile.club_id, 0, v_pts);
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  RETURN jsonb_build_object('log', to_jsonb(v_log), 'pointsEarned', v_pts, 'user', to_jsonb(v_profile));
END;
$$;

CREATE OR REPLACE FUNCTION public.checkin_habit(
  p_pillar text,
  p_checked_items text[] DEFAULT NULL,
  p_value numeric DEFAULT NULL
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

  PERFORM private.ensure_today_logs(v_uid, current_date);
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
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

-- 4. Complete GDPR Art. 17 cleanup + counter decrements before profile deletion
CREATE OR REPLACE FUNCTION private.cleanup_before_profile_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.email IS NOT NULL AND btrim(OLD.email) <> '' THEN
    DELETE FROM public.waitlist_signups WHERE lower(email) = lower(btrim(OLD.email));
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

REVOKE ALL ON FUNCTION private.cleanup_before_profile_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_cleanup_before_profile_delete ON public.profiles;
CREATE TRIGGER trg_cleanup_before_profile_delete
  BEFORE DELETE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION private.cleanup_before_profile_delete();

-- 5. Deterministic row locking & mutual-loop prevention in apply_referral_code()
CREATE OR REPLACE FUNCTION public.apply_referral_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text;
  v_referrer_id uuid;
  v_caller public.profiles;
  v_referrer public.profiles;
  v_bonus integer := 75;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  v_code := upper(regexp_replace(COALESCE(p_code, ''), '\s+', '', 'g'));
  IF v_code = '' THEN
    RAISE EXCEPTION 'REFERRAL_CODE_NOT_FOUND';
  END IF;

  SELECT id INTO v_referrer_id FROM public.profiles WHERE referral_code = v_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'REFERRAL_CODE_NOT_FOUND: No student profile found with that referral code.';
  END IF;

  IF v_referrer_id = v_uid THEN
    RAISE EXCEPTION 'SELF_REFERRAL_NOT_ALLOWED: You cannot apply your own referral code.';
  END IF;

  -- Lock both profile rows deterministically in ascending UUID order to avoid AB-BA deadlocks
  PERFORM 1 FROM public.profiles WHERE id IN (v_uid, v_referrer_id) ORDER BY id ASC FOR UPDATE;

  SELECT * INTO v_caller FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  SELECT * INTO v_referrer FROM public.profiles WHERE id = v_referrer_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'REFERRAL_CODE_NOT_FOUND'; END IF;

  IF v_caller.referred_by IS NOT NULL THEN
    RAISE EXCEPTION 'REFERRAL_ALREADY_CLAIMED: You have already applied a friend referral code.';
  END IF;

  IF v_referrer.referred_by = v_uid THEN
    RAISE EXCEPTION 'MUTUAL_REFERRAL_NOT_ALLOWED: Mutual referral loops are not allowed.';
  END IF;

  UPDATE public.profiles
  SET referred_by = v_referrer.id
  WHERE id = v_uid;

  PERFORM private.award_points(
    v_uid,
    v_bonus,
    'referral_bonus',
    v_referrer.referral_code,
    'Referral welcome bonus from ' || v_referrer.display_name
  );

  PERFORM private.award_points(
    v_referrer.id,
    v_bonus,
    'referral_bonus',
    v_caller.id::text,
    'Friend referral bonus: ' || v_caller.display_name
  );

  SELECT * INTO v_caller FROM public.profiles WHERE id = v_uid;

  RETURN jsonb_build_object(
    'bonusAwarded', v_bonus,
    'referrerName', v_referrer.display_name,
    'user', to_jsonb(v_caller)
  );
END;
$$;

-- 6. Count only actually redeemed vouchers in get_community_impact()
CREATE OR REPLACE FUNCTION public.get_community_impact()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_fresh integer;
  v_donated integer;
  v_users integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT COUNT(*)::integer INTO v_fresh
  FROM public.vouchers v
  JOIN public.rewards r ON r.id = v.reward_id
  WHERE r.category = 'fresh_food' AND v.status = 'redeemed';

  SELECT COALESCE(SUM(ABS(delta)), 0)::integer INTO v_donated
  FROM public.points_ledger
  WHERE type = 'charity_donation';

  SELECT COUNT(*)::integer INTO v_users FROM public.profiles;

  RETURN jsonb_build_object(
    'freshFoodVouchersRedeemed', v_fresh,
    'totalPointsDonated', v_donated,
    'estimatedCharityEur', ROUND((v_donated * 0.01)::numeric, 2),
    'activeParticipants', v_users
  );
END;
$$;

-- 7. Fix participant/member counters and challenge bounds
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
  IF v_profile.club_id IS DISTINCT FROM p_club_id THEN
    IF v_profile.club_id IS NOT NULL THEN
      UPDATE public.running_clubs SET member_count = GREATEST(0, member_count - 1) WHERE id = v_profile.club_id;
    END IF;
    UPDATE public.running_clubs SET member_count = member_count + 1 WHERE id = p_club_id;
    UPDATE public.profiles SET club_id = p_club_id WHERE id = v_uid RETURNING * INTO v_profile;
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
  IF char_length(v_name) < 2 OR char_length(v_city) < 2 OR char_length(v_inst) < 2 OR char_length(v_desc) < 2 THEN
    RAISE EXCEPTION 'INVALID_CLUB_INPUT: Club name, city, institution, and description are required.';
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
  IF char_length(v_title) < 2 OR char_length(v_goal) < 2 THEN
    RAISE EXCEPTION 'INVALID_CHALLENGE_INPUT: Challenge title and goal description are required.';
  END IF;
  IF p_pillar NOT IN ('movement', 'nutrition', 'sleep', 'screen_time') THEN
    RAISE EXCEPTION 'INVALID_PILLAR';
  END IF;
  IF p_bonus_points IS NULL OR p_bonus_points < 10 OR p_bonus_points > 1000 THEN
    RAISE EXCEPTION 'INVALID_BONUS_POINTS: Bonus points must be between 10 and 1000.';
  END IF;
  IF p_budget_eur IS NULL OR p_budget_eur < 0 OR p_budget_eur > 1000000 THEN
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

-- Re-verify function execution privileges
REVOKE ALL ON FUNCTION public.partner_claim_demo_partner(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_claim_demo_partner(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.complete_onboarding(text[], jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_onboarding(text[], jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.sync_habit(text, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_habit(text, numeric, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.checkin_habit(text, text[], numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.checkin_habit(text, text[], numeric) TO authenticated;

REVOKE ALL ON FUNCTION public.apply_referral_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_referral_code(text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_community_impact() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_community_impact() TO authenticated;

REVOKE ALL ON FUNCTION public.join_running_club(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_running_club(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.create_running_club(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_running_club(text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_create_challenge(uuid, text, text, text, integer, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_create_challenge(uuid, text, text, text, integer, numeric) TO authenticated;
