export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  date_of_birth TEXT NOT NULL,
  age_verified_16_plus INTEGER NOT NULL DEFAULT 1,
  gdpr_consent_at TEXT NOT NULL,
  eu_region TEXT NOT NULL DEFAULT 'eu-west-1',
  role TEXT NOT NULL DEFAULT 'user',
  health_permissions_json TEXT NOT NULL,
  selected_pillars_json TEXT NOT NULL,
  pillar_targets_json TEXT NOT NULL,
  onboarding_completed INTEGER NOT NULL DEFAULT 0,
  tier TEXT NOT NULL DEFAULT 'free',
  ad_free INTEGER NOT NULL DEFAULT 0,
  streak_count INTEGER NOT NULL DEFAULT 0,
  longest_streak INTEGER NOT NULL DEFAULT 0,
  streak_freezes_remaining INTEGER NOT NULL DEFAULT 1,
  last_completed_date TEXT,
  last_freeze_date TEXT,
  freezes_used_this_month INTEGER NOT NULL DEFAULT 0,
  freezes_month TEXT,
  points_balance INTEGER NOT NULL DEFAULT 0,
  club_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_habit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  date TEXT NOT NULL,
  pillar TEXT NOT NULL,
  target_value REAL NOT NULL,
  current_value REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  completed INTEGER NOT NULL DEFAULT 0,
  points_awarded INTEGER NOT NULL DEFAULT 0,
  max_steps_credited INTEGER NOT NULL DEFAULT 0,
  checked_items_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, date, pillar),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS points_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  delta INTEGER NOT NULL,
  type TEXT NOT NULL,
  reference_id TEXT,
  description TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS running_clubs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  institution TEXT NOT NULL,
  description TEXT NOT NULL,
  weekly_steps INTEGER NOT NULL DEFAULT 0,
  weekly_points INTEGER NOT NULL DEFAULT 0,
  member_count INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS club_events (
  id TEXT PRIMARY KEY,
  club_id TEXT NOT NULL,
  title TEXT NOT NULL,
  date_time TEXT NOT NULL,
  location TEXT NOT NULL,
  sponsor_name TEXT,
  rsvp_count INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (club_id) REFERENCES running_clubs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS club_event_rsvps (
  event_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (event_id, user_id),
  FOREIGN KEY (event_id) REFERENCES club_events(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS weekly_battles (
  id TEXT PRIMARY KEY,
  week_label TEXT NOT NULL,
  club_a_id TEXT NOT NULL,
  club_b_id TEXT NOT NULL,
  club_a_score INTEGER NOT NULL DEFAULT 0,
  club_b_score INTEGER NOT NULL DEFAULT 0,
  ends_at TEXT NOT NULL,
  reward_points INTEGER NOT NULL DEFAULT 150,
  status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS partners (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  commission_eur_per_redemption REAL NOT NULL DEFAULT 0,
  b2b_license_type TEXT NOT NULL DEFAULT 'none'
);

CREATE TABLE IF NOT EXISTS partner_members (
  partner_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  member_role TEXT NOT NULL DEFAULT 'owner',
  PRIMARY KEY (partner_id, user_id),
  FOREIGN KEY (partner_id) REFERENCES partners(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS rewards (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  points_cost INTEGER NOT NULL,
  discount_label TEXT NOT NULL,
  expiry_hours INTEGER NOT NULL DEFAULT 48,
  stock_remaining INTEGER NOT NULL DEFAULT 100,
  active INTEGER NOT NULL DEFAULT 1,
  is_sponsored INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (partner_id) REFERENCES partners(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS vouchers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  reward_id TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  qr_payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  expires_at TEXT NOT NULL,
  redeemed_at TEXT,
  commission_recorded_eur REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (reward_id) REFERENCES rewards(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sponsored_challenges (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  pillar TEXT NOT NULL,
  goal_description TEXT NOT NULL,
  bonus_points INTEGER NOT NULL,
  budget_eur REAL NOT NULL,
  participants_count INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (partner_id) REFERENCES partners(id) ON DELETE CASCADE
);
`;
