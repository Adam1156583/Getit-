# getit! — Habit-to-Reward Mobile App & Partner Platform (MVP)

> **"Get your life together. And get rewarded."**

**getit!** is a mobile-first habit-tracking and gamified loyalty MVP designed for students and young adults (**16+**) in Germany and the EU. It connects daily healthy habits (**Movement**, **Nutrition** without calorie counting, **Sleep**, and **Screen Time**) with real-world discounts on fresh food, drugstore essentials, sports gear, and charitable donations.

---

## Architecture Overview

```text
gettit/
├── packages/shared   # TypeScript domain models, 16+ GDPR rules, points/streak logic, EN/DE i18n
├── apps/api          # Node.js + Express + TypeScript + sql.js (SQLite, EU-GDPR schema)
└── apps/mobile       # React Native (Expo Router) + TypeScript + NativeWind (Web, iOS, Android)
```

### Key Implemented Features

1. **EU-GDPR 16+ Onboarding & Privacy Controls (`Art. 8 / 15 / 17 / 20`)**
   - Strict **16+ age gate** on registration, explicit EU data-processing consent (`eu-central-1`), granular per-pillar health permissions, full **JSON Data Export**, and **Right to Erasure** account deletion.
   - Users must select **at least 2 of 4 habit pillars** to receive **+150 Welcome Points**.
2. **4-Pillar Habit Dashboard & Health Provider Abstraction**
   - **Movement (`Bewegung`)**: Daily step targets backed by `IHealthDataProvider` (`MockHealthProvider` simulator + `AppleHealthKitProvider` & `GoogleHealthConnectProvider` adapter stubs).
   - **Nutrition (`Ernährung`)**: Daily fresh-food check-ins with **explicitly zero calorie counting**.
   - **Sleep (`Schlaf`)**: Nightly sleep target check-ins & simulated health sync.
   - **Screen Time (`Handyzeit`)**: Digital-detox cap tracker benchmarked against Germany's ~4h/day youth average.
3. **Points Ledger, Daily Streaks, Freemium & Running Clubs**
   - Immutable points ledger, automatic daily streak increments, 7-day milestone bonuses, and **Streak Freezes**.
   - **Free vs. Premium (`€2.99/mo` or `€24.99/yr`)**: identical features across monthly/annual plans — disables the dashboard ad banner and grants 3 monthly streak freezes.
   - **Running Clubs & Weekly Battles**: university/school clubs, joint run RSVPs, and live club-vs-club step battles updated automatically when users sync steps.
4. **Rewards Marketplace, QR Vouchers & Partner / B2B Portal**
   - Filterable categories: **Fresh Food & Supermarkets**, **Drugstores**, **Sports & Wellness**, and **Charitable Donations** (with live community social-impact metrics).
   - Redeeming points generates a unique **alphanumeric voucher code** + **scannable QR code** + **live countdown timer**.
   - **Partner / B2B Mock Portal**: validate voucher codes, click **Mark as Redeemed** to record partner commission (`€`), create new live coupon offers, launch sponsored challenges, and inspect B2B school/employer licensing metrics.
   - **Bilingual EN / DE**: Instant in-app English ↔ German toggle.

---

## Quick Start

### Prerequisites
- **Node.js LTS** (v20+ / v26+) and **npm**

### 1. Install Dependencies & Build Shared Package

```bash
npm install
npm run build:shared
```

### 2. Start the Backend API (`http://localhost:4000`)

```bash
npm run dev:api
```

### 3. Start the Mobile & Web Preview (`http://localhost:8081`)

In a second terminal:

```bash
npm run dev:web
```

Or launch Expo DevTools for iOS / Android (Expo Go):

```bash
npm run dev:mobile
```

---

## Demo Account

Use the **1-Click Demo Login (Laura, 18)** button on the Welcome screen, or sign in manually with:

- **Email:** `laura@getit.de`
- **Password:** `getit2026`

Sample active voucher ready to test in the **Partner** validator tab: `GETIT-FRSH-2026`.

---

## Verification & Tests

```bash
npm run typecheck
npm test
```

---

## Pushing to GitHub

1. Create an empty **Private** repository on GitHub (without README or `.gitignore`).
2. Link and push:

```bash
git branch -M main
git remote add origin https://github.com/<your-username>/getit-app.git
git push -u origin main
```
