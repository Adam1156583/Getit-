# getit! Production Go-Live & Deployment Checklist

This guide summarizes the steps to launch **getit!** (*"Get your life together. And get rewarded."*) into production across the EU (Germany-first).

---

## 1. Mandatory Pre-Launch Legal Replacements (§ 5 DDG & § 18 MStV)

Before exposing the public web apps or App Store builds to real consumers, replace the placeholder corporate details in [`packages/shared/src/legal.ts`](packages/shared/src/legal.ts) (both `en.impressum` and `de.impressum`):

- Legal entity name (`getit! UG (haftungsbeschränkt)`), registered Munich street address (no P.O. Box), and Managing Director name.
- Register court (`Amtsgericht München`), `HRB` number, and VAT ID (`§ 27a UStG`).
- Live monitored rapid-contact email (`hello@getit.de`), phone line (`§ 5 Abs. 1 Nr. 2 DDG`), and privacy contact (`privacy@getit.de`).

Rebuild the shared package after editing:

```bash
npm run build:shared
```

---

## 2. Supabase Production Configuration (`zhfxoktchfrbjszkkngq`, `eu-west-1`)

### Edge Function Secrets
Set the following secrets in Supabase Dashboard → **Edge Functions → Secrets** (or `supabase secrets set`):

- `RESEND_API_KEY`: API key from your Resend domain (for § 7 UWG waitlist Double Opt-In emails via [`waitlist-send-doi`](supabase/functions/waitlist-send-doi/index.ts)).
- `PUBLIC_LANDING_URL`: Live landing origin (e.g. `https://getit.de`) used inside Double Opt-In confirmation links (`/?confirm_waitlist=<uuid>`).
- `REVENUECAT_WEBHOOK_SECRET`: Long random Bearer secret shared with RevenueCat Webhooks (for [`revenuecat-webhook`](supabase/functions/revenuecat-webhook/index.ts)).

### RevenueCat Billing Webhook
Configure RevenueCat Project → **Integrations → Webhooks**:
- **URL:** `https://zhfxoktchfrbjszkkngq.supabase.co/functions/v1/revenuecat-webhook`
- **Authorization Header:** `Bearer <REVENUECAT_WEBHOOK_SECRET>`

### Auth Redirect URLs
In Supabase Dashboard → **Authentication → URL Configuration**:
- **Site URL:** `https://app.getit.de` (or your mobile web origin)
- **Additional Redirect URLs:**
  - `https://app.getit.de/**`
  - `https://partner.getit.de/**`
  - `https://getit.de/**`
  - `getit://*`

### Scheduled Background Jobs (`pg_cron`)
Phase 10 registers two automatic schedules on Postgres:
- `getit-settle-weekly-battles` (`5 0 * * *` UTC): settles expired weekly club battles, awards `+200 pts` (`battle_reward`) to winning club members, resets `weekly_steps`, and creates the next weekly battle.
- `getit-monthly-freeze-reset` (`0 0 1 * *` UTC): resets monthly streak freezes (`1` Free, `3` Premium).

### Promoting the First Operator Admin
Promote your operator account in Supabase SQL Editor (`role` is protected from client tampering by trigger):

```sql
UPDATE public.profiles
SET role = 'admin'
WHERE email = 'founder@getit.de';
```

Once signed in to `partner-web`, the **Admin Operations Panel** automatically appears with B2B pilot leads, waitlist DOI stats, and manual battle settlement controls.

---

## 3. Web Apps on Vercel (`apps/landing` & `apps/partner-web`)

Create two Vercel projects pointing to the same GitHub repository:

1. **Public Waitlist Landing Page (`apps/landing`)**
   - **Root Directory:** `.` (monorepo root) or `apps/landing` with custom build:
     - Build Command: `npm run build:shared && npm run build:landing`
     - Output Directory: `apps/landing/dist`
   - **Env Vars:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`
   - Security headers (HSTS, `X-Frame-Options`, `Permissions-Policy`, CSP) are already defined in `apps/landing/vercel.json`.

2. **Retail & B2B Partner Portal (`apps/partner-web`)**
   - Build Command: `npm run build:shared && npm run build:partner`
   - Output Directory: `apps/partner-web/dist`
   - **Env Vars:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`

---

## 4. Native iOS & Android Releases (`apps/mobile`)

1. Configure EAS CLI (`npm install -g eas-cli && eas login`).
2. Add native environment secrets (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_REVENUECAT_IOS_KEY`, `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`).
3. Swap `AppleHealthKitProvider` / `GoogleHealthConnectProvider` stubs in [`apps/mobile/src/providers/HealthDataProvider.ts`](apps/mobile/src/providers/HealthDataProvider.ts) to native SDK calls when ready for TestFlight / Play Internal Testing.
4. Build and submit:

```bash
cd apps/mobile
eas build --platform all --profile production
eas submit --platform all --profile production
```
