# getit! — Habit-to-Reward Mobile App & Partner Platform

> **"Get your life together. And get rewarded."**

**getit!** is a cross-platform mobile & web MVP built for students and young adults (16+) in Germany & the EU. It connects daily healthy habits (**Movement**, **Nutrition** without calorie counting, **Sleep**, and **Screen Time**) with real-world discounts on fresh food, drugstore essentials, sports deals, and charitable donations.

## Architecture

- `packages/shared` — Shared TypeScript domain models, EU GDPR 16+ age verification rules, points/streak logic, and bilingual **EN / DE** translations.
- `apps/api` — Node.js + Express + TypeScript + SQLite (`sql.js`, EU-GDPR schema) REST API.
- `apps/mobile` — React Native (Expo Router) + TypeScript + NativeWind UI running on **Web**, **iOS**, and **Android**.

## Quick Start

```bash
npm install
npm run dev:api
npm run dev:web
```
