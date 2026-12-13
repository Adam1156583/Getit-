-- Phase 10: Automated Weekly Battle Settlement & Monthly Freeze Reset (pg_cron),
-- Waitlist § 7 UWG Double Opt-In confirmation, Partner Staff Invites, and Admin Overview

-- 1. Enable pg_cron for automated scheduled jobs
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

-- 2. Automated Weekly Battle Settlement + Reset + Next Battle Spawn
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
    UPDATE public.running_clubs
    SET weekly_steps = 0,
        weekly_points = 0;

    IF NOT EXISTS (SELECT 1 FROM public.weekly_battles WHERE status = 'active') THEN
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
        v_week_label := 'Week ' || to_char(now(), 'IW') || ' • Club Battle';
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

-- 3. Monthly Streak Freeze Reset (Free: 1, Premium: 3)
CREATE OR REPLACE FUNCTION private.reset_monthly_streak_freezes()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated integer := 0;
BEGIN
  UPDATE public.profiles
  SET streak_freezes_remaining = CASE WHEN tier = 'free' THEN 1 ELSE 3 END;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION private.settle_expired_weekly_battles() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.reset_monthly_streak_freezes() FROM PUBLIC, anon, authenticated;

-- Idempotently schedule pg_cron jobs
DO $$
DECLARE
  v_jobid bigint;
BEGIN
  FOR v_jobid IN
    SELECT jobid FROM cron.job
    WHERE jobname IN ('getit-settle-weekly-battles', 'getit-monthly-freeze-reset')
  LOOP
    PERFORM cron.unschedule(v_jobid);
  END LOOP;

  PERFORM cron.schedule(
    'getit-settle-weekly-battles',
    '5 0 * * *',
    $cron$SELECT private.settle_expired_weekly_battles();$cron$
  );

  PERFORM cron.schedule(
    'getit-monthly-freeze-reset',
    '0 0 1 * *',
    $cron$SELECT private.reset_monthly_streak_freezes();$cron$
  );
END;
$$;

-- 4. Waitlist § 7 UWG Double Opt-In columns & confirmation RPC
ALTER TABLE public.waitlist_signups
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS confirmation_token uuid NOT NULL DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX IF NOT EXISTS waitlist_signups_confirmation_token_idx
  ON public.waitlist_signups (confirmation_token);

CREATE OR REPLACE FUNCTION public.confirm_waitlist_doi(p_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row record;
BEGIN
  IF p_token IS NULL THEN
    RETURN jsonb_build_object('confirmed', false);
  END IF;

  UPDATE public.waitlist_signups
  SET confirmed_at = COALESCE(confirmed_at, now())
  WHERE confirmation_token = p_token
  RETURNING city, confirmed_at INTO v_row;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('confirmed', false);
  END IF;

  RETURN jsonb_build_object(
    'confirmed', true,
    'city', v_row.city,
    'confirmedAt', v_row.confirmed_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_waitlist_doi(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirm_waitlist_doi(uuid) TO anon, authenticated;

-- 5. Partner Staff Invite Codes (RPC-only)
CREATE TABLE IF NOT EXISTS public.partner_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.partners(id) ON DELETE CASCADE,
  invite_code text NOT NULL UNIQUE DEFAULT ('PARTNER-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  used_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partner_invites_partner_id_idx ON public.partner_invites (partner_id);

ALTER TABLE public.partner_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.partner_invites FROM PUBLIC, anon, authenticated;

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

  INSERT INTO public.partner_invites (partner_id, created_by)
  VALUES (p_partner_id, v_uid)
  RETURNING * INTO v_invite;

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

  INSERT INTO public.partner_members (partner_id, user_id, member_role)
  VALUES (v_invite.partner_id, v_uid, 'staff')
  ON CONFLICT (partner_id, user_id) DO NOTHING;

  UPDATE public.profiles SET role = 'partner' WHERE id = v_uid AND role = 'user';

  UPDATE public.partner_invites
  SET used_by = v_uid,
      used_at = now()
  WHERE id = v_invite.id;

  SELECT * INTO v_partner FROM public.partners WHERE id = v_invite.partner_id;
  RETURN v_partner;
END;
$$;

REVOKE ALL ON FUNCTION public.partner_create_invite(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_create_invite(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_accept_invite(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_accept_invite(text) TO authenticated;

-- 6. Admin Operations Overview & Manual Battle Settlement Trigger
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
  FROM public.weekly_battles wb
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

CREATE OR REPLACE FUNCTION public.admin_trigger_battle_settlement()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_settled integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  IF v_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_ONLY';
  END IF;

  v_settled := private.settle_expired_weekly_battles();
  RETURN jsonb_build_object('settledCount', v_settled);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_overview() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_trigger_battle_settlement() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_trigger_battle_settlement() TO authenticated;
