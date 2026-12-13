export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      b2b_inquiries: {
        Row: {
          consent_version: string
          contact_email: string
          created_at: string
          estimated_seats: number
          gdpr_consent_accepted: boolean
          id: string
          notes: string
          organization_name: string
          organization_type: string
          source: string
        }
        ComputedFields: never
        Insert: {
          consent_version?: string
          contact_email: string
          created_at?: string
          estimated_seats?: number
          gdpr_consent_accepted: boolean
          id?: string
          notes?: string
          organization_name: string
          organization_type: string
          source?: string
        }
        Update: {
          consent_version?: string
          contact_email?: string
          created_at?: string
          estimated_seats?: number
          gdpr_consent_accepted?: boolean
          id?: string
          notes?: string
          organization_name?: string
          organization_type?: string
          source?: string
        }
        Relationships: []
      }
      challenge_participations: {
        Row: {
          challenge_id: string
          completed: boolean
          completed_at: string | null
          joined_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          challenge_id: string
          completed?: boolean
          completed_at?: string | null
          joined_at?: string
          user_id: string
        }
        Update: {
          challenge_id?: string
          completed?: boolean
          completed_at?: string | null
          joined_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "challenge_participations_challenge_id_fkey"
            columns: ["challenge_id"]
            isOneToOne: false
            referencedRelation: "sponsored_challenges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "challenge_participations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      club_event_rsvps: {
        Row: {
          created_at: string
          event_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          event_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_event_rsvps_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "club_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_event_rsvps_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      club_events: {
        Row: {
          club_id: string
          date_time: string
          id: string
          location: string
          rsvp_count: number
          sponsor_name: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          club_id: string
          date_time: string
          id?: string
          location: string
          rsvp_count?: number
          sponsor_name?: string | null
          title: string
        }
        Update: {
          club_id?: string
          date_time?: string
          id?: string
          location?: string
          rsvp_count?: number
          sponsor_name?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_events_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "running_clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_habit_logs: {
        Row: {
          checked_items: string[]
          completed: boolean
          current_value: number
          id: string
          log_date: string
          max_steps_credited: number
          pillar: string
          points_awarded: number
          source: string
          target_value: number
          unit: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          checked_items?: string[]
          completed?: boolean
          current_value?: number
          id?: string
          log_date: string
          max_steps_credited?: number
          pillar: string
          points_awarded?: number
          source?: string
          target_value: number
          unit: string
          updated_at?: string
          user_id: string
        }
        Update: {
          checked_items?: string[]
          completed?: boolean
          current_value?: number
          id?: string
          log_date?: string
          max_steps_credited?: number
          pillar?: string
          points_awarded?: number
          source?: string
          target_value?: number
          unit?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_habit_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_invites: {
        Row: {
          created_at: string
          created_by: string
          expires_at: string
          id: string
          invite_code: string
          partner_id: string
          used_at: string | null
          used_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          expires_at?: string
          id?: string
          invite_code?: string
          partner_id: string
          used_at?: string | null
          used_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          expires_at?: string
          id?: string
          invite_code?: string
          partner_id?: string
          used_at?: string | null
          used_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "partner_invites_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "partner_invites_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "partner_invites_used_by_fkey"
            columns: ["used_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_members: {
        Row: {
          created_at: string
          member_role: string
          partner_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          member_role?: string
          partner_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          member_role?: string
          partner_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "partner_members_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "partner_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      partners: {
        Row: {
          b2b_license_type: string
          category: string
          commission_eur_per_redemption: number
          created_at: string
          id: string
          is_demo: boolean
          name: string
          verified: boolean
        }
        ComputedFields: never
        Insert: {
          b2b_license_type?: string
          category: string
          commission_eur_per_redemption?: number
          created_at?: string
          id?: string
          is_demo?: boolean
          name: string
          verified?: boolean
        }
        Update: {
          b2b_license_type?: string
          category?: string
          commission_eur_per_redemption?: number
          created_at?: string
          id?: string
          is_demo?: boolean
          name?: string
          verified?: boolean
        }
        Relationships: []
      }
      points_ledger: {
        Row: {
          created_at: string
          delta: number
          description: string
          id: string
          reference_id: string | null
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delta: number
          description: string
          id?: string
          reference_id?: string | null
          type: string
          user_id: string
        }
        Update: {
          created_at?: string
          delta?: number
          description?: string
          id?: string
          reference_id?: string | null
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "points_ledger_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          ad_free: boolean
          age_verified_16_plus: boolean
          club_id: string | null
          club_joined_at: string | null
          consent_version: string
          created_at: string
          daily_reminder_enabled: boolean
          daily_reminder_time: string
          date_of_birth: string
          display_name: string
          email: string
          eu_region: string
          freezes_month: string | null
          freezes_used_this_month: number
          gdpr_consent_at: string
          health_data_consent_at: string | null
          health_permissions: NonNullable<Json>
          id: string
          last_completed_date: string | null
          last_freeze_date: string | null
          last_subscription_event_at_ms: number
          longest_streak: number
          onboarding_completed: boolean
          pillar_targets: NonNullable<Json>
          points_balance: number
          referral_code: string
          referred_by: string | null
          role: string
          selected_pillars: string[]
          streak_count: number
          streak_freezes_remaining: number
          terms_accepted_at: string
          tier: string
        }
        ComputedFields: never
        Insert: {
          ad_free?: boolean
          age_verified_16_plus?: boolean
          club_id?: string | null
          club_joined_at?: string | null
          consent_version?: string
          created_at?: string
          daily_reminder_enabled?: boolean
          daily_reminder_time?: string
          date_of_birth: string
          display_name: string
          email: string
          eu_region?: string
          freezes_month?: string | null
          freezes_used_this_month?: number
          gdpr_consent_at?: string
          health_data_consent_at?: string | null
          health_permissions?: NonNullable<Json>
          id: string
          last_completed_date?: string | null
          last_freeze_date?: string | null
          last_subscription_event_at_ms?: number
          longest_streak?: number
          onboarding_completed?: boolean
          pillar_targets?: NonNullable<Json>
          points_balance?: number
          referral_code?: string
          referred_by?: string | null
          role?: string
          selected_pillars?: string[]
          streak_count?: number
          streak_freezes_remaining?: number
          terms_accepted_at?: string
          tier?: string
        }
        Update: {
          ad_free?: boolean
          age_verified_16_plus?: boolean
          club_id?: string | null
          club_joined_at?: string | null
          consent_version?: string
          created_at?: string
          daily_reminder_enabled?: boolean
          daily_reminder_time?: string
          date_of_birth?: string
          display_name?: string
          email?: string
          eu_region?: string
          freezes_month?: string | null
          freezes_used_this_month?: number
          gdpr_consent_at?: string
          health_data_consent_at?: string | null
          health_permissions?: NonNullable<Json>
          id?: string
          last_completed_date?: string | null
          last_freeze_date?: string | null
          last_subscription_event_at_ms?: number
          longest_streak?: number
          onboarding_completed?: boolean
          pillar_targets?: NonNullable<Json>
          points_balance?: number
          referral_code?: string
          referred_by?: string | null
          role?: string
          selected_pillars?: string[]
          streak_count?: number
          streak_freezes_remaining?: number
          terms_accepted_at?: string
          tier?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "running_clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_referred_by_fkey"
            columns: ["referred_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      revenuecat_webhook_events: {
        Row: {
          app_user_id: string | null
          event_id: string
          event_timestamp_ms: number | null
          event_type: string
          processed_at: string
        }
        ComputedFields: never
        Insert: {
          app_user_id?: string | null
          event_id: string
          event_timestamp_ms?: number | null
          event_type: string
          processed_at?: string
        }
        Update: {
          app_user_id?: string | null
          event_id?: string
          event_timestamp_ms?: number | null
          event_type?: string
          processed_at?: string
        }
        Relationships: []
      }
      rewards: {
        Row: {
          active: boolean
          category: string
          created_at: string
          description: string
          discount_label: string
          expiry_hours: number
          id: string
          is_sponsored: boolean
          partner_id: string
          points_cost: number
          stock_remaining: number
          title: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          category: string
          created_at?: string
          description: string
          discount_label: string
          expiry_hours?: number
          id?: string
          is_sponsored?: boolean
          partner_id: string
          points_cost: number
          stock_remaining?: number
          title: string
        }
        Update: {
          active?: boolean
          category?: string
          created_at?: string
          description?: string
          discount_label?: string
          expiry_hours?: number
          id?: string
          is_sponsored?: boolean
          partner_id?: string
          points_cost?: number
          stock_remaining?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "rewards_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "partners"
            referencedColumns: ["id"]
          },
        ]
      }
      running_clubs: {
        Row: {
          city: string
          created_at: string
          description: string
          id: string
          institution: string
          member_count: number
          name: string
          weekly_points: number
          weekly_steps: number
        }
        ComputedFields: never
        Insert: {
          city: string
          created_at?: string
          description: string
          id?: string
          institution: string
          member_count?: number
          name: string
          weekly_points?: number
          weekly_steps?: number
        }
        Update: {
          city?: string
          created_at?: string
          description?: string
          id?: string
          institution?: string
          member_count?: number
          name?: string
          weekly_points?: number
          weekly_steps?: number
        }
        Relationships: []
      }
      sponsored_challenges: {
        Row: {
          active: boolean
          bonus_points: number
          budget_eur: number
          created_at: string
          goal_description: string
          id: string
          participants_count: number
          partner_id: string
          pillar: string
          title: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          bonus_points: number
          budget_eur: number
          created_at?: string
          goal_description: string
          id?: string
          participants_count?: number
          partner_id: string
          pillar: string
          title: string
        }
        Update: {
          active?: boolean
          bonus_points?: number
          budget_eur?: number
          created_at?: string
          goal_description?: string
          id?: string
          participants_count?: number
          partner_id?: string
          pillar?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "sponsored_challenges_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "partners"
            referencedColumns: ["id"]
          },
        ]
      }
      vouchers: {
        Row: {
          code: string
          commission_recorded_eur: number
          created_at: string
          expires_at: string
          id: string
          qr_payload: string
          redeemed_at: string | null
          redeemed_by_partner_id: string | null
          reward_id: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          commission_recorded_eur?: number
          created_at?: string
          expires_at: string
          id?: string
          qr_payload: string
          redeemed_at?: string | null
          redeemed_by_partner_id?: string | null
          reward_id: string
          status?: string
          user_id: string
        }
        Update: {
          code?: string
          commission_recorded_eur?: number
          created_at?: string
          expires_at?: string
          id?: string
          qr_payload?: string
          redeemed_at?: string | null
          redeemed_by_partner_id?: string | null
          reward_id?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vouchers_redeemed_by_partner_id_fkey"
            columns: ["redeemed_by_partner_id"]
            isOneToOne: false
            referencedRelation: "partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vouchers_reward_id_fkey"
            columns: ["reward_id"]
            isOneToOne: false
            referencedRelation: "rewards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vouchers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      waitlist_signups: {
        Row: {
          age_16_plus_confirmed: boolean
          city: string
          confirmation_token: string
          confirmed_at: string | null
          consent_version: string
          created_at: string
          doi_sent_at: string | null
          double_opt_in_required: boolean
          email: string
          gdpr_consent_accepted: boolean
          gdpr_consent_at: string
          id: string
          referral_source: string
        }
        ComputedFields: never
        Insert: {
          age_16_plus_confirmed: boolean
          city: string
          confirmation_token?: string
          confirmed_at?: string | null
          consent_version?: string
          created_at?: string
          doi_sent_at?: string | null
          double_opt_in_required?: boolean
          email: string
          gdpr_consent_accepted: boolean
          gdpr_consent_at?: string
          id?: string
          referral_source?: string
        }
        Update: {
          age_16_plus_confirmed?: boolean
          city?: string
          confirmation_token?: string
          confirmed_at?: string | null
          consent_version?: string
          created_at?: string
          doi_sent_at?: string | null
          double_opt_in_required?: boolean
          email?: string
          gdpr_consent_accepted?: boolean
          gdpr_consent_at?: string
          id?: string
          referral_source?: string
        }
        Relationships: []
      }
      weekly_battles: {
        Row: {
          club_a_id: string
          club_a_score: number
          club_b_id: string
          club_b_score: number
          ends_at: string
          id: string
          reward_points: number
          status: string
          week_label: string
        }
        ComputedFields: never
        Insert: {
          club_a_id: string
          club_a_score?: number
          club_b_id: string
          club_b_score?: number
          ends_at: string
          id?: string
          reward_points?: number
          status?: string
          week_label: string
        }
        Update: {
          club_a_id?: string
          club_a_score?: number
          club_b_id?: string
          club_b_score?: number
          ends_at?: string
          id?: string
          reward_points?: number
          status?: string
          week_label?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekly_battles_club_a_id_fkey"
            columns: ["club_a_id"]
            isOneToOne: false
            referencedRelation: "running_clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "weekly_battles_club_b_id_fkey"
            columns: ["club_b_id"]
            isOneToOne: false
            referencedRelation: "running_clubs"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_get_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_trigger_battle_settlement: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      apply_referral_code: { Args: { p_code: string }; Returns: Json }
      checkin_habit: {
        Args: { p_checked_items?: string[]; p_pillar: string; p_value?: number }
        Returns: Json
      }
      claim_sponsored_challenge: {
        Args: { p_challenge_id: string }
        Returns: Json
      }
      complete_onboarding: {
        Args: { p_pillars: string[]; p_targets?: Json }
        Returns: {
          ad_free: boolean
          age_verified_16_plus: boolean
          club_id: string | null
          club_joined_at: string | null
          consent_version: string
          created_at: string
          daily_reminder_enabled: boolean
          daily_reminder_time: string
          date_of_birth: string
          display_name: string
          email: string
          eu_region: string
          freezes_month: string | null
          freezes_used_this_month: number
          gdpr_consent_at: string
          health_data_consent_at: string | null
          health_permissions: NonNullable<Json>
          id: string
          last_completed_date: string | null
          last_freeze_date: string | null
          last_subscription_event_at_ms: number
          longest_streak: number
          onboarding_completed: boolean
          pillar_targets: NonNullable<Json>
          points_balance: number
          referral_code: string
          referred_by: string | null
          role: string
          selected_pillars: string[]
          streak_count: number
          streak_freezes_remaining: number
          terms_accepted_at: string
          tier: string
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      confirm_waitlist_doi: { Args: { p_token: string }; Returns: Json }
      create_club_event: {
        Args: {
          p_club_id: string
          p_date_time: string
          p_location: string
          p_sponsor_name?: string
          p_title: string
        }
        Returns: Json
      }
      create_running_club: {
        Args: {
          p_city: string
          p_description: string
          p_institution: string
          p_name: string
        }
        Returns: Json
      }
      export_gdpr_data: { Args: Record<PropertyKey, never>; Returns: Json }
      get_active_challenges: { Args: Record<PropertyKey, never>; Returns: Json }
      get_community_impact: { Args: Record<PropertyKey, never>; Returns: Json }
      get_referral_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      get_today_habits: { Args: Record<PropertyKey, never>; Returns: Json }
      get_waitlist_count: { Args: Record<PropertyKey, never>; Returns: number }
      get_weekly_habit_summary: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      join_running_club: {
        Args: { p_club_id: string }
        Returns: {
          ad_free: boolean
          age_verified_16_plus: boolean
          club_id: string | null
          club_joined_at: string | null
          consent_version: string
          created_at: string
          daily_reminder_enabled: boolean
          daily_reminder_time: string
          date_of_birth: string
          display_name: string
          email: string
          eu_region: string
          freezes_month: string | null
          freezes_used_this_month: number
          gdpr_consent_at: string
          health_data_consent_at: string | null
          health_permissions: NonNullable<Json>
          id: string
          last_completed_date: string | null
          last_freeze_date: string | null
          last_subscription_event_at_ms: number
          longest_streak: number
          onboarding_completed: boolean
          pillar_targets: NonNullable<Json>
          points_balance: number
          referral_code: string
          referred_by: string | null
          role: string
          selected_pillars: string[]
          streak_count: number
          streak_freezes_remaining: number
          terms_accepted_at: string
          tier: string
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      join_sponsored_challenge: {
        Args: { p_challenge_id: string }
        Returns: Json
      }
      partner_accept_invite: {
        Args: { p_invite_code: string }
        Returns: {
          b2b_license_type: string
          category: string
          commission_eur_per_redemption: number
          created_at: string
          id: string
          is_demo: boolean
          name: string
          verified: boolean
        }
        SetofOptions: {
          from: "*"
          to: "partners"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      partner_claim_demo_partner: {
        Args: { p_partner_id: string }
        Returns: {
          b2b_license_type: string
          category: string
          commission_eur_per_redemption: number
          created_at: string
          id: string
          is_demo: boolean
          name: string
          verified: boolean
        }
        SetofOptions: {
          from: "*"
          to: "partners"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      partner_create_challenge: {
        Args: {
          p_bonus_points: number
          p_budget_eur: number
          p_goal_description: string
          p_partner_id: string
          p_pillar: string
          p_title: string
        }
        Returns: Json
      }
      partner_create_invite: { Args: { p_partner_id: string }; Returns: Json }
      partner_create_offer: {
        Args: {
          p_category: string
          p_description: string
          p_discount_label: string
          p_expiry_hours?: number
          p_partner_id: string
          p_points_cost: number
          p_title: string
        }
        Returns: Json
      }
      partner_get_dashboard: { Args: Record<PropertyKey, never>; Returns: Json }
      partner_get_redemption_history: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      partner_redeem_voucher: { Args: { p_code: string }; Returns: Json }
      partner_register_business: {
        Args: { p_category: string; p_commission?: number; p_name: string }
        Returns: {
          b2b_license_type: string
          category: string
          commission_eur_per_redemption: number
          created_at: string
          id: string
          is_demo: boolean
          name: string
          verified: boolean
        }
        SetofOptions: {
          from: "*"
          to: "partners"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      partner_toggle_offer: {
        Args: { p_active: boolean; p_reward_id: string }
        Returns: Json
      }
      partner_update_offer: {
        Args: {
          p_discount_label?: string
          p_points_cost?: number
          p_reward_id: string
          p_stock_delta?: number
        }
        Returns: Json
      }
      partner_validate_voucher: { Args: { p_code: string }; Returns: Json }
      redeem_reward: { Args: { p_reward_id: string }; Returns: Json }
      revoke_all_health_consents: {
        Args: Record<PropertyKey, never>
        Returns: {
          ad_free: boolean
          age_verified_16_plus: boolean
          club_id: string | null
          club_joined_at: string | null
          consent_version: string
          created_at: string
          daily_reminder_enabled: boolean
          daily_reminder_time: string
          date_of_birth: string
          display_name: string
          email: string
          eu_region: string
          freezes_month: string | null
          freezes_used_this_month: number
          gdpr_consent_at: string
          health_data_consent_at: string | null
          health_permissions: NonNullable<Json>
          id: string
          last_completed_date: string | null
          last_freeze_date: string | null
          last_subscription_event_at_ms: number
          longest_streak: number
          onboarding_completed: boolean
          pillar_targets: NonNullable<Json>
          points_balance: number
          referral_code: string
          referred_by: string | null
          role: string
          selected_pillars: string[]
          streak_count: number
          streak_freezes_remaining: number
          terms_accepted_at: string
          tier: string
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      service_process_revenuecat_webhook: {
        Args: {
          p_app_user_id: string
          p_event_id: string
          p_event_timestamp_ms: number
          p_event_type: string
          p_new_tier: string
          p_product_id?: string
        }
        Returns: Json
      }
      set_subscription_tier: {
        Args: { p_tier: string }
        Returns: {
          ad_free: boolean
          age_verified_16_plus: boolean
          club_id: string | null
          club_joined_at: string | null
          consent_version: string
          created_at: string
          daily_reminder_enabled: boolean
          daily_reminder_time: string
          date_of_birth: string
          display_name: string
          email: string
          eu_region: string
          freezes_month: string | null
          freezes_used_this_month: number
          gdpr_consent_at: string
          health_data_consent_at: string | null
          health_permissions: NonNullable<Json>
          id: string
          last_completed_date: string | null
          last_freeze_date: string | null
          last_subscription_event_at_ms: number
          longest_streak: number
          onboarding_completed: boolean
          pillar_targets: NonNullable<Json>
          points_balance: number
          referral_code: string
          referred_by: string | null
          role: string
          selected_pillars: string[]
          streak_count: number
          streak_freezes_remaining: number
          terms_accepted_at: string
          tier: string
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      sync_habit: {
        Args: {
          p_mode?: string
          p_pillar: string
          p_source?: string
          p_value: number
        }
        Returns: Json
      }
      toggle_event_rsvp: { Args: { p_event_id: string }; Returns: Json }
      unsubscribe_waitlist: { Args: { p_email: string }; Returns: Json }
      update_display_name: {
        Args: { p_display_name: string }
        Returns: {
          ad_free: boolean
          age_verified_16_plus: boolean
          club_id: string | null
          club_joined_at: string | null
          consent_version: string
          created_at: string
          daily_reminder_enabled: boolean
          daily_reminder_time: string
          date_of_birth: string
          display_name: string
          email: string
          eu_region: string
          freezes_month: string | null
          freezes_used_this_month: number
          gdpr_consent_at: string
          health_data_consent_at: string | null
          health_permissions: NonNullable<Json>
          id: string
          last_completed_date: string | null
          last_freeze_date: string | null
          last_subscription_event_at_ms: number
          longest_streak: number
          onboarding_completed: boolean
          pillar_targets: NonNullable<Json>
          points_balance: number
          referral_code: string
          referred_by: string | null
          role: string
          selected_pillars: string[]
          streak_count: number
          streak_freezes_remaining: number
          terms_accepted_at: string
          tier: string
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_habit_preferences: {
        Args: { p_pillars: string[]; p_targets: Json }
        Returns: {
          ad_free: boolean
          age_verified_16_plus: boolean
          club_id: string | null
          club_joined_at: string | null
          consent_version: string
          created_at: string
          daily_reminder_enabled: boolean
          daily_reminder_time: string
          date_of_birth: string
          display_name: string
          email: string
          eu_region: string
          freezes_month: string | null
          freezes_used_this_month: number
          gdpr_consent_at: string
          health_data_consent_at: string | null
          health_permissions: NonNullable<Json>
          id: string
          last_completed_date: string | null
          last_freeze_date: string | null
          last_subscription_event_at_ms: number
          longest_streak: number
          onboarding_completed: boolean
          pillar_targets: NonNullable<Json>
          points_balance: number
          referral_code: string
          referred_by: string | null
          role: string
          selected_pillars: string[]
          streak_count: number
          streak_freezes_remaining: number
          terms_accepted_at: string
          tier: string
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_health_permissions: {
        Args: { p_permissions: Json }
        Returns: {
          ad_free: boolean
          age_verified_16_plus: boolean
          club_id: string | null
          club_joined_at: string | null
          consent_version: string
          created_at: string
          daily_reminder_enabled: boolean
          daily_reminder_time: string
          date_of_birth: string
          display_name: string
          email: string
          eu_region: string
          freezes_month: string | null
          freezes_used_this_month: number
          gdpr_consent_at: string
          health_data_consent_at: string | null
          health_permissions: NonNullable<Json>
          id: string
          last_completed_date: string | null
          last_freeze_date: string | null
          last_subscription_event_at_ms: number
          longest_streak: number
          onboarding_completed: boolean
          pillar_targets: NonNullable<Json>
          points_balance: number
          referral_code: string
          referred_by: string | null
          role: string
          selected_pillars: string[]
          streak_count: number
          streak_freezes_remaining: number
          terms_accepted_at: string
          tier: string
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_reminder_settings: {
        Args: { p_enabled: boolean; p_time: string }
        Returns: {
          ad_free: boolean
          age_verified_16_plus: boolean
          club_id: string | null
          club_joined_at: string | null
          consent_version: string
          created_at: string
          daily_reminder_enabled: boolean
          daily_reminder_time: string
          date_of_birth: string
          display_name: string
          email: string
          eu_region: string
          freezes_month: string | null
          freezes_used_this_month: number
          gdpr_consent_at: string
          health_data_consent_at: string | null
          health_permissions: NonNullable<Json>
          id: string
          last_completed_date: string | null
          last_freeze_date: string | null
          last_subscription_event_at_ms: number
          longest_streak: number
          onboarding_completed: boolean
          pillar_targets: NonNullable<Json>
          points_balance: number
          referral_code: string
          referred_by: string | null
          role: string
          selected_pillars: string[]
          streak_count: number
          streak_freezes_remaining: number
          terms_accepted_at: string
          tier: string
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_selected_pillars: {
        Args: { p_pillars: string[] }
        Returns: {
          ad_free: boolean
          age_verified_16_plus: boolean
          club_id: string | null
          club_joined_at: string | null
          consent_version: string
          created_at: string
          daily_reminder_enabled: boolean
          daily_reminder_time: string
          date_of_birth: string
          display_name: string
          email: string
          eu_region: string
          freezes_month: string | null
          freezes_used_this_month: number
          gdpr_consent_at: string
          health_data_consent_at: string | null
          health_permissions: NonNullable<Json>
          id: string
          last_completed_date: string | null
          last_freeze_date: string | null
          last_subscription_event_at_ms: number
          longest_streak: number
          onboarding_completed: boolean
          pillar_targets: NonNullable<Json>
          points_balance: number
          referral_code: string
          referred_by: string | null
          role: string
          selected_pillars: string[]
          streak_count: number
          streak_freezes_remaining: number
          terms_accepted_at: string
          tier: string
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      use_streak_freeze: {
        Args: Record<PropertyKey, never>
        Returns: {
          ad_free: boolean
          age_verified_16_plus: boolean
          club_id: string | null
          club_joined_at: string | null
          consent_version: string
          created_at: string
          daily_reminder_enabled: boolean
          daily_reminder_time: string
          date_of_birth: string
          display_name: string
          email: string
          eu_region: string
          freezes_month: string | null
          freezes_used_this_month: number
          gdpr_consent_at: string
          health_data_consent_at: string | null
          health_permissions: NonNullable<Json>
          id: string
          last_completed_date: string | null
          last_freeze_date: string | null
          last_subscription_event_at_ms: number
          longest_streak: number
          onboarding_completed: boolean
          pillar_targets: NonNullable<Json>
          points_balance: number
          referral_code: string
          referred_by: string | null
          role: string
          selected_pillars: string[]
          streak_count: number
          streak_freezes_remaining: number
          terms_accepted_at: string
          tier: string
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
