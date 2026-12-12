CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS public.running_clubs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  city text NOT NULL,
  institution text NOT NULL,
  description text NOT NULL,
  weekly_steps integer NOT NULL DEFAULT 0,
  weekly_points integer NOT NULL DEFAULT 0,
  member_count integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  display_name text NOT NULL,
  date_of_birth date NOT NULL CHECK (date_of_birth <= current_date - interval '16 years'),
  age_verified_16_plus boolean NOT NULL DEFAULT true,
  gdpr_consent_at timestamptz NOT NULL DEFAULT now(),
  eu_region text NOT NULL DEFAULT 'eu-west-1',
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'partner', 'admin')),
  health_permissions jsonb NOT NULL DEFAULT '{"movement":true,"nutrition":true,"sleep":true,"screen_time":true}'::jsonb,
  selected_pillars text[] NOT NULL DEFAULT ARRAY['movement', 'nutrition']::text[],
  pillar_targets jsonb NOT NULL DEFAULT '{"movement":8000,"nutrition":3,"sleep":7.5,"screen_time":180}'::jsonb,
  onboarding_completed boolean NOT NULL DEFAULT false,
  tier text NOT NULL DEFAULT 'free' CHECK (tier IN ('free', 'premium_monthly', 'premium_yearly')),
  ad_free boolean NOT NULL DEFAULT false,
  streak_count integer NOT NULL DEFAULT 0,
  longest_streak integer NOT NULL DEFAULT 0,
  streak_freezes_remaining integer NOT NULL DEFAULT 1,
  last_completed_date date,
  points_balance integer NOT NULL DEFAULT 0 CHECK (points_balance >= 0),
  club_id uuid REFERENCES public.running_clubs(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.daily_habit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  log_date date NOT NULL,
  pillar text NOT NULL CHECK (pillar IN ('movement', 'nutrition', 'sleep', 'screen_time')),
  target_value numeric(10, 2) NOT NULL,
  current_value numeric(10, 2) NOT NULL DEFAULT 0,
  unit text NOT NULL,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'mock_healthkit', 'mock_health_connect', 'apple_healthkit', 'google_health_connect')),
  completed boolean NOT NULL DEFAULT false,
  points_awarded integer NOT NULL DEFAULT 0,
  checked_items text[] NOT NULL DEFAULT '{}'::text[],
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, log_date, pillar)
);

CREATE TABLE IF NOT EXISTS public.points_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  delta integer NOT NULL,
  type text NOT NULL,
  reference_id text,
  description text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.club_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES public.running_clubs(id) ON DELETE CASCADE,
  title text NOT NULL,
  date_time timestamptz NOT NULL,
  location text NOT NULL,
  sponsor_name text,
  rsvp_count integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.club_event_rsvps (
  event_id uuid NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.weekly_battles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_label text NOT NULL,
  club_a_id uuid NOT NULL REFERENCES public.running_clubs(id) ON DELETE CASCADE,
  club_b_id uuid NOT NULL REFERENCES public.running_clubs(id) ON DELETE CASCADE,
  club_a_score integer NOT NULL DEFAULT 0,
  club_b_score integer NOT NULL DEFAULT 0,
  ends_at timestamptz NOT NULL,
  reward_points integer NOT NULL DEFAULT 200,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed'))
);

CREATE TABLE IF NOT EXISTS public.partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('supermarket', 'drugstore', 'sports_wellness', 'charity', 'b2b_sponsor')),
  commission_eur_per_redemption numeric(10, 2) NOT NULL DEFAULT 1.50,
  b2b_license_type text NOT NULL DEFAULT 'none' CHECK (b2b_license_type IN ('none', 'school', 'employer', 'insurer')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.partner_members (
  partner_id uuid NOT NULL REFERENCES public.partners(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_role text NOT NULL DEFAULT 'owner' CHECK (member_role IN ('owner', 'staff')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (partner_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.partners(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL,
  category text NOT NULL CHECK (category IN ('fresh_food', 'drugstore', 'sports_wellness', 'donation')),
  points_cost integer NOT NULL CHECK (points_cost > 0),
  discount_label text NOT NULL,
  expiry_hours integer NOT NULL DEFAULT 48,
  stock_remaining integer NOT NULL DEFAULT 100 CHECK (stock_remaining >= 0),
  active boolean NOT NULL DEFAULT true,
  is_sponsored boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reward_id uuid NOT NULL REFERENCES public.rewards(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  qr_payload text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'redeemed', 'expired')),
  expires_at timestamptz NOT NULL,
  redeemed_at timestamptz,
  redeemed_by_partner_id uuid REFERENCES public.partners(id) ON DELETE SET NULL,
  commission_recorded_eur numeric(10, 2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sponsored_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.partners(id) ON DELETE CASCADE,
  title text NOT NULL,
  pillar text NOT NULL CHECK (pillar IN ('movement', 'nutrition', 'sleep', 'screen_time')),
  goal_description text NOT NULL,
  bonus_points integer NOT NULL CHECK (bonus_points > 0),
  budget_eur numeric(10, 2) NOT NULL CHECK (budget_eur >= 0),
  participants_count integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Foreign key & query performance indexes
CREATE INDEX IF NOT EXISTS profiles_club_id_idx ON public.profiles (club_id);
CREATE INDEX IF NOT EXISTS daily_habit_logs_user_date_idx ON public.daily_habit_logs (user_id, log_date);
CREATE INDEX IF NOT EXISTS points_ledger_user_created_idx ON public.points_ledger (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS club_events_club_id_idx ON public.club_events (club_id);
CREATE INDEX IF NOT EXISTS club_event_rsvps_user_id_idx ON public.club_event_rsvps (user_id);
CREATE INDEX IF NOT EXISTS weekly_battles_club_a_idx ON public.weekly_battles (club_a_id);
CREATE INDEX IF NOT EXISTS weekly_battles_club_b_idx ON public.weekly_battles (club_b_id);
CREATE INDEX IF NOT EXISTS partner_members_user_id_idx ON public.partner_members (user_id);
CREATE INDEX IF NOT EXISTS rewards_partner_id_idx ON public.rewards (partner_id);
CREATE INDEX IF NOT EXISTS rewards_active_category_idx ON public.rewards (category) WHERE active = true;
CREATE INDEX IF NOT EXISTS vouchers_user_created_idx ON public.vouchers (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS vouchers_reward_id_idx ON public.vouchers (reward_id);
CREATE INDEX IF NOT EXISTS vouchers_redeemed_by_partner_idx ON public.vouchers (redeemed_by_partner_id);
CREATE INDEX IF NOT EXISTS sponsored_challenges_partner_id_idx ON public.sponsored_challenges (partner_id);
