-- Phase 7: Deep Bug Fixes across Live Supabase RPCs
-- 1. use_streak_freeze(): block wasting a freeze if today is already completed or protected
-- 2. set_subscription_tier(): close infinite free streak-freeze reset exploit (idempotent on same tier, cap at 1 on cancel, preserve between premium plans)
-- 3. toggle_event_rsvp(): lock club_events row & recount rsvps accurately under concurrency
-- 4. create_running_club(), partner_register_business(), partner_create_offer(), partner_create_challenge(): enforce trimmed length & positive numeric bounds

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

CREATE OR REPLACE FUNCTION public.set_subscription_tier(p_tier text)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles;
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

  IF p_tier = 'free' THEN
    v_next_freezes := LEAST(v_profile.streak_freezes_remaining, 1);
  ELSIF v_profile.tier = 'free' THEN
    v_next_freezes := GREATEST(v_profile.streak_freezes_remaining, 3);
  ELSE
    -- Switching between premium_monthly and premium_yearly preserves existing freeze balance
    v_next_freezes := v_profile.streak_freezes_remaining;
  END IF;

  UPDATE public.profiles
  SET tier = p_tier,
      ad_free = (p_tier <> 'free'),
      streak_freezes_remaining = v_next_freezes
  WHERE id = v_uid
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;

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

  PERFORM 1 FROM public.club_events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'EVENT_NOT_FOUND';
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

  SELECT e.*, c.name AS club_name INTO v_evt
  FROM public.club_events e
  JOIN public.running_clubs c ON c.id = e.club_id
  WHERE e.id = p_event_id;

  RETURN jsonb_build_object(
    'id', v_evt.id,
    'clubId', v_evt.club_id,
    'clubName', v_evt.club_name,
    'title', v_evt.title,
    'dateTime', v_evt.date_time,
    'location', v_evt.location,
    'sponsorName', v_evt.sponsor_name,
    'rsvpCount', v_evt.rsvp_count,
    'userRsvped', v_rsvped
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
  IF char_length(v_name) < 2 OR char_length(v_city) < 2 OR char_length(v_inst) < 2 OR char_length(v_desc) < 2 THEN
    RAISE EXCEPTION 'INVALID_CLUB_INPUT: Club name, city, institution, and description are required.';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  IF v_profile.club_id IS NOT NULL THEN
    UPDATE public.running_clubs SET member_count = GREATEST(1, member_count - 1) WHERE id = v_profile.club_id;
  END IF;

  INSERT INTO public.running_clubs (name, city, institution, description, member_count)
  VALUES (v_name, v_city, v_inst, v_desc, 1)
  RETURNING * INTO v_club;

  UPDATE public.profiles SET club_id = v_club.id WHERE id = v_uid RETURNING * INTO v_profile;
  RETURN jsonb_build_object('club', to_jsonb(v_club), 'user', to_jsonb(v_profile));
END;
$$;

CREATE OR REPLACE FUNCTION public.partner_register_business(
  p_name text,
  p_category text,
  p_commission numeric DEFAULT 1.50
)
RETURNS public.partners
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := btrim(COALESCE(p_name, ''));
  v_partner public.partners;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF char_length(v_name) < 2 THEN
    RAISE EXCEPTION 'INVALID_PARTNER_NAME: Business name must be at least 2 characters.';
  END IF;
  IF p_category NOT IN ('supermarket', 'drugstore', 'sports_wellness', 'charity', 'b2b_sponsor') THEN
    RAISE EXCEPTION 'INVALID_PARTNER_CATEGORY';
  END IF;

  INSERT INTO public.partners (name, category, commission_eur_per_redemption)
  VALUES (v_name, p_category, GREATEST(0, COALESCE(p_commission, 1.50)))
  RETURNING * INTO v_partner;

  INSERT INTO public.partner_members (partner_id, user_id, member_role)
  VALUES (v_partner.id, v_uid, 'owner')
  ON CONFLICT (partner_id, user_id) DO NOTHING;

  UPDATE public.profiles SET role = 'partner' WHERE id = v_uid AND role = 'user';
  RETURN v_partner;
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
  v_title text := btrim(COALESCE(p_title, ''));
  v_desc text := btrim(COALESCE(p_description, ''));
  v_discount text := btrim(COALESCE(p_discount_label, ''));
  v_partner public.partners;
  v_reward public.rewards;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.partner_members WHERE partner_id = p_partner_id AND user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS';
  END IF;
  IF char_length(v_title) < 2 OR char_length(v_desc) < 2 OR char_length(v_discount) < 2 THEN
    RAISE EXCEPTION 'INVALID_OFFER_INPUT: Title, description, and discount label are required.';
  END IF;
  IF COALESCE(p_points_cost, 0) < 50 THEN
    RAISE EXCEPTION 'INVALID_POINTS_COST: Points cost must be at least 50.';
  END IF;
  IF p_category NOT IN ('fresh_food', 'drugstore', 'sports_wellness', 'donation') THEN
    RAISE EXCEPTION 'INVALID_OFFER_CATEGORY';
  END IF;

  SELECT * INTO v_partner FROM public.partners WHERE id = p_partner_id;

  INSERT INTO public.rewards (partner_id, title, description, category, points_cost, discount_label, expiry_hours, stock_remaining, active, is_sponsored)
  VALUES (p_partner_id, v_title, v_desc, p_category, p_points_cost, v_discount, GREATEST(1, COALESCE(p_expiry_hours, 48)), 100, true, true)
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
  IF COALESCE(p_bonus_points, 0) < 10 THEN
    RAISE EXCEPTION 'INVALID_BONUS_POINTS: Bonus points must be at least 10.';
  END IF;
  IF COALESCE(p_budget_eur, -1) < 0 THEN
    RAISE EXCEPTION 'INVALID_BUDGET_EUR: Budget cannot be negative.';
  END IF;

  SELECT * INTO v_partner FROM public.partners WHERE id = p_partner_id;

  INSERT INTO public.sponsored_challenges (partner_id, title, pillar, goal_description, bonus_points, budget_eur, participants_count, active)
  VALUES (p_partner_id, v_title, p_pillar, v_goal, p_bonus_points, p_budget_eur, 1, true)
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

REVOKE ALL ON FUNCTION public.use_streak_freeze() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.use_streak_freeze() TO authenticated;

REVOKE ALL ON FUNCTION public.set_subscription_tier(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_subscription_tier(text) TO authenticated;

REVOKE ALL ON FUNCTION public.toggle_event_rsvp(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_event_rsvp(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.create_running_club(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_running_club(text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_register_business(text, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_register_business(text, text, numeric) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_create_offer(uuid, text, text, text, integer, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_create_offer(uuid, text, text, text, integer, text, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_create_challenge(uuid, text, text, text, integer, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_create_challenge(uuid, text, text, text, integer, numeric) TO authenticated;
