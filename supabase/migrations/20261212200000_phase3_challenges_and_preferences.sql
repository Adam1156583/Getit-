-- 1. Sponsored Challenge Participations (links consumer users to B2B/brand challenges)
CREATE TABLE IF NOT EXISTS public.challenge_participations (
  challenge_id uuid NOT NULL REFERENCES public.sponsored_challenges(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  completed boolean NOT NULL DEFAULT false,
  completed_at timestamptz,
  PRIMARY KEY (challenge_id, user_id)
);

CREATE INDEX IF NOT EXISTS challenge_participations_user_id_idx
  ON public.challenge_participations (user_id);

ALTER TABLE public.challenge_participations ENABLE ROW LEVEL SECURITY;

CREATE POLICY challenge_participations_select_own ON public.challenge_participations
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 2. Get active sponsored challenges with caller's join/completion/eligibility state
CREATE OR REPLACE FUNCTION public.get_active_challenges()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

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
    'active', c.active,
    'joined', (cp.user_id IS NOT NULL),
    'completed', COALESCE(cp.completed, false),
    'eligibleToClaim', COALESCE((
      SELECT l.completed
      FROM public.daily_habit_logs l
      WHERE l.user_id = v_uid AND l.log_date = current_date AND l.pillar = c.pillar
    ), false)
  ) ORDER BY c.created_at DESC), '[]'::jsonb)
  INTO v_rows
  FROM public.sponsored_challenges c
  JOIN public.partners p ON p.id = c.partner_id
  LEFT JOIN public.challenge_participations cp
    ON cp.challenge_id = c.id AND cp.user_id = v_uid
  WHERE c.active = true;

  RETURN v_rows;
END;
$$;

-- 3. Join a sponsored challenge (idempotent)
CREATE OR REPLACE FUNCTION public.join_sponsored_challenge(p_challenge_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inserted boolean := false;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.sponsored_challenges WHERE id = p_challenge_id AND active = true
  ) THEN
    RAISE EXCEPTION 'CHALLENGE_NOT_FOUND';
  END IF;

  INSERT INTO public.challenge_participations (challenge_id, user_id)
  VALUES (p_challenge_id, v_uid)
  ON CONFLICT (challenge_id, user_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted THEN
    UPDATE public.sponsored_challenges
    SET participants_count = participants_count + 1
    WHERE id = p_challenge_id;
  END IF;

  RETURN jsonb_build_object('joined', true, 'challengeId', p_challenge_id);
END;
$$;

-- 4. Claim bonus points after completing today's matching pillar habit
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

-- 5. Update habit pillars & daily targets post-onboarding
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
  v_pillar text;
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
  v_merged_targets := COALESCE(v_profile.pillar_targets, '{}'::jsonb) || COALESCE(p_targets, '{}'::jsonb);

  UPDATE public.profiles
  SET selected_pillars = v_clean,
      pillar_targets = v_merged_targets
  WHERE id = v_uid;

  PERFORM private.ensure_today_logs(v_uid, current_date);

  FOREACH v_pillar IN ARRAY v_clean LOOP
    UPDATE public.daily_habit_logs
    SET target_value = COALESCE((v_merged_targets ->> v_pillar)::numeric, target_value)
    WHERE user_id = v_uid AND log_date = current_date AND pillar = v_pillar;
  END LOOP;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  RETURN v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.get_active_challenges() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_active_challenges() TO authenticated;

REVOKE ALL ON FUNCTION public.join_sponsored_challenge(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_sponsored_challenge(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.claim_sponsored_challenge(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_sponsored_challenge(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.update_habit_preferences(text[], jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_habit_preferences(text[], jsonb) TO authenticated;
