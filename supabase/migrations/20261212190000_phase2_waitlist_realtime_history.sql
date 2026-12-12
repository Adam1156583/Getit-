-- 1. User daily habit reminder preferences
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS daily_reminder_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS daily_reminder_time text NOT NULL DEFAULT '19:00'
    CHECK (daily_reminder_time ~ '^\d{2}:\d{2}$');

-- 2. Public Waitlist Signups (16+ & EU-GDPR verified, write-only for anon/authenticated)
CREATE TABLE IF NOT EXISTS public.waitlist_signups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  city text NOT NULL,
  age_16_plus_confirmed boolean NOT NULL CHECK (age_16_plus_confirmed = true),
  gdpr_consent_accepted boolean NOT NULL CHECK (gdpr_consent_accepted = true),
  gdpr_consent_at timestamptz NOT NULL DEFAULT now(),
  referral_source text NOT NULL DEFAULT 'landing',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.waitlist_signups ENABLE ROW LEVEL SECURITY;

-- Allow anon & authenticated users to submit waitlist signup ONLY (no SELECT policy -> zero email exposure)
CREATE POLICY waitlist_insert_public ON public.waitlist_signups
  FOR INSERT TO anon, authenticated
  WITH CHECK (age_16_plus_confirmed = true AND gdpr_consent_accepted = true);

-- 3. Non-PII public waitlist counter RPC
CREATE OR REPLACE FUNCTION public.get_waitlist_count()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (COUNT(*)::integer + 120) FROM public.waitlist_signups;
$$;

REVOKE ALL ON FUNCTION public.get_waitlist_count() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_waitlist_count() TO anon, authenticated;

-- 4. Partner Redemption & Commission History RPC (scoped to partner_members)
CREATE OR REPLACE FUNCTION public.partner_get_redemption_history()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_partner_ids uuid[];
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT ARRAY(SELECT partner_id FROM public.partner_members WHERE user_id = v_uid) INTO v_partner_ids;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', v.id,
    'code', v.code,
    'rewardTitle', r.title,
    'partnerName', p.name,
    'discountLabel', r.discount_label,
    'redeemedAt', v.redeemed_at,
    'commissionRecordedEur', v.commission_recorded_eur
  ) ORDER BY v.redeemed_at DESC NULLS LAST), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT v.*
    FROM public.vouchers v
    JOIN public.rewards r ON r.id = v.reward_id
    WHERE v.status = 'redeemed' AND r.partner_id = ANY(v_partner_ids)
    ORDER BY v.redeemed_at DESC NULLS LAST
    LIMIT 200
  ) v
  JOIN public.rewards r ON r.id = v.reward_id
  JOIN public.partners p ON p.id = r.partner_id;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.partner_get_redemption_history() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_get_redemption_history() TO authenticated;

-- 5. Enable Supabase Realtime on public.vouchers
ALTER PUBLICATION supabase_realtime ADD TABLE public.vouchers;
