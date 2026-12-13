-- Phase 11: Deep Security, GDPR Art. 5/7/9 Consent Enforcement, Voucher Privacy, and RPC Bounds
-- 1. Restrict public.vouchers SELECT RLS strictly to voucher owner (Art. 5(1)(c) data minimization)
-- 2. Revoke direct UPDATE on public.profiles from authenticated; route changes through validated RPCs
-- 3. Enforce strict 24h HH:MM check constraint on profiles.daily_reminder_time
-- 4. Require terms_accepted and health_data_consent_accepted inside handle_new_auth_user()
-- 5. Enforce Art. 7(3)/9(2)(a) health_permissions check inside sync_habit() and checkin_habit()
-- 6. Collision-safe 8-hex voucher code generation + retry loop in redeem_reward()
-- 7. Upper bounds on partner_register_business, partner_create_offer, partner_update_offer

-- 1. Vouchers SELECT RLS: consumer sees own vouchers only; partners use redacted SECURITY DEFINER RPCs
DROP POLICY IF EXISTS vouchers_select_own_or_partner ON public.vouchers;
DROP POLICY IF EXISTS vouchers_select_own ON public.vouchers;
CREATE POLICY vouchers_select_own ON public.vouchers
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 2. Revoke direct table UPDATE on profiles (mutations go strictly via RPCs)
REVOKE UPDATE ON TABLE public.profiles FROM authenticated;

-- 3. Replace daily_reminder_time check constraint to accept only 00:00..23:59
DO $$
DECLARE
  v_con text;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%daily_reminder_time%'
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', v_con);
  END LOOP;
