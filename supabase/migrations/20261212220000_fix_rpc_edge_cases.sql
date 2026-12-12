-- Harden RPC edge cases:
-- 1. Extract QR JSON code payloads consistently in both partner_validate_voucher and partner_redeem_voucher
-- 2. Clamp negative inputs to 0 in sync_habit
-- 3. Validate bounds & re-evaluate today's habit completion + award points in update_habit_preferences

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

  IF left(v_raw, 1) = '{' THEN
    BEGIN
      v_code := COALESCE(NULLIF(upper(btrim(v_raw::jsonb ->> 'code')), ''), upper(v_raw));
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
  v_next_val := GREATEST(0, CASE WHEN p_mode = 'increment' THEN v_prev_val + p_value ELSE p_value END);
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
  v_movement numeric;
  v_nutrition numeric;
  v_sleep numeric;
  v_screen_time numeric;
  v_pillar text;
  v_log public.daily_habit_logs;
  v_new_target numeric(10, 2);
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
  SET selected_pillars = v_clean,
      pillar_targets = v_merged_targets
  WHERE id = v_uid;

  PERFORM private.ensure_today_logs(v_uid, current_date);

  FOREACH v_pillar IN ARRAY v_clean LOOP
    SELECT * INTO v_log
    FROM public.daily_habit_logs
    WHERE user_id = v_uid AND log_date = current_date AND pillar = v_pillar
    FOR UPDATE;

    IF FOUND THEN
      v_new_target := COALESCE((v_merged_targets ->> v_pillar)::numeric, v_log.target_value);
      v_now_completed := CASE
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

REVOKE ALL ON FUNCTION public.partner_validate_voucher(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_validate_voucher(text) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_redeem_voucher(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_redeem_voucher(text) TO authenticated;

REVOKE ALL ON FUNCTION public.sync_habit(text, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_habit(text, numeric, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_habit_preferences(text[], jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_habit_preferences(text[], jsonb) TO authenticated;
