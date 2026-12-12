-- Internal helpers in private schema (not exposed via Data API)
CREATE OR REPLACE FUNCTION private.award_points(
  p_user_id uuid,
  p_delta integer,
  p_type text,
  p_reference_id text,
  p_description text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_balance integer;
BEGIN
  UPDATE public.profiles
  SET points_balance = points_balance + p_delta
  WHERE id = p_user_id
  RETURNING points_balance INTO v_balance;

  IF v_balance IS NULL THEN
    RAISE EXCEPTION 'USER_NOT_FOUND';
  END IF;

  INSERT INTO public.points_ledger (user_id, delta, type, reference_id, description)
  VALUES (p_user_id, p_delta, p_type, p_reference_id, p_description);

  RETURN v_balance;
END;
$$;

CREATE OR REPLACE FUNCTION private.record_daily_completion(p_user_id uuid, p_date date)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_streak integer;
  v_longest integer;
  v_last date;
  v_next_streak integer;
BEGIN
  SELECT streak_count, longest_streak, last_completed_date
  INTO v_streak, v_longest, v_last
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND OR v_last = p_date THEN
    RETURN;
  END IF;

  IF v_last IS NOT NULL AND (p_date - v_last) = 1 THEN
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
    PERFORM private.award_points(
      p_user_id,
      50,
      'streak_bonus',
      'streak-' || v_next_streak::text,
      v_next_streak::text || '-day streak milestone bonus'
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.ensure_today_logs(p_user_id uuid, p_today date)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pillars text[];
  v_targets jsonb;
  v_pillar text;
  v_unit text;
  v_target numeric(10, 2);
BEGIN
  SELECT selected_pillars, pillar_targets
  INTO v_pillars, v_targets
  FROM public.profiles
  WHERE id = p_user_id;

  IF v_pillars IS NULL THEN
    RETURN;
  END IF;

  FOREACH v_pillar IN ARRAY v_pillars LOOP
    v_unit := CASE v_pillar
      WHEN 'movement' THEN 'steps'
      WHEN 'nutrition' THEN 'checks'
      WHEN 'sleep' THEN 'hrs'
      ELSE 'min'
    END;

    v_target := COALESCE((v_targets ->> v_pillar)::numeric, CASE v_pillar
      WHEN 'movement' THEN 8000
      WHEN 'nutrition' THEN 3
      WHEN 'sleep' THEN 7.5
      ELSE 180
    END);

    INSERT INTO public.daily_habit_logs (user_id, log_date, pillar, target_value, unit)
    VALUES (p_user_id, p_today, v_pillar, v_target, v_unit)
    ON CONFLICT (user_id, log_date, pillar) DO NOTHING;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION private.increment_club_score(p_club_id uuid, p_steps_delta integer, p_points_delta integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_battle record;
  v_boost integer;
BEGIN
  IF p_club_id IS NULL OR (p_steps_delta <= 0 AND p_points_delta <= 0) THEN
    RETURN;
  END IF;

  UPDATE public.running_clubs
  SET weekly_steps = weekly_steps + GREATEST(0, p_steps_delta),
      weekly_points = weekly_points + GREATEST(0, p_points_delta)
  WHERE id = p_club_id;

  v_boost := CASE WHEN p_steps_delta > 0 THEN p_steps_delta ELSE p_points_delta * 10 END;

  FOR v_battle IN
    SELECT id, club_a_id, club_b_id
    FROM public.weekly_battles
    WHERE status = 'active' AND (club_a_id = p_club_id OR club_b_id = p_club_id)
  LOOP
    IF v_battle.club_a_id = p_club_id THEN
      UPDATE public.weekly_battles SET club_a_score = club_a_score + v_boost WHERE id = v_battle.id;
    ELSE
      UPDATE public.weekly_battles SET club_b_score = club_b_score + v_boost WHERE id = v_battle.id;
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION private.award_points(uuid, integer, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.record_daily_completion(uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.ensure_today_logs(uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.increment_club_score(uuid, integer, integer) FROM PUBLIC, anon, authenticated;

-- 1. Complete onboarding (>=2 pillars + idempotent +150 welcome bonus)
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

-- 2. Get today's habit logs (ensures rows exist)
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
  PERFORM private.ensure_today_logs(v_uid, current_date);

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  SELECT COALESCE(jsonb_agg(l ORDER BY l.pillar), '[]'::jsonb)
  INTO v_logs
  FROM public.daily_habit_logs l
  WHERE l.user_id = v_uid
    AND l.log_date = current_date
    AND l.pillar = ANY(v_profile.selected_pillars);

  RETURN jsonb_build_object('user', to_jsonb(v_profile), 'logs', v_logs);
END;
$$;

-- 3. Sync habit (movement, sleep, screen_time)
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

  PERFORM private.ensure_today_logs(v_uid, current_date);
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  SELECT * INTO v_log FROM public.daily_habit_logs
  WHERE user_id = v_uid AND log_date = current_date AND pillar = p_pillar
  FOR UPDATE;

  IF NOT FOUND OR NOT (p_pillar = ANY(v_profile.selected_pillars)) THEN
    RAISE EXCEPTION 'PILLAR_NOT_ACTIVE';
  END IF;

  v_prev_val := v_log.current_value;
  v_next_val := CASE WHEN p_mode = 'increment' THEN v_prev_val + p_value ELSE p_value END;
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

-- 4. Check-in habit (nutrition fresh-food checkboxes, sleep, screen_time)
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
  v_next_val numeric(10, 2);
  v_prev_val numeric(10, 2);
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
    v_next_val := COALESCE(p_value, v_log.target_value);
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

-- 5. Update selected pillars (>= 2 required)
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

  UPDATE public.profiles SET selected_pillars = v_clean WHERE id = v_uid;
  PERFORM private.ensure_today_logs(v_uid, current_date);
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  RETURN v_profile;
END;
$$;

-- 6. Use streak freeze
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

-- 7. Set subscription tier
CREATE OR REPLACE FUNCTION public.set_subscription_tier(p_tier text)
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
  IF p_tier NOT IN ('free', 'premium_monthly', 'premium_yearly') THEN
    RAISE EXCEPTION 'INVALID_TIER';
  END IF;

  UPDATE public.profiles
  SET tier = p_tier,
      ad_free = (p_tier <> 'free'),
      streak_freezes_remaining = CASE WHEN p_tier = 'free' THEN 1 ELSE 3 END
  WHERE id = v_uid
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;

-- 8. Join running club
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
      UPDATE public.running_clubs SET member_count = GREATEST(1, member_count - 1) WHERE id = v_profile.club_id;
    END IF;
    UPDATE public.running_clubs SET member_count = member_count + 1 WHERE id = p_club_id;
    UPDATE public.profiles SET club_id = p_club_id WHERE id = v_uid RETURNING * INTO v_profile;
  END IF;

  RETURN v_profile;
END;
$$;

-- 9. Create running club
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
  v_profile public.profiles;
  v_club public.running_clubs;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;

  IF v_profile.club_id IS NOT NULL THEN
    UPDATE public.running_clubs SET member_count = GREATEST(1, member_count - 1) WHERE id = v_profile.club_id;
  END IF;

  INSERT INTO public.running_clubs (name, city, institution, description, member_count)
  VALUES (btrim(p_name), btrim(p_city), btrim(p_institution), btrim(p_description), 1)
  RETURNING * INTO v_club;

  UPDATE public.profiles SET club_id = v_club.id WHERE id = v_uid RETURNING * INTO v_profile;
  RETURN jsonb_build_object('club', to_jsonb(v_club), 'user', to_jsonb(v_profile));
END;
$$;

-- 10. Toggle event RSVP
CREATE OR REPLACE FUNCTION public.toggle_event_rsvp(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rsvped boolean;
  v_evt record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.club_events WHERE id = p_event_id) THEN
    RAISE EXCEPTION 'EVENT_NOT_FOUND';
  END IF;

  IF EXISTS (SELECT 1 FROM public.club_event_rsvps WHERE event_id = p_event_id AND user_id = v_uid) THEN
    DELETE FROM public.club_event_rsvps WHERE event_id = p_event_id AND user_id = v_uid;
    UPDATE public.club_events SET rsvp_count = GREATEST(0, rsvp_count - 1) WHERE id = p_event_id;
    v_rsvped := false;
  ELSE
    INSERT INTO public.club_event_rsvps (event_id, user_id) VALUES (p_event_id, v_uid);
    UPDATE public.club_events SET rsvp_count = rsvp_count + 1 WHERE id = p_event_id;
    v_rsvped := true;
  END IF;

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

-- 11. Redeem reward or donate points
CREATE OR REPLACE FUNCTION public.redeem_reward(p_reward_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_reward record;
  v_is_donation boolean;
  v_prefix text;
  v_code text;
  v_qr text;
  v_expires timestamptz;
  v_voucher public.vouchers;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT r.*, p.name AS partner_name INTO v_reward
  FROM public.rewards r
  JOIN public.partners p ON p.id = r.partner_id
  WHERE r.id = p_reward_id AND r.active = true
  FOR UPDATE OF r;

  IF NOT FOUND THEN RAISE EXCEPTION 'REWARD_NOT_FOUND'; END IF;
  IF v_reward.stock_remaining <= 0 THEN RAISE EXCEPTION 'OUT_OF_STOCK'; END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF v_profile.points_balance < v_reward.points_cost THEN
    RAISE EXCEPTION 'INSUFFICIENT_POINTS: Need % pts (current balance: % pts)', v_reward.points_cost, v_profile.points_balance;
  END IF;

  v_is_donation := (v_reward.category = 'donation');

  PERFORM private.award_points(
    v_uid,
    -v_reward.points_cost,
    CASE WHEN v_is_donation THEN 'charity_donation' ELSE 'voucher_redemption' END,
    v_reward.id::text,
    CASE WHEN v_is_donation
      THEN 'Donated ' || v_reward.title || ' (' || v_reward.partner_name || ')'
      ELSE 'Redeemed ' || v_reward.title || ' (' || v_reward.partner_name || ')'
    END
  );

  UPDATE public.rewards SET stock_remaining = stock_remaining - 1 WHERE id = v_reward.id;

  IF NOT v_is_donation THEN
    v_prefix := CASE v_reward.category
      WHEN 'fresh_food' THEN 'FRSH'
      WHEN 'drugstore' THEN 'CARE'
      WHEN 'sports_wellness' THEN 'SPRT'
      ELSE 'DEAL'
    END;
    v_code := 'GETIT-' || v_prefix || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    v_expires := now() + make_interval(hours => GREATEST(1, v_reward.expiry_hours));
    v_qr := jsonb_build_object(
      'app', 'getit!',
      'code', v_code,
      'rewardId', v_reward.id,
      'partner', v_reward.partner_name
    )::text;

    INSERT INTO public.vouchers (user_id, reward_id, code, qr_payload, status, expires_at)
    VALUES (v_uid, v_reward.id, v_code, v_qr, 'active', v_expires)
    RETURNING * INTO v_voucher;
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;

  RETURN jsonb_build_object(
    'donated', v_is_donation,
    'user', to_jsonb(v_profile),
    'voucher', CASE WHEN v_voucher.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_voucher.id,
      'userId', v_voucher.user_id,
      'rewardId', v_voucher.reward_id,
      'rewardTitle', v_reward.title,
      'partnerName', v_reward.partner_name,
      'discountLabel', v_reward.discount_label,
      'category', v_reward.category,
      'code', v_voucher.code,
      'qrPayload', v_voucher.qr_payload,
      'status', v_voucher.status,
      'expiresAt', v_voucher.expires_at,
      'redeemedAt', v_voucher.redeemed_at,
      'commissionRecordedEur', v_voucher.commission_recorded_eur,
      'createdAt', v_voucher.created_at
    ) END
  );
END;
$$;

-- 12. Community Social Impact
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
  WHERE r.category = 'fresh_food';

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

-- 13. GDPR Data Portability Export (Art. 15 & Art. 20)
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
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  SELECT COALESCE(jsonb_agg(l), '[]'::jsonb) INTO v_logs FROM public.daily_habit_logs l WHERE l.user_id = v_uid;
  SELECT COALESCE(jsonb_agg(p), '[]'::jsonb) INTO v_ledger FROM public.points_ledger p WHERE p.user_id = v_uid;
  SELECT COALESCE(jsonb_agg(v), '[]'::jsonb) INTO v_vouchers FROM public.vouchers v WHERE v.user_id = v_uid;

  RETURN jsonb_build_object(
    'exportedAt', now(),
    'euStorageRegion', v_profile.eu_region,
    'gdprArticle', 'Art. 15 & Art. 20 GDPR Data Portability Export',
    'profile', to_jsonb(v_profile),
    'habitLogs', v_logs,
    'pointsLedger', v_ledger,
    'vouchers', v_vouchers
  );
END;
$$;

-- 14. Partner: Register new business organization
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
  v_partner public.partners;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF p_category NOT IN ('supermarket', 'drugstore', 'sports_wellness', 'charity', 'b2b_sponsor') THEN
    RAISE EXCEPTION 'INVALID_PARTNER_CATEGORY';
  END IF;

  INSERT INTO public.partners (name, category, commission_eur_per_redemption)
  VALUES (btrim(p_name), p_category, GREATEST(0, p_commission))
  RETURNING * INTO v_partner;

  INSERT INTO public.partner_members (partner_id, user_id, member_role)
  VALUES (v_partner.id, v_uid, 'owner')
  ON CONFLICT (partner_id, user_id) DO NOTHING;

  UPDATE public.profiles SET role = 'partner' WHERE id = v_uid AND role = 'user';
  RETURN v_partner;
END;
$$;

-- 15. Partner: Claim access to a seeded demo German retail partner for portal testing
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

  INSERT INTO public.partner_members (partner_id, user_id, member_role)
  VALUES (p_partner_id, v_uid, 'owner')
  ON CONFLICT (partner_id, user_id) DO NOTHING;

  UPDATE public.profiles SET role = 'partner' WHERE id = v_uid AND role = 'user';
  RETURN v_partner;
END;
$$;

-- 16. Partner Dashboard (scoped to caller's partner_members orgs)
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

  UPDATE public.vouchers SET status = 'expired'
  WHERE status = 'active' AND expires_at <= now();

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

-- 17. Partner: Create offer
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
  v_partner public.partners;
  v_reward public.rewards;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.partner_members WHERE partner_id = p_partner_id AND user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS';
  END IF;

  SELECT * INTO v_partner FROM public.partners WHERE id = p_partner_id;

  INSERT INTO public.rewards (partner_id, title, description, category, points_cost, discount_label, expiry_hours, stock_remaining, active, is_sponsored)
  VALUES (p_partner_id, btrim(p_title), btrim(p_description), p_category, p_points_cost, btrim(p_discount_label), p_expiry_hours, 100, true, true)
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

-- 18. Partner: Toggle offer active status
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

-- 19. Partner: Create sponsored challenge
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
  v_partner public.partners;
  v_chal public.sponsored_challenges;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.partner_members WHERE partner_id = p_partner_id AND user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS';
  END IF;

  SELECT * INTO v_partner FROM public.partners WHERE id = p_partner_id;

  INSERT INTO public.sponsored_challenges (partner_id, title, pillar, goal_description, bonus_points, budget_eur, participants_count, active)
  VALUES (p_partner_id, btrim(p_title), p_pillar, btrim(p_goal_description), p_bonus_points, p_budget_eur, 1, true)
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

-- 20. Partner: Validate voucher code (or scanned QR JSON)
CREATE OR REPLACE FUNCTION public.partner_validate_voucher(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_raw text := btrim(p_code);
  v_code text;
  v_row record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  IF left(v_raw, 1) = '{' THEN
    BEGIN
      v_code := upper(btrim(v_raw::jsonb ->> 'code'));
    EXCEPTION WHEN OTHERS THEN
      v_code := upper(v_raw);
    END;
  ELSE
    v_code := upper(v_raw);
  END IF;

  UPDATE public.vouchers SET status = 'expired'
  WHERE code = v_code AND status = 'active' AND expires_at <= now();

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
    RAISE EXCEPTION 'FORBIDDEN_PARTNER_ACCESS: This voucher belongs to %.', v_row.partner_name;
  END IF;

  RETURN jsonb_build_object(
    'valid', (v_row.status = 'active'),
    'reason', CASE WHEN v_row.status = 'active' THEN NULL ELSE 'Voucher is ' || v_row.status END,
    'voucher', jsonb_build_object(
      'id', v_row.id,
      'userId', v_row.user_id,
      'rewardId', v_row.reward_id,
      'rewardTitle', v_row.reward_title,
      'partnerName', v_row.partner_name,
      'discountLabel', v_row.discount_label,
      'category', v_row.category,
      'code', v_row.code,
      'qrPayload', v_row.qr_payload,
      'status', v_row.status,
      'expiresAt', v_row.expires_at,
      'redeemedAt', v_row.redeemed_at,
      'commissionRecordedEur', v_row.commission_recorded_eur,
      'createdAt', v_row.created_at
    )
  );
END;
$$;

-- 21. Partner: Redeem voucher & record commission
CREATE OR REPLACE FUNCTION public.partner_redeem_voucher(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := upper(btrim(p_code));
  v_row record;
  v_commission numeric(10, 2);
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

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
    UPDATE public.vouchers SET status = 'expired' WHERE id = v_row.id;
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
      'userId', v_row.user_id,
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

-- Restrict RPC execution to authenticated users only
REVOKE ALL ON FUNCTION public.complete_onboarding(text[], jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_onboarding(text[], jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.get_today_habits() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_today_habits() TO authenticated;

REVOKE ALL ON FUNCTION public.sync_habit(text, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_habit(text, numeric, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.checkin_habit(text, text[], numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.checkin_habit(text, text[], numeric) TO authenticated;

REVOKE ALL ON FUNCTION public.update_selected_pillars(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_selected_pillars(text[]) TO authenticated;

REVOKE ALL ON FUNCTION public.use_streak_freeze() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.use_streak_freeze() TO authenticated;

REVOKE ALL ON FUNCTION public.set_subscription_tier(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_subscription_tier(text) TO authenticated;

REVOKE ALL ON FUNCTION public.join_running_club(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_running_club(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.create_running_club(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_running_club(text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.toggle_event_rsvp(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_event_rsvp(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.redeem_reward(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_reward(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.get_community_impact() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_community_impact() TO authenticated;

REVOKE ALL ON FUNCTION public.export_gdpr_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.export_gdpr_data() TO authenticated;

REVOKE ALL ON FUNCTION public.partner_register_business(text, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_register_business(text, text, numeric) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_claim_demo_partner(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_claim_demo_partner(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_get_dashboard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_get_dashboard() TO authenticated;

REVOKE ALL ON FUNCTION public.partner_create_offer(uuid, text, text, text, integer, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_create_offer(uuid, text, text, text, integer, text, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_toggle_offer(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_toggle_offer(uuid, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_create_challenge(uuid, text, text, text, integer, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_create_challenge(uuid, text, text, text, integer, numeric) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_validate_voucher(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_validate_voucher(text) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_redeem_voucher(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_redeem_voucher(text) TO authenticated;