END;
$$;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_daily_reminder_time_check
  CHECK (daily_reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

-- 4. Harden handle_new_auth_user() for terms_accepted & Art. 9(2)(a) health consent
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
BEGIN
  v_dob_text := COALESCE(NEW.raw_user_meta_data ->> 'date_of_birth', '');
  IF v_dob_text !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RAISE EXCEPTION 'AGE_RESTRICTION_16_PLUS: Valid date_of_birth (YYYY-MM-DD) is required.';
  END IF;

  v_dob := v_dob_text::date;
  IF v_dob > (current_date - interval '16 years')::date THEN
    RAISE EXCEPTION 'AGE_RESTRICTION_16_PLUS: Under EU GDPR Art. 8, you must be at least 16 years old.';
  END IF;

  IF COALESCE((NEW.raw_user_meta_data ->> 'gdpr_consent_accepted')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'GDPR_CONSENT_REQUIRED: Explicit EU data-processing consent is required.';
  END IF;

  IF COALESCE((NEW.raw_user_meta_data ->> 'terms_accepted')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'TERMS_REQUIRED: Acceptance of Terms of Use is required.';
  END IF;

  v_display_name := NULLIF(btrim(COALESCE(NEW.raw_user_meta_data ->> 'display_name', '')), '');
  IF v_display_name IS NULL THEN
    v_display_name := split_part(COALESCE(NEW.email, 'User'), '@', 1);
  END IF;

  v_health_accepted := COALESCE((NEW.raw_user_meta_data ->> 'health_data_consent_accepted')::boolean, false);
  v_raw_perms := COALESCE(NEW.raw_user_meta_data -> 'health_permissions', '{}'::jsonb);

  IF v_health_accepted THEN
    v_health_perms := jsonb_build_object(
      'movement', COALESCE((v_raw_perms ->> 'movement')::boolean, false),
      'nutrition', COALESCE((v_raw_perms ->> 'nutrition')::boolean, false),
      'sleep', COALESCE((v_raw_perms ->> 'sleep')::boolean, false),
      'screen_time', COALESCE((v_raw_perms ->> 'screen_time')::boolean, false)
    );
    v_health_consent_at := now();
  ELSE
    v_health_perms := '{"movement":false,"nutrition":false,"sleep":false,"screen_time":false}'::jsonb;
    v_health_consent_at := NULL;
  END IF;

  v_consent_version := COALESCE(
    NULLIF(btrim(COALESCE(NEW.raw_user_meta_data ->> 'consent_version', '')), ''),
    '2026-12-v1'
  );

  INSERT INTO public.profiles (
    id, email, display_name, date_of_birth, age_verified_16_plus,
    gdpr_consent_at, eu_region, health_permissions,
    consent_version, health_data_consent_at, terms_accepted_at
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
    now()
  );

  RETURN NEW;
END;
$$;

-- 5. Validated RPCs for health_permissions & daily reminder settings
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

  v_clean := jsonb_build_object(
    'movement', COALESCE((p_permissions ->> 'movement')::boolean, false),
    'nutrition', COALESCE((p_permissions ->> 'nutrition')::boolean, false),
    'sleep', COALESCE((p_permissions ->> 'sleep')::boolean, false),
    'screen_time', COALESCE((p_permissions ->> 'screen_time')::boolean, false)
  );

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
    RAISE EXCEPTION 'INVALID_REMINDER_TIME: Reminder time must be in 24h HH:MM format (00:00–23:59).';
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

-- 6. Enforce Art. 9(2)(a) / Art. 7(3) permission check inside sync_habit() & checkin_habit()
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

-- 7. Collision-safe voucher code generation + retry loop in redeem_reward()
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
  v_attempts integer := 0;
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
    v_expires := now() + make_interval(hours => GREATEST(1, v_reward.expiry_hours));

    LOOP
      v_attempts := v_attempts + 1;
      v_code := 'GETIT-' || v_prefix || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
      v_qr := jsonb_build_object(
        'app', 'getit!',
        'code', v_code,
        'rewardId', v_reward.id,
        'partner', v_reward.partner_name
      )::text;

      BEGIN
        INSERT INTO public.vouchers (user_id, reward_id, code, qr_payload, status, expires_at)
        VALUES (v_uid, v_reward.id, v_code, v_qr, 'active', v_expires)
        RETURNING * INTO v_voucher;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        IF v_attempts >= 5 THEN
          RAISE;
        END IF;
      END;
    END LOOP;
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

-- 8. Upper bounds on Partner RPCs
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
  v_commission numeric := COALESCE(p_commission, 1.50);
  v_partner public.partners;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN
    RAISE EXCEPTION 'INVALID_PARTNER_NAME: Business name must be between 2 and 120 characters.';
  END IF;
  IF p_category NOT IN ('supermarket', 'drugstore', 'sports_wellness', 'charity', 'b2b_sponsor') THEN
    RAISE EXCEPTION 'INVALID_PARTNER_CATEGORY';
  END IF;
  IF v_commission < 0 OR v_commission > 500 THEN
    RAISE EXCEPTION 'INVALID_COMMISSION: Commission must be between 0 and 500 EUR.';
  END IF;

  INSERT INTO public.partners (name, category, commission_eur_per_redemption)
  VALUES (v_name, p_category, ROUND(v_commission, 2))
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
  IF char_length(v_title) < 2 OR char_length(v_desc) < 2 OR char_length(v_discount) < 2 THEN
    RAISE EXCEPTION 'INVALID_OFFER_INPUT: Title, description, and discount label are required.';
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
  p_points_cost integer DEFAULT NULL,
  p_discount_label text DEFAULT NULL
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

  v_next_discount := COALESCE(NULLIF(btrim(COALESCE(p_discount_label, '')), ''), v_reward.discount_label);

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

REVOKE ALL ON FUNCTION public.update_health_permissions(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_health_permissions(jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.update_reminder_settings(boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_reminder_settings(boolean, text) TO authenticated;

REVOKE ALL ON FUNCTION public.sync_habit(text, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_habit(text, numeric, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.checkin_habit(text, text[], numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.checkin_habit(text, text[], numeric) TO authenticated;

REVOKE ALL ON FUNCTION public.redeem_reward(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_reward(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_register_business(text, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_register_business(text, text, numeric) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_create_offer(uuid, text, text, text, integer, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_create_offer(uuid, text, text, text, integer, text, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_update_offer(uuid, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_update_offer(uuid, integer, integer, text) TO authenticated;
