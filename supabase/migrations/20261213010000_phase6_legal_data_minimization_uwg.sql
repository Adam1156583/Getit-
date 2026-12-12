-- Phase 6: Deep DE/EU Legal Hardening
-- 1. § 5 Abs. 1 UWG: Remove inflated +120 offset from get_waitlist_count() (honest exact count only)
-- 2. GDPR Art. 7(3) & Art. 17 + § 7 UWG: Self-service anti-enumeration waitlist unsubscribe RPC
-- 3. GDPR Art. 5(1)(c) Data Minimization: Remove consumer userId UUID from partner voucher RPCs

-- 1. Honest exact waitlist count (§ 5 Abs. 1 UWG)
CREATE OR REPLACE FUNCTION public.get_waitlist_count()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COUNT(*)::integer FROM public.waitlist_signups;
$$;

REVOKE ALL ON FUNCTION public.get_waitlist_count() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_waitlist_count() TO anon, authenticated;

-- 2. Self-service waitlist withdrawal / erasure (GDPR Art. 7(3), Art. 17 & § 7 UWG)
CREATE OR REPLACE FUNCTION public.unsubscribe_waitlist(p_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email text := lower(btrim(COALESCE(p_email, '')));
BEGIN
  IF v_email <> '' THEN
    DELETE FROM public.waitlist_signups WHERE lower(email) = v_email;
  END IF;
  -- Anti-enumeration: always return generic confirmation without revealing registration status
  RETURN jsonb_build_object('processed', true);
END;
$$;

REVOKE ALL ON FUNCTION public.unsubscribe_waitlist(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unsubscribe_waitlist(text) TO anon, authenticated;

-- 3. Redact consumer userId from partner_validate_voucher (GDPR Art. 5(1)(c) Data Minimization)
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
      'userId', NULL,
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

-- 4. Redact consumer userId from partner_redeem_voucher (GDPR Art. 5(1)(c) Data Minimization)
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
      'userId', NULL,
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

REVOKE ALL ON FUNCTION public.partner_validate_voucher(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_validate_voucher(text) TO authenticated;

REVOKE ALL ON FUNCTION public.partner_redeem_voucher(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_redeem_voucher(text) TO authenticated;
