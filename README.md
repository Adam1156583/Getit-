# getit! — Habit-to-Reward Mobile App & Partner Platform

> **"Get your life together. And get rewarded."**

**getit!** is a production-ready EU-GDPR habit-tracking and gamified loyalty platform built for students and young adults (**16+**) in Germany and the EU. It connects daily healthy habits (**Movement**, **Nutrition** without calorie counting, **Sleep**, and **Screen Time**) with real-world partner discounts and charitable donations.

---

## Architecture Overview

```text
getit/
├── supabase/
│   ├── migrations/          # PostgreSQL schema, EU 16+ trigger, RLS policies, atomic RPCs, catalog seed
│   └── functions/           # gdpr-delete-account Edge Function (GDPR Art. 17 right to erasure)
├── packages/shared          # TypeScript domain models, 16+ GDPR rules, EN/DE i18n, Supabase DB types
├── apps/mobile              # Consumer App (Expo Router + NativeWind + Supabase Auth + EAS Build)
├── apps/partner-web         # Dedicated Partner & B2B Web Portal (Vite + React + Tailwind + QR Scanner)
└── apps/api                 # Legacy local SQLite mock API & Vitest suite from initial prototype
```

### Security & EU-GDPR Highlights
- **Supabase EU (`eu-west-1`):** PostgreSQL 17 with **Row Level Security (RLS)** enabled on all 12 tables.
- **Server-Side 16+ Age Gate (GDPR Art. 8):** Enforced both in client UX and in the database `auth.users` trigger + `CHECK` constraint.
- **Anti-Tamper Points & Streaks:** Client code cannot directly modify `points_balance`, `streak_count`, `tier`, or `role` — all mutations run inside hardened `SECURITY DEFINER` Postgres RPCs.
- **Full GDPR Data Portability & Erasure:** In-app JSON export (`Art. 15 / 20`) and cascading account deletion via the `gdpr-delete-account` Edge Function (`Art. 17`).

---

## Quick Start (Live Supabase)

### 1. Environment Variables
Both apps ship with `.env.example` templates. Copy them to `.env` (gitignored) with your Supabase Project URL and Publishable Key:

- `apps/mobile/.env`: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `apps/partner-web/.env`: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`

### 2. Install & Build Shared Types

```bash
npm install
npm run build:shared
```

### 3. Start Consumer Mobile/Web App (`http://localhost:8081`)

```bash
npm run dev:web
# Or native dev tools / EAS dev client:
npm run dev:mobile
```

### 4. Start Partner & B2B Web Portal (`http://localhost:5173`)

```bash
npm run dev:partner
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
```
