-- Explicit least-privilege table grants for Supabase Data API (RLS + column/table grants)
REVOKE ALL ON TABLE
  public.waitlist_signups,
  public.profiles,
  public.daily_habit_logs,
  public.points_ledger,
  public.running_clubs,
  public.club_events,
  public.club_event_rsvps,
  public.weekly_battles,
  public.partners,
  public.partner_members,
  public.rewards,
  public.vouchers,
  public.sponsored_challenges,
  public.challenge_participations
FROM anon, authenticated;

-- Public waitlist: insert-only for anon and authenticated (no SELECT)
GRANT INSERT ON TABLE public.waitlist_signups TO anon, authenticated;

-- User profile: read own row + update safe user-preference columns only
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (display_name, health_permissions, daily_reminder_enabled, daily_reminder_time)
  ON TABLE public.profiles TO authenticated;

-- All other tables: read-only via RLS for authenticated users (mutations run via SECURITY DEFINER RPCs)
GRANT SELECT ON TABLE
  public.daily_habit_logs,
  public.points_ledger,
  public.running_clubs,
  public.club_events,
  public.club_event_rsvps,
  public.weekly_battles,
  public.partners,
  public.partner_members,
  public.rewards,
  public.vouchers,
  public.sponsored_challenges,
  public.challenge_participations
TO authenticated;
