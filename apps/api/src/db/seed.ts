import crypto from 'node:crypto';
import { DEFAULT_PILLAR_TARGETS, EU_STORAGE_REGION } from '@getit/shared';
import { DbClient } from './client';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function seedDatabase(db: DbClient): void {
  const existingPartners = db.get<{ count: number }>('SELECT COUNT(*) as count FROM partners');
  if (existingPartners && existingPartners.count > 0) {
    return;
  }

  const now = new Date();
  const isoNow = now.toISOString();
  const today = isoNow.slice(0, 10);
  const yesterday = new Date(now.getTime() - 24 * 3600 * 1000).toISOString().slice(0, 10);
  const nextWeek = new Date(now.getTime() + 5 * 24 * 3600 * 1000).toISOString();
  const tomorrow = new Date(now.getTime() + 24 * 3600 * 1000).toISOString();
  const inThreeDays = new Date(now.getTime() + 72 * 3600 * 1000).toISOString();

  db.transaction(() => {
    // 1. Running Clubs (German universities & schools)
    const clubs = [
      {
        id: 'club-lmu',
        name: 'LMU Campus Runners',
        city: 'Munich',
        institution: 'LMU München',
        description: 'Student running crew meeting twice a week at Englischer Garten.',
        weekly_steps: 428500,
        weekly_points: 1840,
        member_count: 42,
      },
      {
        id: 'club-tum',
        name: 'TUM Track & Trail',
        city: 'Munich',
        institution: 'TU München',
        description: '5km tempo runs & Olympiapark hill sprints for students 16+.',
        weekly_steps: 412900,
        weekly_points: 1790,
        member_count: 39,
      },
      {
        id: 'club-fu',
        name: 'Berlin Spree Pacers',
        city: 'Berlin',
        institution: 'FU Berlin',
        description: 'Relaxed pace groups along the Spree with fresh smoothie stops.',
        weekly_steps: 365200,
        weekly_points: 1520,
        member_count: 34,
      },
      {
        id: 'club-gym',
        name: 'Max-Planck Oberstufe Run',
        city: 'Munich',
        institution: 'Max-Planck-Gymnasium',
        description: 'After-school 3km community jog for 16+ pupils.',
        weekly_steps: 248000,
        weekly_points: 1110,
        member_count: 26,
      },
    ];

    for (const c of clubs) {
      db.run(
        `INSERT INTO running_clubs (id, name, city, institution, description, weekly_steps, weekly_points, member_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [c.id, c.name, c.city, c.institution, c.description, c.weekly_steps, c.weekly_points, c.member_count]
      );
    }

    // 2. Club Events
    const events = [
      {
        id: 'evt-1',
        club_id: 'club-lmu',
        title: 'Englischer Garten Sunset 5K + Fresh Fruit Bar',
        date_time: tomorrow,
        location: 'Monopteros Gate, Munich',
        sponsor_name: 'FrischeMarkt Regional',
        rsvp_count: 19,
      },
      {
        id: 'evt-2',
        club_id: 'club-tum',
        title: 'Olympiapark Recovery Jog',
        date_time: inThreeDays,
        location: 'Coubertinplatz, Munich',
        sponsor_name: 'Decathlon Campus',
        rsvp_count: 14,
      },
      {
        id: 'evt-3',
        club_id: 'club-fu',
        title: 'Tiergarten Digital-Detox Walk & Run',
        date_time: inThreeDays,
        location: 'Siegessäule North, Berlin',
        sponsor_name: null,
        rsvp_count: 12,
      },
    ];

    for (const e of events) {
      db.run(
        `INSERT INTO club_events (id, club_id, title, date_time, location, sponsor_name, rsvp_count)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [e.id, e.club_id, e.title, e.date_time, e.location, e.sponsor_name, e.rsvp_count]
      );
    }

    // 3. Weekly Club-vs-Club Battle
    db.run(
      `INSERT INTO weekly_battles (id, week_label, club_a_id, club_b_id, club_a_score, club_b_score, ends_at, reward_points, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['battle-w50', 'Week 50 • Munich Derby', 'club-lmu', 'club-tum', 428500, 412900, nextWeek, 200, 'active']
    );

    // 4. Retail, Charity & B2B Partners
    const partners = [
      { id: 'ptr-supermarket', name: 'FrischeMarkt Regional', category: 'supermarket', commission: 1.5, b2b: 'none' },
      { id: 'ptr-delivery', name: 'Picnic & FreshBox DE', category: 'supermarket', commission: 5.0, b2b: 'none' },
      { id: 'ptr-drugstore', name: 'VitaCare Drogerie', category: 'drugstore', commission: 1.8, b2b: 'none' },
      { id: 'ptr-sports', name: 'Decathlon & SportClub', category: 'sports_wellness', commission: 4.0, b2b: 'none' },
      { id: 'ptr-charity', name: 'Tafel Jugendhilfe e.V.', category: 'charity', commission: 0, b2b: 'none' },
      { id: 'ptr-school', name: 'Bavaria Campus Network (B2B)', category: 'b2b_sponsor', commission: 0, b2b: 'school' },
    ];

    for (const p of partners) {
      db.run(
        `INSERT INTO partners (id, name, category, commission_eur_per_redemption, b2b_license_type)
         VALUES (?, ?, ?, ?, ?)`,
        [p.id, p.name, p.category, p.commission, p.b2b]
      );
    }

    // 5. Rewards Catalog
    const rewards = [
      {
        id: 'rew-fruit-20',
        partner_id: 'ptr-supermarket',
        title: '20% off Fresh Fruit & Vegetables',
        description: 'Valid on all unpackaged fruit, berries, and seasonal vegetables in-store.',
        category: 'fresh_food',
        points_cost: 300,
        discount_label: '20% OFF',
        expiry_hours: 48,
        stock: 250,
        sponsored: 1,
      },
      {
        id: 'rew-picnic-5',
        partner_id: 'ptr-delivery',
        title: '€5 Fresh Basket Voucher',
        description: 'Redeem on fresh produce & whole-grain essentials with zero delivery fee.',
        category: 'fresh_food',
        points_cost: 550,
        discount_label: '€5.00 OFF',
        expiry_hours: 72,
        stock: 120,
        sponsored: 1,
      },
      {
        id: 'rew-drugstore-15',
        partner_id: 'ptr-drugstore',
        title: '15% off Everyday Care & Vitamins',
        description: 'Applies to natural skincare, oral care, and wellness teas.',
        category: 'drugstore',
        points_cost: 350,
        discount_label: '15% OFF',
        expiry_hours: 48,
        stock: 180,
        sponsored: 0,
      },
      {
        id: 'rew-sports-10',
        partner_id: 'ptr-sports',
        title: '€10 Running & Fitness Gear Deal',
        description: 'Minimum €40 basket on running shoes, mats, or reusable bottles.',
        category: 'sports_wellness',
        points_cost: 800,
        discount_label: '€10.00 OFF',
        expiry_hours: 96,
        stock: 90,
        sponsored: 1,
      },
      {
        id: 'rew-donate-meal',
        partner_id: 'ptr-charity',
        title: 'Donate 1 Fresh Youth Meal',
        description: 'Convert 200 points into a fresh produce package for local youth food banks.',
        category: 'donation',
        points_cost: 200,
        discount_label: 'SOCIAL IMPACT',
        expiry_hours: 0,
        stock: 9999,
        sponsored: 0,
      },
      {
        id: 'rew-donate-tree',
        partner_id: 'ptr-charity',
        title: 'Plant Urban Campus Trees',
        description: 'Support shaded running paths and green schoolyards across Germany.',
        category: 'donation',
        points_cost: 400,
        discount_label: 'ECO DONATION',
        expiry_hours: 0,
        stock: 9999,
        sponsored: 0,
      },
    ];

    for (const r of rewards) {
      db.run(
        `INSERT INTO rewards (id, partner_id, title, description, category, points_cost, discount_label, expiry_hours, stock_remaining, active, is_sponsored)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        [r.id, r.partner_id, r.title, r.description, r.category, r.points_cost, r.discount_label, r.expiry_hours, r.stock, r.sponsored]
      );
    }

    // 6. Sponsored Challenges
    db.run(
      `INSERT INTO sponsored_challenges (id, partner_id, title, pillar, goal_description, bonus_points, budget_eur, participants_count, active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        'chal-fresh-week',
        'ptr-supermarket',
        'Fresh Harvest 5-Day Streak',
        'nutrition',
        'Complete 3 fresh-food check-ins today to unlock bonus points & fresh fruit deals.',
        75,
        2500,
        312,
      ]
    );
    db.run(
      `INSERT INTO sponsored_challenges (id, partner_id, title, pillar, goal_description, bonus_points, budget_eur, participants_count, active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        'chal-campus-8k',
        'ptr-sports',
        'Campus 8,000 Steps Sprint',
        'movement',
        'Hit 8,000 steps today via HealthKit or Health Connect to boost your Running Club.',
        100,
        4000,
        488,
      ]
    );

    // 7. Demo User (Laura, 18 - matches business plan target persona)
    const demoUserId = 'user-demo-laura';
    const lauraPasswordHash = hashPassword('getit2026');
    db.run(
      `INSERT INTO users (
        id, email, password_hash, display_name, date_of_birth, age_verified_16_plus,
        gdpr_consent_at, eu_region, role, health_permissions_json, selected_pillars_json,
        pillar_targets_json, onboarding_completed, tier, ad_free, streak_count,
        longest_streak, streak_freezes_remaining, last_completed_date, points_balance, club_id, created_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, 'user', ?, ?, ?, 1, 'free', 0, 5, 9, 1, ?, 1240, 'club-lmu', ?)`,
      [
        demoUserId,
        'laura@getit.de',
        lauraPasswordHash,
        'Laura M.',
        '2008-05-14',
        isoNow,
        EU_STORAGE_REGION,
        JSON.stringify({ movement: true, nutrition: true, sleep: true, screen_time: true }),
        JSON.stringify(['movement', 'nutrition', 'sleep', 'screen_time']),
        JSON.stringify(DEFAULT_PILLAR_TARGETS),
        yesterday,
        isoNow,
      ]
    );

    // 7b. Demo Partner User
    const demoPartnerUserId = 'user-demo-partner';
    const partnerPasswordHash = hashPassword('partner2026');
    db.run(
      `INSERT INTO users (
        id, email, password_hash, display_name, date_of_birth, age_verified_16_plus,
        gdpr_consent_at, eu_region, role, health_permissions_json, selected_pillars_json,
        pillar_targets_json, onboarding_completed, tier, ad_free, streak_count,
        longest_streak, streak_freezes_remaining, last_completed_date, points_balance, club_id, created_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, 'partner', ?, ?, ?, 1, 'free', 0, 0, 0, 1, NULL, 0, NULL, ?)`,
      [
        demoPartnerUserId,
        'partner@getit.de',
        partnerPasswordHash,
        'FrischeMarkt Partner',
        '1990-03-10',
        isoNow,
        EU_STORAGE_REGION,
        JSON.stringify({ movement: false, nutrition: false, sleep: false, screen_time: false }),
        JSON.stringify(['movement', 'nutrition']),
        JSON.stringify(DEFAULT_PILLAR_TARGETS),
        isoNow,
      ]
    );

    for (const p of partners) {
      db.run(
        `INSERT OR IGNORE INTO partner_members (partner_id, user_id, member_role) VALUES (?, ?, 'owner')`,
        [p.id, demoPartnerUserId]
      );
    }

    // Initial habit logs for Laura today
    const demoLogs = [
      { id: 'log-demo-mov', pillar: 'movement', target: 8000, current: 5400, maxSteps: 5400, unit: 'steps', source: 'mock_healthkit', completed: 0, pts: 0, items: '[]' },
      { id: 'log-demo-nut', pillar: 'nutrition', target: 3, current: 2, maxSteps: 0, unit: 'checks', source: 'manual', completed: 0, pts: 0, items: JSON.stringify(['fresh_fruit', 'hydration']) },
      { id: 'log-demo-slp', pillar: 'sleep', target: 7.5, current: 7.5, maxSteps: 0, unit: 'hrs', source: 'mock_healthkit', completed: 1, pts: 40, items: '[]' },
      { id: 'log-demo-scr', pillar: 'screen_time', target: 180, current: 145, maxSteps: 0, unit: 'min', source: 'mock_healthkit', completed: 0, pts: 0, items: '[]' },
    ];

    for (const l of demoLogs) {
      db.run(
        `INSERT INTO daily_habit_logs (id, user_id, date, pillar, target_value, current_value, unit, source, completed, points_awarded, max_steps_credited, checked_items_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [l.id, demoUserId, today, l.pillar, l.target, l.current, l.unit, l.source, l.completed, l.pts, l.maxSteps, l.items, isoNow]
      );
    }

    // Initial points ledger for Laura
    const ledgerEntries = [
      { id: 'led-1', delta: 150, type: 'welcome_bonus', ref: null, desc: 'Early waitlist & onboarding bonus' },
      { id: 'led-2', delta: 50, type: 'habit_completion', ref: 'movement', desc: 'Daily Movement goal completed (8,000 steps)' },
      { id: 'led-3', delta: 40, type: 'habit_completion', ref: 'sleep', desc: 'Sleep target reached (7.5 hrs)' },
      { id: 'led-4', delta: 1200, type: 'battle_reward', ref: 'club-lmu', desc: 'Previous campus running challenge & streak rewards' },
      { id: 'led-5', delta: -200, type: 'charity_donation', ref: 'rew-donate-meal', desc: 'Donated 1 Fresh Youth Meal to Tafel Jugendhilfe e.V.' },
    ];
    for (const le of ledgerEntries) {
      db.run(
        `INSERT INTO points_ledger (id, user_id, delta, type, reference_id, description, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [le.id, demoUserId, le.delta, le.type, le.ref, le.desc, isoNow]
      );
    }

    // One active sample voucher for Laura so Wallet & Partner Validator work immediately
    const voucherExpires = new Date(now.getTime() + 36 * 3600 * 1000).toISOString();
    db.run(
      `INSERT INTO vouchers (id, user_id, reward_id, code, qr_payload, status, expires_at, redeemed_at, commission_recorded_eur, created_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?, NULL, 0, ?)`,
      [
        'vch-demo-1',
        demoUserId,
        'rew-fruit-20',
        'GETIT-FRSH-2026',
        JSON.stringify({ app: 'getit!', code: 'GETIT-FRSH-2026', rewardId: 'rew-fruit-20', partner: 'FrischeMarkt Regional' }),
        voucherExpires,
        isoNow,
      ]
    );
  });
}
