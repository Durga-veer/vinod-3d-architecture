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
      ai_requests: {
        Row: {
          client_key: string | null
          created_at: string
          feature: string
          id: string
          input_chars: number
          ok: boolean
          output_chars: number
          user_id: string | null
        }
        Insert: {
          client_key?: string | null
          created_at?: string
          feature: string
          id?: string
          input_chars?: number
          ok?: boolean
          output_chars?: number
          user_id?: string | null
        }
        Update: {
          client_key?: string | null
          created_at?: string
          feature?: string
          id?: string
          input_chars?: number
          ok?: boolean
          output_chars?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      client_projects: {
        Row: {
          client_user_id: string | null
          contract_value: number | null
          created_at: string
          id: string
          location: string | null
          quote_id: string | null
          stage: string
          start_date: string | null
          summary: string | null
          target_handover: string | null
          title: string
          updated_at: string
        }
        Insert: {
          client_user_id?: string | null
          contract_value?: number | null
          created_at?: string
          id?: string
          location?: string | null
          quote_id?: string | null
          stage?: string
          start_date?: string | null
          summary?: string | null
          target_handover?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          client_user_id?: string | null
          contract_value?: number | null
          created_at?: string
          id?: string
          location?: string | null
          quote_id?: string | null
          stage?: string
          start_date?: string | null
          summary?: string | null
          target_handover?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_projects_client_user_id_fkey"
            columns: ["client_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_projects_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      enquiry_leads: {
        Row: {
          created_at: string
          details: string | null
          id: string
          name: string
          phone: string
          project_type: string
          status: string
        }
        Insert: {
          created_at?: string
          details?: string | null
          id?: string
          name: string
          phone: string
          project_type: string
          status?: string
        }
        Update: {
          created_at?: string
          details?: string | null
          id?: string
          name?: string
          phone?: string
          project_type?: string
          status?: string
        }
        Relationships: []
      }
      portfolio_projects: {
        Row: {
          category: string
          created_at: string
          description: string
          id: string
          image_path: string | null
          is_published: boolean
          location: string
          scale: string
          sort_order: number
          title: string
          updated_at: string
          value_label: string
        }
        Insert: {
          category: string
          created_at?: string
          description: string
          id?: string
          image_path?: string | null
          is_published?: boolean
          location: string
          scale: string
          sort_order?: number
          title: string
          updated_at?: string
          value_label: string
        }
        Update: {
          category?: string
          created_at?: string
          description?: string
          id?: string
          image_path?: string | null
          is_published?: boolean
          location?: string
          scale?: string
          sort_order?: number
          title?: string
          updated_at?: string
          value_label?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          phone: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      project_documents: {
        Row: {
          category: string
          created_at: string
          file_url: string
          id: string
          project_id: string
          title: string
        }
        Insert: {
          category?: string
          created_at?: string
          file_url: string
          id?: string
          project_id: string
          title: string
        }
        Update: {
          category?: string
          created_at?: string
          file_url?: string
          id?: string
          project_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_documents_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "client_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_milestones: {
        Row: {
          completed_on: string | null
          id: string
          notes: string | null
          planned_date: string | null
          project_id: string
          sort_order: number
          stage: string
          title: string
        }
        Insert: {
          completed_on?: string | null
          id?: string
          notes?: string | null
          planned_date?: string | null
          project_id: string
          sort_order?: number
          stage: string
          title: string
        }
        Update: {
          completed_on?: string | null
          id?: string
          notes?: string | null
          planned_date?: string | null
          project_id?: string
          sort_order?: number
          stage?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_milestones_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "client_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_payments: {
        Row: {
          amount: number
          created_at: string
          due_date: string | null
          id: string
          label: string
          paid_on: string | null
          payment_ref: string | null
          project_id: string
          sort_order: number
          stage: string | null
        }
        Insert: {
          amount: number
          created_at?: string
          due_date?: string | null
          id?: string
          label: string
          paid_on?: string | null
          payment_ref?: string | null
          project_id: string
          sort_order?: number
          stage?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          due_date?: string | null
          id?: string
          label?: string
          paid_on?: string | null
          payment_ref?: string | null
          project_id?: string
          sort_order?: number
          stage?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "project_payments_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "client_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_photos: {
        Row: {
          caption: string | null
          created_at: string
          id: string
          project_id: string
          storage_path: string
          update_id: string | null
          visible_to_client: boolean
        }
        Insert: {
          caption?: string | null
          created_at?: string
          id?: string
          project_id: string
          storage_path: string
          update_id?: string | null
          visible_to_client?: boolean
        }
        Update: {
          caption?: string | null
          created_at?: string
          id?: string
          project_id?: string
          storage_path?: string
          update_id?: string | null
          visible_to_client?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "project_photos_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "client_projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_photos_update_id_fkey"
            columns: ["update_id"]
            isOneToOne: false
            referencedRelation: "project_updates"
            referencedColumns: ["id"]
          },
        ]
      }
      project_updates: {
        Row: {
          author_id: string | null
          body: string
          created_at: string
          id: string
          project_id: string
          stage: string | null
          visible_to_client: boolean
        }
        Insert: {
          author_id?: string | null
          body: string
          created_at?: string
          id?: string
          project_id: string
          stage?: string | null
          visible_to_client?: boolean
        }
        Update: {
          author_id?: string | null
          body?: string
          created_at?: string
          id?: string
          project_id?: string
          stage?: string | null
          visible_to_client?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "project_updates_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_updates_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "client_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_items: {
        Row: {
          description: string
          id: string
          quantity: number
          quote_id: string
          rate: number
          sort_order: number
          unit: string
        }
        Insert: {
          description: string
          id?: string
          quantity: number
          quote_id: string
          rate: number
          sort_order?: number
          unit: string
        }
        Update: {
          description?: string
          id?: string
          quantity?: number
          quote_id?: string
          rate?: number
          sort_order?: number
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "quote_items_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      quotes: {
        Row: {
          accepted_at: string | null
          built_up_area: number | null
          client_email: string | null
          client_name: string
          client_phone: string
          created_at: string
          created_by: string | null
          discount: number
          gst_percent: number
          id: string
          lead_id: string | null
          project_type: string
          quote_number: string
          sent_at: string | null
          site_location: string | null
          status: string
          terms: string | null
          updated_at: string
          valid_until: string | null
        }
        Insert: {
          accepted_at?: string | null
          built_up_area?: number | null
          client_email?: string | null
          client_name: string
          client_phone: string
          created_at?: string
          created_by?: string | null
          discount?: number
          gst_percent?: number
          id?: string
          lead_id?: string | null
          project_type: string
          quote_number: string
          sent_at?: string | null
          site_location?: string | null
          status?: string
          terms?: string | null
          updated_at?: string
          valid_until?: string | null
        }
        Update: {
          accepted_at?: string | null
          built_up_area?: number | null
          client_email?: string | null
          client_name?: string
          client_phone?: string
          created_at?: string
          created_by?: string | null
          discount?: number
          gst_percent?: number
          id?: string
          lead_id?: string | null
          project_type?: string
          quote_number?: string
          sent_at?: string | null
          site_location?: string | null
          status?: string
          terms?: string | null
          updated_at?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quotes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "enquiry_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_cards: {
        Row: {
          base_months: number
          months_per_1000: number
          project_type: string
          rate_hi: number
          rate_lo: number
          updated_at: string
        }
        Insert: {
          base_months: number
          months_per_1000: number
          project_type: string
          rate_hi: number
          rate_lo: number
          updated_at?: string
        }
        Update: {
          base_months?: number
          months_per_1000?: number
          project_type?: string
          rate_hi?: number
          rate_lo?: number
          updated_at?: string
        }
        Relationships: []
      }
      site_events: {
        Row: {
          created_at: string
          device: string
          id: string
          name: string
          path: string
          referrer_host: string | null
          session_id: string
          utm_campaign: string | null
          utm_medium: string | null
          utm_source: string | null
        }
        Insert: {
          created_at?: string
          device: string
          id?: string
          name: string
          path: string
          referrer_host?: string | null
          session_id: string
          utm_campaign?: string | null
          utm_medium?: string | null
          utm_source?: string | null
        }
        Update: {
          created_at?: string
          device?: string
          id?: string
          name?: string
          path?: string
          referrer_host?: string | null
          session_id?: string
          utm_campaign?: string | null
          utm_medium?: string | null
          utm_source?: string | null
        }
        Relationships: []
      }
      site_settings: {
        Row: {
          id: number
          phone: string
          phone_label: string
          show_ghmc_badge: boolean
          show_warranty_badge: boolean
          updated_at: string
        }
        Insert: {
          id?: number
          phone: string
          phone_label: string
          show_ghmc_badge?: boolean
          show_warranty_badge?: boolean
          updated_at?: string
        }
        Update: {
          id?: number
          phone?: string
          phone_label?: string
          show_ghmc_badge?: boolean
          show_warranty_badge?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      site_event_breakdown: {
        Args: { _days: number }
        Returns: {
          dimension: string
          sessions: number
          value: string
        }[]
      }
      site_event_daily: {
        Args: { _days: number }
        Returns: {
          day: string
          events: number
          name: string
          sessions: number
        }[]
      }
    }
    Enums: {
      app_role: "admin" | "client"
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
    Enums: {
      app_role: ["admin", "client"],
    },
  },
} as const
