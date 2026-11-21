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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      admin_audit: {
        Row: {
          action: string
          admin_email: string
          created_at: string
          details: Json | null
          id: number
          target_id: string | null
          target_type: string | null
        }
        Insert: {
          action: string
          admin_email: string
          created_at?: string
          details?: Json | null
          id?: never
          target_id?: string | null
          target_type?: string | null
        }
        Update: {
          action?: string
          admin_email?: string
          created_at?: string
          details?: Json | null
          id?: never
          target_id?: string | null
          target_type?: string | null
        }
        Relationships: []
      }
      admins: {
        Row: {
          created_at: string
          display_name: string | null
          email: string
          is_active: boolean
        }
        Insert: {
          created_at?: string
          display_name?: string | null
          email: string
          is_active?: boolean
        }
        Update: {
          created_at?: string
          display_name?: string | null
          email?: string
          is_active?: boolean
        }
        Relationships: []
      }
      introduction_reports: {
        Row: {
          created_at: string
          details: string | null
          id: string
          introduction_id: string
          reason: string
          reporter_profile_id: string
          status: string
        }
        Insert: {
          created_at?: string
          details?: string | null
          id?: string
          introduction_id: string
          reason: string
          reporter_profile_id: string
          status?: string
        }
        Update: {
          created_at?: string
          details?: string | null
          id?: string
          introduction_id?: string
          reason?: string
          reporter_profile_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "introduction_reports_introduction_id_fkey"
            columns: ["introduction_id"]
            isOneToOne: false
            referencedRelation: "introductions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "introduction_reports_reporter_profile_id_fkey"
            columns: ["reporter_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      introductions: {
        Row: {
          admin_note: string | null
          candidate_profile_id: string
          counts_toward_limit: boolean
          created_by: string
          desk_reviewed_at: string | null
          desk_status: string
          id: string
          member_profile_id: string
          payment_id: string
          responded_at: string | null
          seen_at: string | null
          shown_at: string
          status: string
        }
        Insert: {
          admin_note?: string | null
          candidate_profile_id: string
          counts_toward_limit?: boolean
          created_by: string
          desk_reviewed_at?: string | null
          desk_status?: string
          id?: string
          member_profile_id: string
          payment_id: string
          responded_at?: string | null
          seen_at?: string | null
          shown_at?: string
          status?: string
        }
        Update: {
          admin_note?: string | null
          candidate_profile_id?: string
          counts_toward_limit?: boolean
          created_by?: string
          desk_reviewed_at?: string | null
          desk_status?: string
          id?: string
          member_profile_id?: string
          payment_id?: string
          responded_at?: string | null
          seen_at?: string | null
          shown_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "introductions_candidate_profile_id_fkey"
            columns: ["candidate_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "introductions_member_profile_id_fkey"
            columns: ["member_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "introductions_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_followups: {
        Row: {
          contact_count: number
          last_contacted_at: string | null
          lead_id: string
          notes: string | null
          status: string
          updated_at: string
        }
        Insert: {
          contact_count?: number
          last_contacted_at?: string | null
          lead_id: string
          notes?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          contact_count?: number
          last_contacted_at?: string | null
          lead_id?: string
          notes?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_followups_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: true
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          consent: boolean
          consented_at: string
          created_at: string
          email: string | null
          full_name: string
          id: string
          quiz_answers: Json
          seeking_gender: string
          status: string
          utm: Json | null
          whatsapp: string
        }
        Insert: {
          consent: boolean
          consented_at: string
          created_at?: string
          email?: string | null
          full_name: string
          id: string
          quiz_answers: Json
          seeking_gender: string
          status?: string
          utm?: Json | null
          whatsapp: string
        }
        Update: {
          consent?: boolean
          consented_at?: string
          created_at?: string
          email?: string | null
          full_name?: string
          id?: string
          quiz_answers?: Json
          seeking_gender?: string
          status?: string
          utm?: Json | null
          whatsapp?: string
        }
        Relationships: []
      }
      match_pairs: {
        Row: {
          a_message_sent_at: string | null
          b_message_sent_at: string | null
          created_at: string
          id: string
          notes: string | null
          profile_a_id: string
          profile_b_id: string
          released_at: string | null
          released_by: string | null
          status: string
          updated_at: string
        }
        Insert: {
          a_message_sent_at?: string | null
          b_message_sent_at?: string | null
          created_at?: string
          id?: string
          notes?: string | null
          profile_a_id: string
          profile_b_id: string
          released_at?: string | null
          released_by?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          a_message_sent_at?: string | null
          b_message_sent_at?: string | null
          created_at?: string
          id?: string
          notes?: string | null
          profile_a_id?: string
          profile_b_id?: string
          released_at?: string | null
          released_by?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "match_pairs_profile_a_id_fkey"
            columns: ["profile_a_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_pairs_profile_b_id_fkey"
            columns: ["profile_b_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      member_accounts: {
        Row: {
          created_at: string
          email: string
          lead_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          email: string
          lead_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          email?: string
          lead_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_accounts_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: true
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          access_token: string | null
          amount_ngn: number
          bachs_charge_id: string | null
          bachs_checkout_id: string | null
          checkout_url: string | null
          created_at: string
          currency: string
          id: string
          lead_id: string
          note: string | null
          paid_amount: number | null
          paid_at: string | null
          plan_id: string
          plan_name: string
          status: string
        }
        Insert: {
          access_token?: string | null
          amount_ngn: number
          bachs_charge_id?: string | null
          bachs_checkout_id?: string | null
          checkout_url?: string | null
          created_at?: string
          currency?: string
          id?: string
          lead_id: string
          note?: string | null
          paid_amount?: number | null
          paid_at?: string | null
          plan_id: string
          plan_name: string
          status?: string
        }
        Update: {
          access_token?: string | null
          amount_ngn?: number
          bachs_charge_id?: string | null
          bachs_checkout_id?: string | null
          checkout_url?: string | null
          created_at?: string
          currency?: string
          id?: string
          lead_id?: string
          note?: string | null
          paid_amount?: number | null
          paid_at?: string | null
          plan_id?: string
          plan_name?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      plans: {
        Row: {
          badge: string | null
          created_at: string
          duration_days: number | null
          features: Json
          fine_print: string | null
          headline: string
          id: string
          is_active: boolean
          is_featured: boolean
          match_limit: number | null
          name: string
          price_ngn: number
          slug: string
          sort_order: number
          tagline: string | null
          updated_at: string
          updated_by: string | null
          weekly_intro_cap: number | null
        }
        Insert: {
          badge?: string | null
          created_at?: string
          duration_days?: number | null
          features?: Json
          fine_print?: string | null
          headline: string
          id?: string
          is_active?: boolean
          is_featured?: boolean
          match_limit?: number | null
          name: string
          price_ngn: number
          slug: string
          sort_order?: number
          tagline?: string | null
          updated_at?: string
          updated_by?: string | null
          weekly_intro_cap?: number | null
        }
        Update: {
          badge?: string | null
          created_at?: string
          duration_days?: number | null
          features?: Json
          fine_print?: string | null
          headline?: string
          id?: string
          is_active?: boolean
          is_featured?: boolean
          match_limit?: number | null
          name?: string
          price_ngn?: number
          slug?: string
          sort_order?: number
          tagline?: string | null
          updated_at?: string
          updated_by?: string | null
          weekly_intro_cap?: number | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          admin_notes: string | null
          age: number
          bio: string
          consent_sharing: boolean
          consent_truthful: boolean
          country_of_residence: string
          denomination: string | null
          education: string
          full_name: string
          gender: string
          genotype: string
          id: string
          lead_id: string
          occupation: string
          partner_preferences: Json
          payment_id: string
          photo_paths: string[]
          religion: string
          state_of_origin: string
          state_of_residence: string
          status: string
          submitted_at: string
        }
        Insert: {
          admin_notes?: string | null
          age: number
          bio: string
          consent_sharing: boolean
          consent_truthful: boolean
          country_of_residence?: string
          denomination?: string | null
          education: string
          full_name: string
          gender: string
          genotype: string
          id?: string
          lead_id: string
          occupation: string
          partner_preferences?: Json
          payment_id: string
          photo_paths: string[]
          religion: string
          state_of_origin: string
          state_of_residence: string
          status?: string
          submitted_at?: string
        }
        Update: {
          admin_notes?: string | null
          age?: number
          bio?: string
          consent_sharing?: boolean
          consent_truthful?: boolean
          country_of_residence?: string
          denomination?: string | null
          education?: string
          full_name?: string
          gender?: string
          genotype?: string
          id?: string
          lead_id?: string
          occupation?: string
          partner_preferences?: Json
          payment_id?: string
          photo_paths?: string[]
          religion?: string
          state_of_origin?: string
          state_of_residence?: string
          status?: string
          submitted_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: true
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_events: {
        Row: {
          event_id: string
          event_type: string
          payload: Json
          processed: boolean
          received_at: string
        }
        Insert: {
          event_id: string
          event_type: string
          payload: Json
          processed?: boolean
          received_at?: string
        }
        Update: {
          event_id?: string
          event_type?: string
          payload?: Json
          processed?: boolean
          received_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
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
