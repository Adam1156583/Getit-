-- Seed German running clubs, events, weekly battle, partners, rewards, and sponsored challenges
INSERT INTO public.running_clubs (id, name, city, institution, description, weekly_steps, weekly_points, member_count)
VALUES
  ('11111111-1111-4111-8111-111111111101', 'LMU Campus Runners', 'Munich', 'LMU München', 'Student running crew meeting twice a week at Englischer Garten.', 428500, 1840, 42),
  ('11111111-1111-4111-8111-111111111102', 'TUM Track & Trail', 'Munich', 'TU München', '5km tempo runs & Olympiapark hill sprints for students 16+.', 412900, 1790, 39),
  ('11111111-1111-4111-8111-111111111103', 'Berlin Spree Pacers', 'Berlin', 'FU Berlin', 'Relaxed pace groups along the Spree with fresh smoothie stops.', 365200, 1520, 34),
  ('11111111-1111-4111-8111-111111111104', 'Max-Planck Oberstufe Run', 'Munich', 'Max-Planck-Gymnasium', 'After-school 3km community jog for 16+ pupils.', 248000, 1110, 26)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.club_events (id, club_id, title, date_time, location, sponsor_name, rsvp_count)
VALUES
  ('22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'Englischer Garten Sunset 5K + Fresh Fruit Bar', now() + interval '1 day', 'Monopteros Gate, Munich', 'FrischeMarkt Regional', 19),
  ('22222222-2222-4222-8222-222222222202', '11111111-1111-4111-8111-111111111102', 'Olympiapark Recovery Jog', now() + interval '3 days', 'Coubertinplatz, Munich', 'Decathlon Campus', 14),
  ('22222222-2222-4222-8222-222222222203', '11111111-1111-4111-8111-111111111103', 'Tiergarten Digital-Detox Walk & Run', now() + interval '3 days', 'Siegessäule North, Berlin', NULL, 12)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.weekly_battles (id, week_label, club_a_id, club_b_id, club_a_score, club_b_score, ends_at, reward_points, status)
VALUES
  ('33333333-3333-4333-8333-333333333301', 'Week 50 • Munich Derby', '11111111-1111-4111-8111-111111111101', '11111111-1111-4111-8111-111111111102', 428500, 412900, now() + interval '5 days', 200, 'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.partners (id, name, category, commission_eur_per_redemption, b2b_license_type)
VALUES
  ('44444444-4444-4444-8444-444444444401', 'FrischeMarkt Regional', 'supermarket', 1.50, 'none'),
  ('44444444-4444-4444-8444-444444444402', 'Picnic & FreshBox DE', 'supermarket', 5.00, 'none'),
  ('44444444-4444-4444-8444-444444444403', 'VitaCare Drogerie', 'drugstore', 1.80, 'none'),
  ('44444444-4444-4444-8444-444444444404', 'Decathlon & SportClub', 'sports_wellness', 4.00, 'none'),
  ('44444444-4444-4444-8444-444444444405', 'Tafel Jugendhilfe e.V.', 'charity', 0.00, 'none'),
  ('44444444-4444-4444-8444-444444444406', 'Bavaria Campus Network (B2B)', 'b2b_sponsor', 0.00, 'school')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.rewards (id, partner_id, title, description, category, points_cost, discount_label, expiry_hours, stock_remaining, active, is_sponsored)
VALUES
  ('55555555-5555-4555-8555-555555555501', '44444444-4444-4444-8444-444444444401', '20% off Fresh Fruit & Vegetables', 'Valid on all unpackaged fruit, berries, and seasonal vegetables in-store.', 'fresh_food', 120, '20% OFF', 48, 250, true, true),
  ('55555555-5555-4555-8555-555555555502', '44444444-4444-4444-8444-444444444402', '€5 Fresh Basket Voucher', 'Redeem on fresh produce & whole-grain essentials with zero delivery fee.', 'fresh_food', 350, '€5.00 OFF', 72, 120, true, true),
  ('55555555-5555-4555-8555-555555555503', '44444444-4444-4444-8444-444444444403', '15% off Everyday Care & Vitamins', 'Applies to natural skincare, oral care, and wellness teas.', 'drugstore', 200, '15% OFF', 48, 180, true, false),
  ('55555555-5555-4555-8555-555555555504', '44444444-4444-4444-8444-444444444404', '€10 Running & Fitness Gear Deal', 'Minimum €40 basket on running shoes, mats, or reusable bottles.', 'sports_wellness', 600, '€10.00 OFF', 96, 90, true, true),
  ('55555555-5555-4555-8555-555555555505', '44444444-4444-4444-8444-444444444405', 'Donate 1 Fresh Youth Meal', 'Convert 100 points into a fresh produce package for local youth food banks.', 'donation', 100, 'SOCIAL IMPACT', 0, 9999, true, false),
  ('55555555-5555-4555-8555-555555555506', '44444444-4444-4444-8444-444444444405', 'Plant Urban Campus Trees', 'Support shaded running paths and green schoolyards across Germany.', 'donation', 250, 'ECO DONATION', 0, 9999, true, false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.sponsored_challenges (id, partner_id, title, pillar, goal_description, bonus_points, budget_eur, participants_count, active)
VALUES
  ('66666666-6666-4666-8666-666666666601', '44444444-4444-4444-8444-444444444401', 'Fresh Harvest 5-Day Streak', 'nutrition', 'Complete 3 fresh-food check-ins today to unlock bonus points & fresh fruit deals.', 75, 2500.00, 312, true),
  ('66666666-6666-4666-8666-666666666602', '44444444-4444-4444-8444-444444444404', 'Campus 8,000 Steps Sprint', 'movement', 'Hit 8,000 steps today via HealthKit or Health Connect to boost your Running Club.', 100, 4000.00, 488, true)
ON CONFLICT (id) DO NOTHING;
