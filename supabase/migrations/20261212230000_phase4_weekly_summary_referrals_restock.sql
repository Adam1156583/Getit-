-- Phase 4: 7-Day Consistency Tracker, Friend Referral Program (+75 pts each), and Partner Offer Restock/Edit

-- 1. Referral columns on public.profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS referral_code text DEFAULT ('GETIT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))),
  ADD COLUMN IF NOT EXISTS referred_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

UPDATE public.profiles
SET referral_code = 'GETIT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))
WHERE referral_code IS NULL;

ALTER TABLE public.profiles
  ALTER COLUMN referral_code SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_referral_code_key'
  ) THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_referral_code_key UNIQUE (referral_code);
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS profiles_referred_by_idx ON public.profiles (referred_by);

-- 2. Extend trigger guard so clients cannot directly tamper with referral_code or referred_by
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
    THEN
      RAISE EXCEPTION 'Direct modification of server-managed profile fields is not allowed';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- 3. 7-Day Weekly Habit Consistency Summary RPC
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
      'totalPillars', v_total_pillars,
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

-- 4. Apply Friend Referral Code (+75 pts to both users)
CREATE OR REPLACE FUNCTION public.apply_referral_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text;
  v_caller public.profiles;
  v_referrer public.profiles;
  v_bonus integer := 75;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT * INTO v_caller FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;
  IF v_caller.referred_by IS NOT NULL THEN
    RAISE EXCEPTION 'REFERRAL_ALREADY_CLAIMED: You have already applied a friend referral code.';
  END IF;

  v_code := upper(regexp_replace(COALESCE(p_code, ''), '\s+', '', 'g'));
  IF v_code = '' THEN
    RAISE EXCEPTION 'REFERRAL_CODE_NOT_FOUND';
  END IF;

  SELECT * INTO v_referrer FROM public.profiles WHERE referral_code = v_code FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'REFERRAL_CODE_NOT_FOUND: No student profile found with that referral code.';
  END IF;

  IF v_referrer.id = v_uid THEN
    RAISE EXCEPTION 'SELF_REFERRAL_NOT_ALLOWED: You cannot apply your own referral code.';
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

-- 5. Get caller's referral stats
CREATE OR REPLACE FUNCTION public.get_referral_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;

  SELECT COUNT(*)::integer INTO v_count
  FROM public.profiles
  WHERE referred_by = v_uid;

  RETURN jsonb_build_object(
    'referralCode', v_profile.referral_code,
    'referredBy', v_profile.referred_by,
    'referralsCount', v_count,
    'bonusPerReferral', 75
  );
END;
$$;

-- 6. Partner: Restock / Update Offer Stock, Points Cost, or Discount Label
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

  v_next_stock := v_reward.stock_remaining + COALESCE(p_stock_delta, 0);
  IF v_next_stock < 0 THEN
    RAISE EXCEPTION 'INVALID_STOCK: Stock remaining cannot be negative.';
  END IF;

  v_next_cost := COALESCE(p_points_cost, v_reward.points_cost);
  IF v_next_cost < 50 THEN
    RAISE EXCEPTION 'INVALID_POINTS_COST: Points cost must be at least 50.';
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

REVOKE ALL ON FUNCTION public.get_weekly_habit_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_weekly_habit_summary() TO authenticated;

REVOKE ALL ON FUNCTION public.apply_referral_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_referral_code(text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_referral_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_referral_stats() TO authenticated;

REVOKE ALL ON FUNCTION public.partner_update_offer(uuid, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_update_offer(uuid, integer, integer, text) TO authenticated;
