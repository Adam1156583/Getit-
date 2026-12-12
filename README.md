# getit! — Habit-to-Reward Mobile App, Partner Portal & Waitlist Platform

> **"Get your life together. And get rewarded."**

**getit!** is a production-ready EU-GDPR habit-tracking and gamified loyalty platform built for students and young adults (**16+**) in Germany and the EU. It connects daily healthy habits (**Movement**, **Nutrition** without calorie counting, **Sleep**, and **Screen Time**) with real-world partner discounts and charitable donations.

---

## Architecture Overview

```text
getit/
├── supabase/
│   ├── migrations/          # PostgreSQL schema, 16+ trigger, RLS policies, atomic RPCs, waitlist, Realtime
│   └── functions/           # gdpr-delete-account Edge Function (GDPR Art. 17 right to erasure)
├── packages/shared          # TypeScript domain models, 16+ GDPR rules, EN/DE i18n, Supabase DB types
├── apps/mobile              # Consumer App (Expo Router + NativeWind + Supabase Auth + Realtime + EAS)
├── apps/partner-web         # Partner & B2B Web Portal (Vite + React + Camera QR Scanner + CSV Export)
├── apps/landing             # Public Marketing & 16+ GDPR Waitlist Landing Page (EN/DE)
└── apps/api                 # Legacy local SQLite mock API & Vitest suite from initial prototype
```

### Security, Realtime & EU-GDPR Highlights
- **Supabase EU (`eu-west-1`):** PostgreSQL 17 with **Row Level Security (RLS)** enabled on all 13 tables (`waitlist_signups` is write-only for `anon`/`authenticated` so waitlist emails are never exposed).
- **Server-Side 16+ Age Gate (GDPR Art. 8):** Enforced both in client UX and in the database `auth.users` trigger + `CHECK` constraint.
- **Realtime Voucher Sync:** Redeeming a voucher in `apps/partner-web` updates `apps/mobile` (`app/voucher/[id].tsx`) immediately via Supabase Realtime, and newly created vouchers stream live to the Partner Portal.
- **Partner Accounting & Notifications:** Partner redemption ledger with 1-click **CSV Export**, plus daily habit reminder scheduling (`expo-notifications`) and a RevenueCat-ready subscription bridge.
- **Full GDPR Portability & Erasure:** In-app JSON export (`Art. 15 / 20`), Impressum/DSGVO legal screens, and cascading account deletion via `gdpr-delete-account` Edge Function (`Art. 17`).

---

## Quick Start (Live Supabase)

### 1. Environment Variables
Each frontend ships with a `.env.example` template. Copy them to `.env` (gitignored) with your Supabase Project URL and Publishable Key:

- `apps/mobile/.env`: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `apps/partner-web/.env`: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`
- `apps/landing/.env`: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`

### 2. Install & Build Shared Types

```bash
npm install
npm run build:shared
```

### 3. Run the Apps

```bash
# Consumer Mobile / Web App (http://localhost:8081)
npm run dev:web

# Partner & B2B Web Portal (http://localhost:5173)
npm run dev:partner

# Public Waitlist Landing Page (http://localhost:5174)
npm run dev:landing
```

---

## Building iOS & Android Binaries (Expo EAS)

`apps/mobile/eas.json` is preconfigured with `development`, `preview` (Android APK), and `production` profiles:

```bash
cd apps/mobile
npx eas build --platform android --profile preview
npx eas build --platform ios --profile production
```

---

## Verification

```bash
npm run build:shared
npm run typecheck
npm run build:partner
npm run build:landing
npm test
```
