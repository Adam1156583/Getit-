-- Enable RLS on every public table
ALTER TABLE public.running_clubs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_habit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.points_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_event_rsvps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_battles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.partner_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sponsored_challenges ENABLE ROW LEVEL SECURITY;

-- Private helper for checking partner membership without exposing helper publicly
CREATE OR REPLACE FUNCTION private.is_partner_member(p_partner_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.partner_members pm
    WHERE pm.partner_id = p_partner_id
      AND pm.user_id = (SELECT auth.uid())
  );
$$;

REVOKE ALL ON FUNCTION private.is_partner_member(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_partner_member(uuid) TO authenticated;

-- Guard server-controlled columns on public.profiles from direct client updates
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
    THEN
      RAISE EXCEPTION 'Direct modification of server-managed profile fields is not allowed';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_server_fields ON public.profiles;
CREATE TRIGGER trg_guard_profile_server_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_profile_server_fields();

-- Automatically provision profile row on auth.users signup & enforce EU GDPR Art. 8 (16+ age check)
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
  v_health_perms jsonb;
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

  v_display_name := NULLIF(btrim(COALESCE(NEW.raw_user_meta_data ->> 'display_name', '')), '');
  IF v_display_name IS NULL THEN
    v_display_name := split_part(COALESCE(NEW.email, 'User'), '@', 1);
  END IF;

  v_health_perms := COALESCE(
    NEW.raw_user_meta_data -> 'health_permissions',
    '{"movement":true,"nutrition":true,"sleep":true,"screen_time":true}'::jsonb
  );

  INSERT INTO public.profiles (
    id, email, display_name, date_of_birth, age_verified_16_plus,
    gdpr_consent_at, eu_region, health_permissions
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    v_display_name,
    v_dob,
    true,
    now(),
    'eu-west-1',
    v_health_perms
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_auth_user_created ON auth.users;
CREATE TRIGGER trg_on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION private.handle_new_auth_user();

-- RLS Policies (every policy specifies TO authenticated and wraps auth.uid() in SELECT)
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = id);

CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = id)
  WITH CHECK ((SELECT auth.uid()) = id);

CREATE POLICY daily_habit_logs_select_own ON public.daily_habit_logs
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY points_ledger_select_own ON public.points_ledger
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY vouchers_select_own_or_partner ON public.vouchers
  FOR SELECT TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    OR EXISTS (
      SELECT 1 FROM public.rewards r
      WHERE r.id = reward_id AND (SELECT private.is_partner_member(r.partner_id))
    )
  );

CREATE POLICY club_event_rsvps_select_own ON public.club_event_rsvps
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY partner_members_select_own ON public.partner_members
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY running_clubs_select_auth ON public.running_clubs
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY club_events_select_auth ON public.club_events
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY weekly_battles_select_auth ON public.weekly_battles
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY partners_select_auth ON public.partners
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY rewards_select_auth ON public.rewards
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY sponsored_challenges_select_auth ON public.sponsored_challenges
  FOR SELECT TO authenticated
  USING (true);
