-- Phase 5: EU GDPR & German Legal Compliance Audit Trail
-- 1. Art. 7(1) Proof of Consent (consent_version, health_data_consent_at, terms_accepted_at)
-- 2. § 7 UWG Waitlist Double Opt-In & consent_version columns
-- 3. Complete Art. 15 & Art. 20 export_gdpr_data() covering ALL user tables
-- 4. Art. 16 Right to Rectification RPC (update_display_name)
-- 5. Art. 7(3) Right to Withdraw Health Consent RPC (revoke_all_health_consents)

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS consent_version text NOT NULL DEFAULT '2026-12-v1',
  ADD COLUMN IF NOT EXISTS health_data_consent_at timestamptz,
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.waitlist_signups
  ADD COLUMN IF NOT EXISTS consent_version text NOT NULL DEFAULT '2026-12-v1',
  ADD COLUMN IF NOT EXISTS double_opt_in_required boolean NOT NULL DEFAULT true;

-- Protect consent audit fields from direct client tampering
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
    THEN
      RAISE EXCEPTION 'Direct modification of server-managed profile fields is not allowed';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Record explicit Art. 9(2)(a) health-data consent timestamp & consent version on signup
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
  v_consent_version text;
  v_health_consent_at timestamptz;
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
    '{"movement":false,"nutrition":false,"sleep":false,"screen_time":false}'::jsonb
  );

  v_consent_version := COALESCE(
    NULLIF(btrim(COALESCE(NEW.raw_user_meta_data ->> 'consent_version', '')), ''),
    '2026-12-v1'
  );

  IF COALESCE((NEW.raw_user_meta_data ->> 'health_data_consent_accepted')::boolean, false) IS TRUE THEN
    v_health_consent_at := now();
  ELSE
    v_health_consent_at := NULL;
  END IF;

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

-- Complete Art. 15 & Art. 20 GDPR Data Portability Export (all personal tables + consent audit)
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
    'partnerMemberships', v_partners
  );
END;
$$;

-- Art. 16 GDPR Right to Rectification: update display name cleanly
CREATE OR REPLACE FUNCTION public.update_display_name(p_display_name text)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text := btrim(COALESCE(p_display_name, ''));
  v_profile public.profiles;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF char_length(v_clean) < 2 OR char_length(v_clean) > 60 THEN
    RAISE EXCEPTION 'INVALID_DISPLAY_NAME: Display name must be between 2 and 60 characters.';
  END IF;

  UPDATE public.profiles
  SET display_name = v_clean
  WHERE id = v_uid
  RETURNING * INTO v_profile;

  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;
  RETURN v_profile;
END;
$$;

-- Art. 7(3) GDPR Right to Withdraw Health-Data Consent with immediate effect
CREATE OR REPLACE FUNCTION public.revoke_all_health_consents()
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

  UPDATE public.profiles
  SET health_permissions = '{"movement":false,"nutrition":false,"sleep":false,"screen_time":false}'::jsonb,
      health_data_consent_at = NULL
  WHERE id = v_uid
  RETURNING * INTO v_profile;

  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;
  RETURN v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.export_gdpr_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.export_gdpr_data() TO authenticated;

REVOKE ALL ON FUNCTION public.update_display_name(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_display_name(text) TO authenticated;

REVOKE ALL ON FUNCTION public.revoke_all_health_consents() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_all_health_consents() TO authenticated;
