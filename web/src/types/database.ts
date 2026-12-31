export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      access_grants: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string | null
          granted_by: string | null
          id: string
          person_id: string
          reason: string | null
          request_id: string | null
          scope_id: string
          scope_type: Database["public"]["Enums"]["scope_type"]
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          granted_by?: string | null
          id?: string
          person_id: string
          reason?: string | null
          request_id?: string | null
          scope_id: string
          scope_type: Database["public"]["Enums"]["scope_type"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          granted_by?: string | null
          id?: string
          person_id?: string
          reason?: string | null
          request_id?: string | null
          scope_id?: string
          scope_type?: Database["public"]["Enums"]["scope_type"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "access_grants_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_grants_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_grants_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_grants_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "access_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_grants_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      access_requests: {
        Row: {
          created_at: string
          created_by: string | null
          decided_at: string | null
          decider_id: string | null
          decision_note: string | null
          grant_until: string | null
          id: string
          person_id: string
          reason: string
          scope_id: string
          scope_type: Database["public"]["Enums"]["scope_type"]
          status: Database["public"]["Enums"]["access_status"] | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decider_id?: string | null
          decision_note?: string | null
          grant_until?: string | null
          id?: string
          person_id: string
          reason: string
          scope_id: string
          scope_type: Database["public"]["Enums"]["scope_type"]
          status?: Database["public"]["Enums"]["access_status"] | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decider_id?: string | null
          decision_note?: string | null
          grant_until?: string | null
          id?: string
          person_id?: string
          reason?: string
          scope_id?: string
          scope_type?: Database["public"]["Enums"]["scope_type"]
          status?: Database["public"]["Enums"]["access_status"] | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "access_requests_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_requests_decider_id_fkey"
            columns: ["decider_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_requests_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_requests_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_accounts: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          brand_id: string
          connection_status:
            | Database["public"]["Enums"]["connection_status"]
            | null
          cpa_target: number | null
          cpl_target: number | null
          created_at: string
          created_by: string | null
          currency: string | null
          daily_cap: number | null
          external_id: string
          history_read_at: string | null
          id: string
          last_error: string | null
          last_synced_at: string | null
          monthly_budget: number | null
          name: string | null
          objective: Database["public"]["Enums"]["ad_objective"] | null
          owner_id: string | null
          platform: Database["public"]["Enums"]["ad_platform"]
          roas_floor: number | null
          time_zone: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          archived_by?: string | null
          brand_id: string
          connection_status?:
            | Database["public"]["Enums"]["connection_status"]
            | null
          cpa_target?: number | null
          cpl_target?: number | null
          created_at?: string
          created_by?: string | null
          currency?: string | null
          daily_cap?: number | null
          external_id: string
          history_read_at?: string | null
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          monthly_budget?: number | null
          name?: string | null
          objective?: Database["public"]["Enums"]["ad_objective"] | null
          owner_id?: string | null
          platform: Database["public"]["Enums"]["ad_platform"]
          roas_floor?: number | null
          time_zone?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          archived_at?: string | null
          archived_by?: string | null
          brand_id?: string
          connection_status?:
            | Database["public"]["Enums"]["connection_status"]
            | null
          cpa_target?: number | null
          cpl_target?: number | null
          created_at?: string
          created_by?: string | null
          currency?: string | null
          daily_cap?: number | null
          external_id?: string
          history_read_at?: string | null
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          monthly_budget?: number | null
          name?: string | null
          objective?: Database["public"]["Enums"]["ad_objective"] | null
          owner_id?: string | null
          platform?: Database["public"]["Enums"]["ad_platform"]
          roas_floor?: number | null
          time_zone?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ad_accounts_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_accounts_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_accounts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_accounts_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_accounts_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_campaigns: {
        Row: {
          ad_account_id: string
          created_at: string
          created_by: string | null
          daily_budget: number | null
          external_id: string
          id: string
          launched_on: string | null
          name: string | null
          objective: string | null
          planned_launch_on: string | null
          priority: boolean | null
          status: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          created_at?: string
          created_by?: string | null
          daily_budget?: number | null
          external_id: string
          id?: string
          launched_on?: string | null
          name?: string | null
          objective?: string | null
          planned_launch_on?: string | null
          priority?: boolean | null
          status?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          ad_account_id?: string
          created_at?: string
          created_by?: string | null
          daily_budget?: number | null
          external_id?: string
          id?: string
          launched_on?: string | null
          name?: string | null
          objective?: string | null
          planned_launch_on?: string | null
          priority?: boolean | null
          status?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ad_campaigns_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_campaigns_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_campaigns_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_change_log: {
        Row: {
          ad_account_id: string
          at: string
          campaign_id: string | null
          change: string
          changed_by: string | null
          created_at: string
          created_by: string | null
          expected_effect: string | null
          id: string
          reason: string
          result: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          at?: string
          campaign_id?: string | null
          change: string
          changed_by?: string | null
          created_at?: string
          created_by?: string | null
          expected_effect?: string | null
          id?: string
          reason: string
          result?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          ad_account_id?: string
          at?: string
          campaign_id?: string | null
          change?: string
          changed_by?: string | null
          created_at?: string
          created_by?: string | null
          expected_effect?: string | null
          id?: string
          reason?: string
          result?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ad_change_log_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_change_log_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "ad_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_change_log_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_change_log_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_change_log_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_creatives: {
        Row: {
          ad_account_id: string
          created_at: string
          created_by: string | null
          ctr_28d: number | null
          ctr_change_pct: number | null
          external_ad_id: string
          fatigued: boolean | null
          format: Database["public"]["Enums"]["creative_format"] | null
          frequency_7d: number | null
          id: string
          name: string | null
          results_28d: number | null
          spend_28d: number | null
          status: string | null
          studio_item_id: string | null
          thumbnail_url: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          created_at?: string
          created_by?: string | null
          ctr_28d?: number | null
          ctr_change_pct?: number | null
          external_ad_id: string
          fatigued?: boolean | null
          format?: Database["public"]["Enums"]["creative_format"] | null
          frequency_7d?: number | null
          id?: string
          name?: string | null
          results_28d?: number | null
          spend_28d?: number | null
          status?: string | null
          studio_item_id?: string | null
          thumbnail_url?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          ad_account_id?: string
          created_at?: string
          created_by?: string | null
          ctr_28d?: number | null
          ctr_change_pct?: number | null
          external_ad_id?: string
          fatigued?: boolean | null
          format?: Database["public"]["Enums"]["creative_format"] | null
          frequency_7d?: number | null
          id?: string
          name?: string | null
          results_28d?: number | null
          spend_28d?: number | null
          status?: string | null
          studio_item_id?: string | null
          thumbnail_url?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ad_creatives_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_creatives_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_creatives_studio_item_id_fkey"
            columns: ["studio_item_id"]
            isOneToOne: false
            referencedRelation: "studio_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_creatives_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_metrics_daily: {
        Row: {
          ad_account_id: string
          campaign_id: string | null
          clicks: number | null
          date: string
          frequency: number | null
          id: number
          impressions: number | null
          leads: number | null
          purchases: number | null
          qualified_leads: number | null
          results: number | null
          revenue: number | null
          search_impression_share: number | null
          spend: number | null
          synced_at: string | null
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          campaign_id?: string | null
          clicks?: number | null
          date: string
          frequency?: number | null
          id?: never
          impressions?: number | null
          leads?: number | null
          purchases?: number | null
          qualified_leads?: number | null
          results?: number | null
          revenue?: number | null
          search_impression_share?: number | null
          spend?: number | null
          synced_at?: string | null
        }
        Update: {
          ad_account_id?: string
          campaign_id?: string | null
          clicks?: number | null
          date?: string
          frequency?: number | null
          id?: never
          impressions?: number | null
          leads?: number | null
          purchases?: number | null
          qualified_leads?: number | null
          results?: number | null
          revenue?: number | null
          search_impression_share?: number | null
          spend?: number | null
          synced_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ad_metrics_daily_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_metrics_daily_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "ad_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_spend_intraday: {
        Row: {
          ad_account_id: string
          captured_at: string
          spend_today: number
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          captured_at: string
          spend_today: number
        }
        Update: {
          ad_account_id?: string
          captured_at?: string
          spend_today?: number
        }
        Relationships: [
          {
            foreignKeyName: "ad_spend_intraday_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      alert_events: {
        Row: {
          actor_id: string | null
          alert_id: string
          at: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          note: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          alert_id: string
          at?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          note?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          actor_id?: string | null
          alert_id?: string
          at?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          note?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "alert_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alert_events_alert_id_fkey"
            columns: ["alert_id"]
            isOneToOne: false
            referencedRelation: "alerts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alert_events_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alert_events_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      alert_rules: {
        Row: {
          code: string
          enabled: boolean | null
          escalation: Json | null
          manual_resolve: boolean | null
          name: string
          params: Json | null
          schedule: string
          severity: Database["public"]["Enums"]["severity"]
        }
        ComputedFields: never
        Insert: {
          code: string
          enabled?: boolean | null
          escalation?: Json | null
          manual_resolve?: boolean | null
          name: string
          params?: Json | null
          schedule: string
          severity: Database["public"]["Enums"]["severity"]
        }
        Update: {
          code?: string
          enabled?: boolean | null
          escalation?: Json | null
          manual_resolve?: boolean | null
          name?: string
          params?: Json | null
          schedule?: string
          severity?: Database["public"]["Enums"]["severity"]
        }
        Relationships: []
      }
      alerts: {
        Row: {
          ack_note: string | null
          acknowledged_at: string | null
          acknowledged_by: string | null
          brand_id: string | null
          created_at: string
          created_by: string | null
          dedupe_key: string
          department_id: string | null
          detail: string
          escalated_at: string | null
          escalation_level: number | null
          first_seen_at: string
          id: string
          last_seen_at: string
          link_path: string
          link_query: string | null
          owner_id: string
          record_id: string | null
          record_type: string
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          rule_code: string
          rule_owner_id: string | null
          severity: Database["public"]["Enums"]["severity"]
          snooze_seconds: number
          snoozed_until: string | null
          state: Database["public"]["Enums"]["alert_state"]
          task_id: string | null
          title: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          ack_note?: string | null
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          dedupe_key: string
          department_id?: string | null
          detail: string
          escalated_at?: string | null
          escalation_level?: number | null
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          link_path: string
          link_query?: string | null
          owner_id: string
          record_id?: string | null
          record_type: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          rule_code: string
          rule_owner_id?: string | null
          severity: Database["public"]["Enums"]["severity"]
          snooze_seconds?: number
          snoozed_until?: string | null
          state?: Database["public"]["Enums"]["alert_state"]
          task_id?: string | null
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          ack_note?: string | null
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          dedupe_key?: string
          department_id?: string | null
          detail?: string
          escalated_at?: string | null
          escalation_level?: number | null
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          link_path?: string
          link_query?: string | null
          owner_id?: string
          record_id?: string | null
          record_type?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          rule_code?: string
          rule_owner_id?: string | null
          severity?: Database["public"]["Enums"]["severity"]
          snooze_seconds?: number
          snoozed_until?: string | null
          state?: Database["public"]["Enums"]["alert_state"]
          task_id?: string | null
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "alerts_acknowledged_by_fkey"
            columns: ["acknowledged_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_rule_code_fkey"
            columns: ["rule_code"]
            isOneToOne: false
            referencedRelation: "alert_rules"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "alerts_rule_owner_id_fkey"
            columns: ["rule_owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      allowed_email_domains: {
        Row: {
          created_at: string
          created_by: string | null
          domain: string
          id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          domain: string
          id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          domain?: string
          id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "allowed_email_domains_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "allowed_email_domains_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      attachments: {
        Row: {
          checked_mime: string | null
          created_at: string
          created_by: string | null
          id: string
          mime: string | null
          name: string
          record_id: string
          record_type: string
          removed_at: string | null
          size_bytes: number | null
          storage_path: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          checked_mime?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          mime?: string | null
          name: string
          record_id: string
          record_type: string
          removed_at?: string | null
          size_bytes?: number | null
          storage_path: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          checked_mime?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          mime?: string | null
          name?: string
          record_id?: string
          record_type?: string
          removed_at?: string | null
          size_bytes?: number | null
          storage_path?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attachments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attachments_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          actor_role: Database["public"]["Enums"]["app_role"] | null
          after: Json | null
          at: string
          before: Json | null
          id: number
          ip: unknown
          record_id: string | null
          source: string | null
          table_name: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_role?: Database["public"]["Enums"]["app_role"] | null
          after?: Json | null
          at?: string
          before?: Json | null
          id?: never
          ip?: unknown
          record_id?: string | null
          source?: string | null
          table_name?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_role?: Database["public"]["Enums"]["app_role"] | null
          after?: Json | null
          at?: string
          before?: Json | null
          id?: never
          ip?: unknown
          record_id?: string | null
          source?: string | null
          table_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      blockers: {
        Row: {
          brand_id: string | null
          created_at: string
          created_by: string | null
          id: string
          impact: string | null
          needed_from_id: string | null
          next_action: string | null
          owner_id: string | null
          project_id: string | null
          raised_by: string | null
          required_by: string | null
          resolved_at: string | null
          review_on: string | null
          severity: Database["public"]["Enums"]["severity"] | null
          status: Database["public"]["Enums"]["blocker_status"] | null
          task_id: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          impact?: string | null
          needed_from_id?: string | null
          next_action?: string | null
          owner_id?: string | null
          project_id?: string | null
          raised_by?: string | null
          required_by?: string | null
          resolved_at?: string | null
          review_on?: string | null
          severity?: Database["public"]["Enums"]["severity"] | null
          status?: Database["public"]["Enums"]["blocker_status"] | null
          task_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          impact?: string | null
          needed_from_id?: string | null
          next_action?: string | null
          owner_id?: string | null
          project_id?: string | null
          raised_by?: string | null
          required_by?: string | null
          resolved_at?: string | null
          review_on?: string | null
          severity?: Database["public"]["Enums"]["severity"] | null
          status?: Database["public"]["Enums"]["blocker_status"] | null
          task_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "blockers_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blockers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blockers_needed_from_id_fkey"
            columns: ["needed_from_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blockers_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blockers_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blockers_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blockers_raised_by_fkey"
            columns: ["raised_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blockers_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blockers_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_contacts: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          brand_id: string
          created_at: string
          created_by: string | null
          designation: string | null
          email: string | null
          id: string
          is_approver: boolean | null
          is_billing: boolean | null
          is_decision_maker: boolean | null
          is_primary: boolean | null
          name: string
          phone: string | null
          receives_daily_report: boolean | null
          updated_at: string
          updated_by: string | null
          whatsapp_opt_in: boolean | null
          whatsapp_opt_in_at: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          archived_by?: string | null
          brand_id: string
          created_at?: string
          created_by?: string | null
          designation?: string | null
          email?: string | null
          id?: string
          is_approver?: boolean | null
          is_billing?: boolean | null
          is_decision_maker?: boolean | null
          is_primary?: boolean | null
          name: string
          phone?: string | null
          receives_daily_report?: boolean | null
          updated_at?: string
          updated_by?: string | null
          whatsapp_opt_in?: boolean | null
          whatsapp_opt_in_at?: string | null
        }
        Update: {
          archived_at?: string | null
          archived_by?: string | null
          brand_id?: string
          created_at?: string
          created_by?: string | null
          designation?: string | null
          email?: string | null
          id?: string
          is_approver?: boolean | null
          is_billing?: boolean | null
          is_decision_maker?: boolean | null
          is_primary?: boolean | null
          name?: string
          phone?: string | null
          receives_daily_report?: boolean | null
          updated_at?: string
          updated_by?: string | null
          whatsapp_opt_in?: boolean | null
          whatsapp_opt_in_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "brand_contacts_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_contacts_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_contacts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_contacts_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_links: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          brand_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: Database["public"]["Enums"]["link_kind"]
          label: string | null
          updated_at: string
          updated_by: string | null
          url: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          archived_by?: string | null
          brand_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: Database["public"]["Enums"]["link_kind"]
          label?: string | null
          updated_at?: string
          updated_by?: string | null
          url: string
        }
        Update: {
          archived_at?: string | null
          archived_by?: string | null
          brand_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["link_kind"]
          label?: string | null
          updated_at?: string
          updated_by?: string | null
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "brand_links_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_links_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_links_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_links_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_members: {
        Row: {
          brand_id: string
          created_at: string
          created_by: string | null
          department_id: string | null
          from_date: string
          id: string
          person_id: string
          role_on_brand: Database["public"]["Enums"]["member_role"]
          to_date: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          from_date?: string
          id?: string
          person_id: string
          role_on_brand: Database["public"]["Enums"]["member_role"]
          to_date?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand_id?: string
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          from_date?: string
          id?: string
          person_id?: string
          role_on_brand?: Database["public"]["Enums"]["member_role"]
          to_date?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "brand_members_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_members_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_members_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_members_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_members_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      brands: {
        Row: {
          account_manager_id: string
          city: string | null
          client_since: string | null
          created_at: string
          created_by: string | null
          crm_account_id: string | null
          drive_folder_url: string | null
          gstin: string | null
          health: Database["public"]["Enums"]["health"] | null
          health_reason: string | null
          health_since: string | null
          health_updated_at: string | null
          id: string
          industry: string | null
          kind: Database["public"]["Enums"]["brand_kind"]
          legal_name: string | null
          name: string
          next_review_on: string | null
          notes: string | null
          opportunity_id: string | null
          review_cadence_months: number | null
          sector_id: string | null
          slug: string
          status: Database["public"]["Enums"]["brand_status"]
          updated_at: string
          updated_by: string | null
          website: string | null
        }
        ComputedFields: never
        Insert: {
          account_manager_id: string
          city?: string | null
          client_since?: string | null
          created_at?: string
          created_by?: string | null
          crm_account_id?: string | null
          drive_folder_url?: string | null
          gstin?: string | null
          health?: Database["public"]["Enums"]["health"] | null
          health_reason?: string | null
          health_since?: string | null
          health_updated_at?: string | null
          id?: string
          industry?: string | null
          kind?: Database["public"]["Enums"]["brand_kind"]
          legal_name?: string | null
          name: string
          next_review_on?: string | null
          notes?: string | null
          opportunity_id?: string | null
          review_cadence_months?: number | null
          sector_id?: string | null
          slug: string
          status?: Database["public"]["Enums"]["brand_status"]
          updated_at?: string
          updated_by?: string | null
          website?: string | null
        }
        Update: {
          account_manager_id?: string
          city?: string | null
          client_since?: string | null
          created_at?: string
          created_by?: string | null
          crm_account_id?: string | null
          drive_folder_url?: string | null
          gstin?: string | null
          health?: Database["public"]["Enums"]["health"] | null
          health_reason?: string | null
          health_since?: string | null
          health_updated_at?: string | null
          id?: string
          industry?: string | null
          kind?: Database["public"]["Enums"]["brand_kind"]
          legal_name?: string | null
          name?: string
          next_review_on?: string | null
          notes?: string | null
          opportunity_id?: string | null
          review_cadence_months?: number | null
          sector_id?: string | null
          slug?: string
          status?: Database["public"]["Enums"]["brand_status"]
          updated_at?: string
          updated_by?: string | null
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "brands_account_manager_id_fkey"
            columns: ["account_manager_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brands_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brands_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brands_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brands_sector_id_fkey"
            columns: ["sector_id"]
            isOneToOne: false
            referencedRelation: "sectors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brands_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      budget_plans: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          brand_id: string
          created_at: string
          created_by: string | null
          id: string
          month: string
          splits: NonNullable<Json>
          status: string | null
          total: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          brand_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          month: string
          splits: NonNullable<Json>
          status?: string | null
          total: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          brand_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          month?: string
          splits?: NonNullable<Json>
          status?: string | null
          total?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "budget_plans_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_plans_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_plans_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_plans_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      business_units: {
        Row: {
          active: boolean | null
          code: string
          created_at: string
          created_by: string | null
          head_person_id: string | null
          id: string
          name: string
          sort: number | null
          tagline: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          code: string
          created_at?: string
          created_by?: string | null
          head_person_id?: string | null
          id?: string
          name: string
          sort?: number | null
          tagline?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active?: boolean | null
          code?: string
          created_at?: string
          created_by?: string | null
          head_person_id?: string | null
          id?: string
          name?: string
          sort?: number | null
          tagline?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_units_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_units_head_person_id_fkey"
            columns: ["head_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_units_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_busy: {
        Row: {
          cleared_at: string | null
          created_at: string
          created_by: string | null
          ends_at: string
          gcal_event_id: string
          id: string
          person_id: string
          starts_at: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          cleared_at?: string | null
          created_at?: string
          created_by?: string | null
          ends_at: string
          gcal_event_id: string
          id?: string
          person_id: string
          starts_at: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          cleared_at?: string | null
          created_at?: string
          created_by?: string | null
          ends_at?: string
          gcal_event_id?: string
          id?: string
          person_id?: string
          starts_at?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "calendar_busy_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_busy_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_busy_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      calls: {
        Row: {
          brand_id: string | null
          created_at: string
          created_by: string | null
          decisions: string | null
          held_at: string | null
          id: string
          kind: Database["public"]["Enums"]["call_kind"]
          meeting_id: string | null
          next_action: string | null
          next_follow_up_at: string | null
          notes: Json | null
          notes_complete: boolean | null
          notes_submitted_at: string | null
          opportunity_id: string | null
          owner_id: string | null
          scheduled_at: string
          status: Database["public"]["Enums"]["call_status"]
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          decisions?: string | null
          held_at?: string | null
          id?: string
          kind: Database["public"]["Enums"]["call_kind"]
          meeting_id?: string | null
          next_action?: string | null
          next_follow_up_at?: string | null
          notes?: Json | null
          notes_complete?: boolean | null
          notes_submitted_at?: string | null
          opportunity_id?: string | null
          owner_id?: string | null
          scheduled_at: string
          status?: Database["public"]["Enums"]["call_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          decisions?: string | null
          held_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["call_kind"]
          meeting_id?: string | null
          next_action?: string | null
          next_follow_up_at?: string | null
          notes?: Json | null
          notes_complete?: boolean | null
          notes_submitted_at?: string | null
          opportunity_id?: string | null
          owner_id?: string | null
          scheduled_at?: string
          status?: Database["public"]["Enums"]["call_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "calls_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_creators: {
        Row: {
          approved: boolean | null
          campaign_id: string
          clicks: number | null
          created_at: string
          created_by: string | null
          creator_id: string
          deliverables: string | null
          disclosure_ok: boolean | null
          due_on: string | null
          engagements: number | null
          fee: number | null
          id: string
          leads: number | null
          live_url: string | null
          reach: number | null
          received_on: string | null
          rights_doc_url: string | null
          status: Database["public"]["Enums"]["creator_status"]
          updated_at: string
          updated_by: string | null
          usage_rights_until: string | null
        }
        ComputedFields: never
        Insert: {
          approved?: boolean | null
          campaign_id: string
          clicks?: number | null
          created_at?: string
          created_by?: string | null
          creator_id: string
          deliverables?: string | null
          disclosure_ok?: boolean | null
          due_on?: string | null
          engagements?: number | null
          fee?: number | null
          id?: string
          leads?: number | null
          live_url?: string | null
          reach?: number | null
          received_on?: string | null
          rights_doc_url?: string | null
          status?: Database["public"]["Enums"]["creator_status"]
          updated_at?: string
          updated_by?: string | null
          usage_rights_until?: string | null
        }
        Update: {
          approved?: boolean | null
          campaign_id?: string
          clicks?: number | null
          created_at?: string
          created_by?: string | null
          creator_id?: string
          deliverables?: string | null
          disclosure_ok?: boolean | null
          due_on?: string | null
          engagements?: number | null
          fee?: number | null
          id?: string
          leads?: number | null
          live_url?: string | null
          reach?: number | null
          received_on?: string | null
          rights_doc_url?: string | null
          status?: Database["public"]["Enums"]["creator_status"]
          updated_at?: string
          updated_by?: string | null
          usage_rights_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_creators_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "influencer_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_creators_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_creators_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_creators_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "creators_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_creators_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      candidate_stages: {
        Row: {
          candidate_id: string
          created_at: string
          created_by: string | null
          from_stage: Database["public"]["Enums"]["candidate_stage"] | null
          id: string
          moved_at: string
          moved_by: string | null
          note: string | null
          to_stage: Database["public"]["Enums"]["candidate_stage"]
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          candidate_id: string
          created_at?: string
          created_by?: string | null
          from_stage?: Database["public"]["Enums"]["candidate_stage"] | null
          id?: string
          moved_at?: string
          moved_by?: string | null
          note?: string | null
          to_stage: Database["public"]["Enums"]["candidate_stage"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          candidate_id?: string
          created_at?: string
          created_by?: string | null
          from_stage?: Database["public"]["Enums"]["candidate_stage"] | null
          id?: string
          moved_at?: string
          moved_by?: string | null
          note?: string | null
          to_stage?: Database["public"]["Enums"]["candidate_stage"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "candidate_stages_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: false
            referencedRelation: "candidates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_stages_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: false
            referencedRelation: "candidates_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_stages_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_stages_moved_by_fkey"
            columns: ["moved_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_stages_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      candidates: {
        Row: {
          cleared_at: string | null
          consent_on: string | null
          created_at: string
          created_by: string | null
          email: string | null
          id: string
          joined: boolean | null
          joining_on: string | null
          name: string
          offer_accepted: boolean | null
          offer_issued_on: string | null
          owner_id: string | null
          requisition_id: string
          source: string | null
          stage: Database["public"]["Enums"]["candidate_stage"] | null
          stage_at: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          cleared_at?: string | null
          consent_on?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          id?: string
          joined?: boolean | null
          joining_on?: string | null
          name: string
          offer_accepted?: boolean | null
          offer_issued_on?: string | null
          owner_id?: string | null
          requisition_id: string
          source?: string | null
          stage?: Database["public"]["Enums"]["candidate_stage"] | null
          stage_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          cleared_at?: string | null
          consent_on?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          id?: string
          joined?: boolean | null
          joining_on?: string | null
          name?: string
          offer_accepted?: boolean | null
          offer_issued_on?: string | null
          owner_id?: string | null
          requisition_id?: string
          source?: string | null
          stage?: Database["public"]["Enums"]["candidate_stage"] | null
          stage_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "candidates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidates_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidates_requisition_id_fkey"
            columns: ["requisition_id"]
            isOneToOne: false
            referencedRelation: "requisitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_members: {
        Row: {
          chat_id: string
          joined_at: string
          last_read_at: string | null
          left_at: string | null
          muted: boolean
          person_id: string
          role: Database["public"]["Enums"]["chat_role"]
        }
        ComputedFields: never
        Insert: {
          chat_id: string
          joined_at?: string
          last_read_at?: string | null
          left_at?: string | null
          muted?: boolean
          person_id: string
          role?: Database["public"]["Enums"]["chat_role"]
        }
        Update: {
          chat_id?: string
          joined_at?: string
          last_read_at?: string | null
          left_at?: string | null
          muted?: boolean
          person_id?: string
          role?: Database["public"]["Enums"]["chat_role"]
        }
        Relationships: [
          {
            foreignKeyName: "chat_members_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "chats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_members_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_messages: {
        Row: {
          attachments: Json | null
          author_id: string
          body: string
          chat_id: string
          created_at: string
          created_by: string | null
          edited_at: string | null
          id: string
          kind: Database["public"]["Enums"]["message_kind"]
          mentions: string[] | null
          original_body: string | null
          removed_at: string | null
          removed_content: Json | null
          reply_to_id: string | null
          system_event: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          attachments?: Json | null
          author_id: string
          body: string
          chat_id: string
          created_at?: string
          created_by?: string | null
          edited_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["message_kind"]
          mentions?: string[] | null
          original_body?: string | null
          removed_at?: string | null
          removed_content?: Json | null
          reply_to_id?: string | null
          system_event?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          attachments?: Json | null
          author_id?: string
          body?: string
          chat_id?: string
          created_at?: string
          created_by?: string | null
          edited_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["message_kind"]
          mentions?: string[] | null
          original_body?: string | null
          removed_at?: string | null
          removed_content?: Json | null
          reply_to_id?: string | null
          system_event?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chat_messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_messages_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "chats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_messages_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "chat_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_messages_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      chats: {
        Row: {
          created_at: string
          created_by: string | null
          direct_key: string | null
          id: string
          kind: Database["public"]["Enums"]["chat_kind"]
          last_message_at: string | null
          name: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          direct_key?: string | null
          id?: string
          kind: Database["public"]["Enums"]["chat_kind"]
          last_message_at?: string | null
          name?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          direct_key?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["chat_kind"]
          last_message_at?: string | null
          name?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chats_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chats_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      client_issues: {
        Row: {
          brand_id: string
          channel: Database["public"]["Enums"]["contact_channel"] | null
          created_at: string
          created_by: string | null
          department_id: string | null
          due_at: string | null
          earlier_rounds: Json | null
          id: string
          owner_id: string | null
          raised_on: string
          reopened_at: string | null
          resolved_at: string | null
          responded_at: string | null
          severity: Database["public"]["Enums"]["severity"] | null
          status: Database["public"]["Enums"]["issue_status"] | null
          summary: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          channel?: Database["public"]["Enums"]["contact_channel"] | null
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          due_at?: string | null
          earlier_rounds?: Json | null
          id?: string
          owner_id?: string | null
          raised_on: string
          reopened_at?: string | null
          resolved_at?: string | null
          responded_at?: string | null
          severity?: Database["public"]["Enums"]["severity"] | null
          status?: Database["public"]["Enums"]["issue_status"] | null
          summary: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand_id?: string
          channel?: Database["public"]["Enums"]["contact_channel"] | null
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          due_at?: string | null
          earlier_rounds?: Json | null
          id?: string
          owner_id?: string | null
          raised_on?: string
          reopened_at?: string | null
          resolved_at?: string | null
          responded_at?: string | null
          severity?: Database["public"]["Enums"]["severity"] | null
          status?: Database["public"]["Enums"]["issue_status"] | null
          summary?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_issues_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_issues_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_issues_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_issues_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_issues_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      client_report_deliveries: {
        Row: {
          address_key: string | null
          attempts: number
          brand_id: string
          channel: string
          contact_id: string
          created_at: string
          created_by: string | null
          delivered_at: string | null
          detail: string | null
          id: string
          message_key: string | null
          next_at: string | null
          provider: string | null
          read_at: string | null
          report_id: string
          revision: number
          sent_at: string | null
          state: Database["public"]["Enums"]["delivery_state"]
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          address_key?: string | null
          attempts?: number
          brand_id: string
          channel: string
          contact_id: string
          created_at?: string
          created_by?: string | null
          delivered_at?: string | null
          detail?: string | null
          id?: string
          message_key?: string | null
          next_at?: string | null
          provider?: string | null
          read_at?: string | null
          report_id: string
          revision?: number
          sent_at?: string | null
          state?: Database["public"]["Enums"]["delivery_state"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          address_key?: string | null
          attempts?: number
          brand_id?: string
          channel?: string
          contact_id?: string
          created_at?: string
          created_by?: string | null
          delivered_at?: string | null
          detail?: string | null
          id?: string
          message_key?: string | null
          next_at?: string | null
          provider?: string | null
          read_at?: string | null
          report_id?: string
          revision?: number
          sent_at?: string | null
          state?: Database["public"]["Enums"]["delivery_state"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_report_deliveries_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_report_deliveries_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "brand_contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_report_deliveries_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "brand_contacts_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_report_deliveries_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_report_deliveries_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "client_reports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_report_deliveries_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      client_reports: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          brand_id: string
          channel: string | null
          created_at: string
          created_by: string | null
          data: Json | null
          data_at: string | null
          due_at: string
          file_url: string | null
          id: string
          kind: Database["public"]["Enums"]["report_kind"]
          period_end: string
          period_start: string
          revision: number
          sent_at: string | null
          service_code: string | null
          status: string
          status_note: string | null
          summary: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          brand_id: string
          channel?: string | null
          created_at?: string
          created_by?: string | null
          data?: Json | null
          data_at?: string | null
          due_at: string
          file_url?: string | null
          id?: string
          kind: Database["public"]["Enums"]["report_kind"]
          period_end: string
          period_start: string
          revision?: number
          sent_at?: string | null
          service_code?: string | null
          status?: string
          status_note?: string | null
          summary?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          brand_id?: string
          channel?: string | null
          created_at?: string
          created_by?: string | null
          data?: Json | null
          data_at?: string | null
          due_at?: string
          file_url?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["report_kind"]
          period_end?: string
          period_start?: string
          revision?: number
          sent_at?: string | null
          service_code?: string | null
          status?: string
          status_note?: string | null
          summary?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_reports_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_reports_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_reports_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_reports_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      competitor_snapshots: {
        Row: {
          active_ads_google: number | null
          active_ads_meta: number | null
          captured_on: string
          channels: string[] | null
          competitor_id: string
          created_at: string
          created_by: string | null
          differentiators: string | null
          id: string
          main_formats: string[] | null
          posts_per_week: number | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          active_ads_google?: number | null
          active_ads_meta?: number | null
          captured_on: string
          channels?: string[] | null
          competitor_id: string
          created_at?: string
          created_by?: string | null
          differentiators?: string | null
          id?: string
          main_formats?: string[] | null
          posts_per_week?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active_ads_google?: number | null
          active_ads_meta?: number | null
          captured_on?: string
          channels?: string[] | null
          competitor_id?: string
          created_at?: string
          created_by?: string | null
          differentiators?: string | null
          id?: string
          main_formats?: string[] | null
          posts_per_week?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "competitor_snapshots_competitor_id_fkey"
            columns: ["competitor_id"]
            isOneToOne: false
            referencedRelation: "competitors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competitor_snapshots_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competitor_snapshots_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      competitors: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          brand_id: string
          created_at: string
          created_by: string | null
          google_advertiser_id: string | null
          id: string
          meta_page_id: string | null
          name: string
          notes: string | null
          updated_at: string
          updated_by: string | null
          website: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          archived_by?: string | null
          brand_id: string
          created_at?: string
          created_by?: string | null
          google_advertiser_id?: string | null
          id?: string
          meta_page_id?: string | null
          name: string
          notes?: string | null
          updated_at?: string
          updated_by?: string | null
          website?: string | null
        }
        Update: {
          archived_at?: string | null
          archived_by?: string | null
          brand_id?: string
          created_at?: string
          created_by?: string | null
          google_advertiser_id?: string | null
          id?: string
          meta_page_id?: string | null
          name?: string
          notes?: string | null
          updated_at?: string
          updated_by?: string | null
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "competitors_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competitors_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competitors_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competitors_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      content_items: {
        Row: {
          asset_url: string | null
          brand_id: string
          caption: string | null
          client_approved_at: string | null
          content_version: number
          created_at: string
          created_by: string | null
          designer_id: string | null
          engagements: number | null
          external_post_id: string | null
          format: Database["public"]["Enums"]["content_format"]
          id: string
          owner_id: string
          planned_publish_at: string
          publish_correct: boolean | null
          published_at: string | null
          published_url: string | null
          qc_checklist: Json | null
          qc_late_reason: string | null
          qc_passed_at: string | null
          qc_passed_by: string | null
          reach: number | null
          social_account_id: string | null
          sow_item_id: string | null
          status: Database["public"]["Enums"]["content_status"]
          studio_item_id: string | null
          title: string
          updated_at: string
          updated_by: string | null
          views: number | null
          worker_ids: string[] | null
        }
        ComputedFields: never
        Insert: {
          asset_url?: string | null
          brand_id: string
          caption?: string | null
          client_approved_at?: string | null
          content_version?: number
          created_at?: string
          created_by?: string | null
          designer_id?: string | null
          engagements?: number | null
          external_post_id?: string | null
          format: Database["public"]["Enums"]["content_format"]
          id?: string
          owner_id: string
          planned_publish_at: string
          publish_correct?: boolean | null
          published_at?: string | null
          published_url?: string | null
          qc_checklist?: Json | null
          qc_late_reason?: string | null
          qc_passed_at?: string | null
          qc_passed_by?: string | null
          reach?: number | null
          social_account_id?: string | null
          sow_item_id?: string | null
          status?: Database["public"]["Enums"]["content_status"]
          studio_item_id?: string | null
          title: string
          updated_at?: string
          updated_by?: string | null
          views?: number | null
          worker_ids?: string[] | null
        }
        Update: {
          asset_url?: string | null
          brand_id?: string
          caption?: string | null
          client_approved_at?: string | null
          content_version?: number
          created_at?: string
          created_by?: string | null
          designer_id?: string | null
          engagements?: number | null
          external_post_id?: string | null
          format?: Database["public"]["Enums"]["content_format"]
          id?: string
          owner_id?: string
          planned_publish_at?: string
          publish_correct?: boolean | null
          published_at?: string | null
          published_url?: string | null
          qc_checklist?: Json | null
          qc_late_reason?: string | null
          qc_passed_at?: string | null
          qc_passed_by?: string | null
          reach?: number | null
          social_account_id?: string | null
          sow_item_id?: string | null
          status?: Database["public"]["Enums"]["content_status"]
          studio_item_id?: string | null
          title?: string
          updated_at?: string
          updated_by?: string | null
          views?: number | null
          worker_ids?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "content_items_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_items_designer_id_fkey"
            columns: ["designer_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_items_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_items_qc_passed_by_fkey"
            columns: ["qc_passed_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_items_social_account_id_fkey"
            columns: ["social_account_id"]
            isOneToOne: false
            referencedRelation: "social_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_items_sow_item_id_fkey"
            columns: ["sow_item_id"]
            isOneToOne: false
            referencedRelation: "sow_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_items_studio_item_id_fkey"
            columns: ["studio_item_id"]
            isOneToOne: false
            referencedRelation: "studio_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_items_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_services: {
        Row: {
          contract_id: string
          created_at: string
          created_by: string | null
          end_on: string | null
          id: string
          monthly_fee: number | null
          one_time_fee: number | null
          service_id: string
          start_on: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          contract_id: string
          created_at?: string
          created_by?: string | null
          end_on?: string | null
          id?: string
          monthly_fee?: number | null
          one_time_fee?: number | null
          service_id: string
          start_on?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          contract_id?: string
          created_at?: string
          created_by?: string | null
          end_on?: string | null
          id?: string
          monthly_fee?: number | null
          one_time_fee?: number | null
          service_id?: string
          start_on?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contract_services_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_services_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_services_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_services_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_services_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      contracts: {
        Row: {
          approved_by: string | null
          below_billing_rule: boolean | null
          brand_id: string
          created_at: string
          created_by: string | null
          end_decided_at: string | null
          end_on: string | null
          end_reason: string | null
          ended_at: string | null
          gst_rate: number | null
          id: string
          imported_on: string | null
          monthly_fee: number | null
          number: string | null
          one_time_fee: number | null
          opportunity_id: string | null
          paused_on: string | null
          payment_terms_days: number | null
          performance_terms: Json | null
          pricing_model: Database["public"]["Enums"]["pricing_model"]
          renewal_on: string | null
          signed_deed_url: string | null
          signed_on: string | null
          start_on: string
          status: Database["public"]["Enums"]["contract_status"]
          status_on: string | null
          status_reason: string | null
          term_months: number | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          approved_by?: string | null
          below_billing_rule?: boolean | null
          brand_id: string
          created_at?: string
          created_by?: string | null
          end_decided_at?: string | null
          end_on?: string | null
          end_reason?: string | null
          ended_at?: string | null
          gst_rate?: number | null
          id?: string
          imported_on?: string | null
          monthly_fee?: number | null
          number?: string | null
          one_time_fee?: number | null
          opportunity_id?: string | null
          paused_on?: string | null
          payment_terms_days?: number | null
          performance_terms?: Json | null
          pricing_model: Database["public"]["Enums"]["pricing_model"]
          renewal_on?: string | null
          signed_deed_url?: string | null
          signed_on?: string | null
          start_on: string
          status?: Database["public"]["Enums"]["contract_status"]
          status_on?: string | null
          status_reason?: string | null
          term_months?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          approved_by?: string | null
          below_billing_rule?: boolean | null
          brand_id?: string
          created_at?: string
          created_by?: string | null
          end_decided_at?: string | null
          end_on?: string | null
          end_reason?: string | null
          ended_at?: string | null
          gst_rate?: number | null
          id?: string
          imported_on?: string | null
          monthly_fee?: number | null
          number?: string | null
          one_time_fee?: number | null
          opportunity_id?: string | null
          paused_on?: string | null
          payment_terms_days?: number | null
          performance_terms?: Json | null
          pricing_model?: Database["public"]["Enums"]["pricing_model"]
          renewal_on?: string | null
          signed_deed_url?: string | null
          signed_on?: string | null
          start_on?: string
          status?: Database["public"]["Enums"]["contract_status"]
          status_on?: string | null
          status_reason?: string | null
          term_months?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contracts_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      creator_outreach: {
        Row: {
          at: string
          brand_id: string | null
          by_id: string | null
          campaign_id: string | null
          channel: Database["public"]["Enums"]["contact_channel"] | null
          created_at: string
          created_by: string | null
          creator_id: string
          follow_up_on: string | null
          id: string
          outcome: string | null
          responded: boolean | null
          responded_at: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          at?: string
          brand_id?: string | null
          by_id?: string | null
          campaign_id?: string | null
          channel?: Database["public"]["Enums"]["contact_channel"] | null
          created_at?: string
          created_by?: string | null
          creator_id: string
          follow_up_on?: string | null
          id?: string
          outcome?: string | null
          responded?: boolean | null
          responded_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          at?: string
          brand_id?: string | null
          by_id?: string | null
          campaign_id?: string | null
          channel?: Database["public"]["Enums"]["contact_channel"] | null
          created_at?: string
          created_by?: string | null
          creator_id?: string
          follow_up_on?: string | null
          id?: string
          outcome?: string | null
          responded?: boolean | null
          responded_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "creator_outreach_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creator_outreach_by_id_fkey"
            columns: ["by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creator_outreach_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "influencer_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creator_outreach_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creator_outreach_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creator_outreach_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "creators_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creator_outreach_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      creators: {
        Row: {
          avg_views: number | null
          categories: string[] | null
          city: string | null
          contact_email: string | null
          contact_phone: string | null
          created_at: string
          created_by: string | null
          engagement_rate: number | null
          followers: number | null
          handle: string
          id: string
          internal_score: number | null
          last_outreach_at: string | null
          manager_name: string | null
          name: string
          platform: Database["public"]["Enums"]["social_platform"]
          profile_url: string | null
          rate_card: Json | null
          sector_id: string
          status: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          avg_views?: number | null
          categories?: string[] | null
          city?: string | null
          contact_email?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by?: string | null
          engagement_rate?: number | null
          followers?: number | null
          handle: string
          id?: string
          internal_score?: number | null
          last_outreach_at?: string | null
          manager_name?: string | null
          name: string
          platform: Database["public"]["Enums"]["social_platform"]
          profile_url?: string | null
          rate_card?: Json | null
          sector_id: string
          status?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          avg_views?: number | null
          categories?: string[] | null
          city?: string | null
          contact_email?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by?: string | null
          engagement_rate?: number | null
          followers?: number | null
          handle?: string
          id?: string
          internal_score?: number | null
          last_outreach_at?: string | null
          manager_name?: string | null
          name?: string
          platform?: Database["public"]["Enums"]["social_platform"]
          profile_url?: string | null
          rate_card?: Json | null
          sector_id?: string
          status?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "creators_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creators_sector_id_fkey"
            columns: ["sector_id"]
            isOneToOne: false
            referencedRelation: "sectors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creators_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_update_items: {
        Row: {
          brand_id: string | null
          created_at: string
          created_by: string | null
          daily_update_id: string
          hours: number | null
          id: string
          removed_at: string | null
          task_id: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          daily_update_id: string
          hours?: number | null
          id?: string
          removed_at?: string | null
          task_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          daily_update_id?: string
          hours?: number | null
          id?: string
          removed_at?: string | null
          task_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "daily_update_items_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_update_items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_update_items_daily_update_id_fkey"
            columns: ["daily_update_id"]
            isOneToOne: false
            referencedRelation: "daily_update_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_update_items_daily_update_id_fkey"
            columns: ["daily_update_id"]
            isOneToOne: false
            referencedRelation: "daily_updates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_update_items_daily_update_id_fkey"
            columns: ["daily_update_id"]
            isOneToOne: false
            referencedRelation: "daily_updates_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_update_items_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_update_items_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_updates: {
        Row: {
          blocker: string | null
          completed: string | null
          created_at: string
          created_by: string | null
          dept_fields: Json | null
          id: string
          in_progress: string | null
          is_late: boolean | null
          next_step: string | null
          no_blocker: boolean | null
          pending: string | null
          person_id: string
          submitted_at: string | null
          updated_at: string
          updated_by: string | null
          work_date: string
        }
        ComputedFields: never
        Insert: {
          blocker?: string | null
          completed?: string | null
          created_at?: string
          created_by?: string | null
          dept_fields?: Json | null
          id?: string
          in_progress?: string | null
          is_late?: boolean | null
          next_step?: string | null
          no_blocker?: boolean | null
          pending?: string | null
          person_id: string
          submitted_at?: string | null
          updated_at?: string
          updated_by?: string | null
          work_date: string
        }
        Update: {
          blocker?: string | null
          completed?: string | null
          created_at?: string
          created_by?: string | null
          dept_fields?: Json | null
          id?: string
          in_progress?: string | null
          is_late?: boolean | null
          next_step?: string | null
          no_blocker?: boolean | null
          pending?: string | null
          person_id?: string
          submitted_at?: string | null
          updated_at?: string
          updated_by?: string | null
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_updates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_updates_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_updates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      decisions: {
        Row: {
          brand_id: string | null
          context: string | null
          created_at: string
          created_by: string | null
          decided_at: string | null
          decider_id: string
          decision: string | null
          id: string
          impact_if_delayed: string | null
          options: string | null
          owner_id: string | null
          recommendation: string | null
          required_by: string
          status: Database["public"]["Enums"]["decision_status"] | null
          title: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          context?: string | null
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decider_id: string
          decision?: string | null
          id?: string
          impact_if_delayed?: string | null
          options?: string | null
          owner_id?: string | null
          recommendation?: string | null
          required_by: string
          status?: Database["public"]["Enums"]["decision_status"] | null
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand_id?: string | null
          context?: string | null
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decider_id?: string
          decision?: string | null
          id?: string
          impact_if_delayed?: string | null
          options?: string | null
          owner_id?: string | null
          recommendation?: string | null
          required_by?: string
          status?: Database["public"]["Enums"]["decision_status"] | null
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "decisions_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_decider_id_fkey"
            columns: ["decider_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      defects: {
        Row: {
          created_at: string
          created_by: string | null
          due_on: string | null
          id: string
          owner_id: string | null
          project_id: string
          reported_on: string
          resolved_on: string | null
          severity: Database["public"]["Enums"]["severity"]
          status: string | null
          title: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          id?: string
          owner_id?: string | null
          project_id: string
          reported_on: string
          resolved_on?: string | null
          severity: Database["public"]["Enums"]["severity"]
          status?: string | null
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          id?: string
          owner_id?: string | null
          project_id?: string
          reported_on?: string
          resolved_on?: string | null
          severity?: Database["public"]["Enums"]["severity"]
          status?: string | null
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "defects_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "defects_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "defects_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "defects_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "defects_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      delegations: {
        Row: {
          covers: string[] | null
          created_at: string
          created_by: string | null
          ends_on: string
          from_person_id: string
          id: string
          starts_on: string
          to_person_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          covers?: string[] | null
          created_at?: string
          created_by?: string | null
          ends_on: string
          from_person_id: string
          id?: string
          starts_on: string
          to_person_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          covers?: string[] | null
          created_at?: string
          created_by?: string | null
          ends_on?: string
          from_person_id?: string
          id?: string
          starts_on?: string
          to_person_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "delegations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delegations_from_person_id_fkey"
            columns: ["from_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delegations_to_person_id_fkey"
            columns: ["to_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delegations_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      department_summaries: {
        Row: {
          blockers: string | null
          client_issues: string | null
          created_at: string
          created_by: string | null
          decisions_needed: string | null
          deliverables: string | null
          department_id: string
          id: string
          is_late: boolean | null
          milestones: string | null
          next_priorities: string | null
          submitted_at: string | null
          submitted_by: string | null
          updated_at: string
          updated_by: string | null
          week_start: string
        }
        ComputedFields: never
        Insert: {
          blockers?: string | null
          client_issues?: string | null
          created_at?: string
          created_by?: string | null
          decisions_needed?: string | null
          deliverables?: string | null
          department_id: string
          id?: string
          is_late?: boolean | null
          milestones?: string | null
          next_priorities?: string | null
          submitted_at?: string | null
          submitted_by?: string | null
          updated_at?: string
          updated_by?: string | null
          week_start: string
        }
        Update: {
          blockers?: string | null
          client_issues?: string | null
          created_at?: string
          created_by?: string | null
          decisions_needed?: string | null
          deliverables?: string | null
          department_id?: string
          id?: string
          is_late?: boolean | null
          milestones?: string | null
          next_priorities?: string | null
          submitted_at?: string | null
          submitted_by?: string | null
          updated_at?: string
          updated_by?: string | null
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "department_summaries_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "department_summaries_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "department_summaries_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "department_summaries_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      departments: {
        Row: {
          active: boolean | null
          code: string
          created_at: string
          created_by: string | null
          daily_update_fields: Json | null
          id: string
          lead_person_id: string | null
          name: string
          unit_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          code: string
          created_at?: string
          created_by?: string | null
          daily_update_fields?: Json | null
          id?: string
          lead_person_id?: string | null
          name: string
          unit_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active?: boolean | null
          code?: string
          created_at?: string
          created_by?: string | null
          daily_update_fields?: Json | null
          id?: string
          lead_person_id?: string | null
          name?: string
          unit_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "departments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "departments_lead_person_id_fkey"
            columns: ["lead_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "departments_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "business_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "departments_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_onboarding_items: {
        Row: {
          category: string | null
          created_at: string
          created_by: string | null
          done_at: string | null
          due_on: string | null
          id: string
          item: string
          owner_id: string | null
          person_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string
          created_by?: string | null
          done_at?: string | null
          due_on?: string | null
          id?: string
          item: string
          owner_id?: string | null
          person_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          category?: string | null
          created_at?: string
          created_by?: string | null
          done_at?: string | null
          due_on?: string | null
          id?: string
          item?: string
          owner_id?: string | null
          person_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employee_onboarding_items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_onboarding_items_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_onboarding_items_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_onboarding_items_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      evaluations: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          metric: string
          project_id: string
          release_id: string | null
          run_at: string
          target: number | null
          updated_at: string
          updated_by: string | null
          value: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          metric: string
          project_id: string
          release_id?: string | null
          run_at?: string
          target?: number | null
          updated_at?: string
          updated_by?: string | null
          value: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          metric?: string
          project_id?: string
          release_id?: string | null
          run_at?: string
          target?: number | null
          updated_at?: string
          updated_by?: string | null
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "evaluations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evaluations_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evaluations_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evaluations_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "releases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evaluations_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      growth_plans: {
        Row: {
          created_at: string
          created_by: string | null
          file_url: string | null
          id: string
          opportunity_id: string
          prepared_by: string | null
          presented_by: string | null
          presented_on: string | null
          proposed_actions: string | null
          status: string | null
          summary: string | null
          updated_at: string
          updated_by: string | null
          version: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          file_url?: string | null
          id?: string
          opportunity_id: string
          prepared_by?: string | null
          presented_by?: string | null
          presented_on?: string | null
          proposed_actions?: string | null
          status?: string | null
          summary?: string | null
          updated_at?: string
          updated_by?: string | null
          version?: number | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          file_url?: string | null
          id?: string
          opportunity_id?: string
          prepared_by?: string | null
          presented_by?: string | null
          presented_on?: string | null
          proposed_actions?: string | null
          status?: string | null
          summary?: string | null
          updated_at?: string
          updated_by?: string | null
          version?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "growth_plans_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "growth_plans_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "growth_plans_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "growth_plans_prepared_by_fkey"
            columns: ["prepared_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "growth_plans_presented_by_fkey"
            columns: ["presented_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "growth_plans_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      handoffs: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          ad_creative_id: string | null
          brand_id: string | null
          created_at: string
          created_by: string | null
          decline_reason: string | null
          due_on: string
          from_department_id: string
          id: string
          not_needed: boolean
          notes_complete: boolean | null
          requested_by: string | null
          status: Database["public"]["Enums"]["handoff_status"] | null
          studio_item_id: string | null
          task_id: string | null
          to_department_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          ad_creative_id?: string | null
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          decline_reason?: string | null
          due_on: string
          from_department_id: string
          id?: string
          not_needed?: boolean
          notes_complete?: boolean | null
          requested_by?: string | null
          status?: Database["public"]["Enums"]["handoff_status"] | null
          studio_item_id?: string | null
          task_id?: string | null
          to_department_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          ad_creative_id?: string | null
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          decline_reason?: string | null
          due_on?: string
          from_department_id?: string
          id?: string
          not_needed?: boolean
          notes_complete?: boolean | null
          requested_by?: string | null
          status?: Database["public"]["Enums"]["handoff_status"] | null
          studio_item_id?: string | null
          task_id?: string | null
          to_department_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "handoffs_accepted_by_fkey"
            columns: ["accepted_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handoffs_ad_creative_id_fkey"
            columns: ["ad_creative_id"]
            isOneToOne: false
            referencedRelation: "ad_creatives"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handoffs_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handoffs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handoffs_from_department_id_fkey"
            columns: ["from_department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handoffs_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handoffs_studio_item_id_fkey"
            columns: ["studio_item_id"]
            isOneToOne: false
            referencedRelation: "studio_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handoffs_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handoffs_to_department_id_fkey"
            columns: ["to_department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handoffs_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      handovers: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          kind: string
          person_id: string
          record_ids: string[]
          to_person_id: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          person_id: string
          record_ids: string[]
          to_person_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          person_id?: string
          record_ids?: string[]
          to_person_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "handovers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handovers_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handovers_to_person_id_fkey"
            columns: ["to_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handovers_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      holidays: {
        Row: {
          added_at: string
          created_at: string
          created_by: string | null
          day: string
          id: string
          name: string
          removed_at: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          created_at?: string
          created_by?: string | null
          day: string
          id?: string
          name: string
          removed_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          added_at?: string
          created_at?: string
          created_by?: string | null
          day?: string
          id?: string
          name?: string
          removed_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "holidays_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "holidays_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      hr_requests: {
        Row: {
          created_at: string
          created_by: string | null
          due_at: string | null
          founder_only: boolean
          given_to_hr_at: string | null
          id: string
          person_id: string
          resolved_at: string | null
          status: Database["public"]["Enums"]["request_status"] | null
          summary: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          due_at?: string | null
          founder_only?: boolean
          given_to_hr_at?: string | null
          id?: string
          person_id: string
          resolved_at?: string | null
          status?: Database["public"]["Enums"]["request_status"] | null
          summary: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          due_at?: string | null
          founder_only?: boolean
          given_to_hr_at?: string | null
          id?: string
          person_id?: string
          resolved_at?: string | null
          status?: Database["public"]["Enums"]["request_status"] | null
          summary?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hr_requests_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hr_requests_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hr_requests_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      imports: {
        Row: {
          applied_at: string | null
          created_at: string
          created_by: string | null
          errors: Json | null
          file_name: string
          file_sha256: string | null
          id: string
          rows_error: number | null
          rows_ok: number | null
          rows_total: number | null
          sheet: string
          status: Database["public"]["Enums"]["import_status"] | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          applied_at?: string | null
          created_at?: string
          created_by?: string | null
          errors?: Json | null
          file_name: string
          file_sha256?: string | null
          id?: string
          rows_error?: number | null
          rows_ok?: number | null
          rows_total?: number | null
          sheet: string
          status?: Database["public"]["Enums"]["import_status"] | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          applied_at?: string | null
          created_at?: string
          created_by?: string | null
          errors?: Json | null
          file_name?: string
          file_sha256?: string | null
          id?: string
          rows_error?: number | null
          rows_ok?: number | null
          rows_total?: number | null
          sheet?: string
          status?: Database["public"]["Enums"]["import_status"] | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "imports_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "imports_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      incidents: {
        Row: {
          cause: string | null
          created_at: string
          created_by: string | null
          id: string
          project_id: string
          release_id: string | null
          restored_at: string | null
          severity: Database["public"]["Enums"]["severity"]
          started_at: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          cause?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          project_id: string
          release_id?: string | null
          restored_at?: string | null
          severity: Database["public"]["Enums"]["severity"]
          started_at: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          cause?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          project_id?: string
          release_id?: string | null
          restored_at?: string | null
          severity?: Database["public"]["Enums"]["severity"]
          started_at?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "incidents_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "releases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      influencer_campaigns: {
        Row: {
          brand_id: string
          budget: number | null
          created_at: string
          created_by: string | null
          end_on: string | null
          id: string
          name: string
          objective: string | null
          owner_id: string | null
          start_on: string | null
          status: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          budget?: number | null
          created_at?: string
          created_by?: string | null
          end_on?: string | null
          id?: string
          name: string
          objective?: string | null
          owner_id?: string | null
          start_on?: string | null
          status?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand_id?: string
          budget?: number | null
          created_at?: string
          created_by?: string | null
          end_on?: string | null
          id?: string
          name?: string
          objective?: string | null
          owner_id?: string | null
          start_on?: string | null
          status?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "influencer_campaigns_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influencer_campaigns_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influencer_campaigns_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influencer_campaigns_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      integration_connections: {
        Row: {
          account_ref: string | null
          connected_at: string | null
          connected_by: string | null
          created_at: string
          created_by: string | null
          id: string
          last_error: string | null
          last_ok_at: string | null
          provider: Database["public"]["Enums"]["provider"]
          scopes: string[] | null
          secret_ref: string | null
          status: Database["public"]["Enums"]["connection_status"] | null
          token_expires_at: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          account_ref?: string | null
          connected_at?: string | null
          connected_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          last_error?: string | null
          last_ok_at?: string | null
          provider: Database["public"]["Enums"]["provider"]
          scopes?: string[] | null
          secret_ref?: string | null
          status?: Database["public"]["Enums"]["connection_status"] | null
          token_expires_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          account_ref?: string | null
          connected_at?: string | null
          connected_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          last_error?: string | null
          last_ok_at?: string | null
          provider?: Database["public"]["Enums"]["provider"]
          scopes?: string[] | null
          secret_ref?: string | null
          status?: Database["public"]["Enums"]["connection_status"] | null
          token_expires_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "integration_connections_connected_by_fkey"
            columns: ["connected_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "integration_connections_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "integration_connections_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      interview_feedback: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          interview_id: string
          notes: string | null
          person_id: string
          recommendation: string | null
          removed_at: string | null
          sent_at: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          interview_id: string
          notes?: string | null
          person_id: string
          recommendation?: string | null
          removed_at?: string | null
          sent_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          interview_id?: string
          notes?: string | null
          person_id?: string
          recommendation?: string | null
          removed_at?: string | null
          sent_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "interview_feedback_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interview_feedback_interview_id_fkey"
            columns: ["interview_id"]
            isOneToOne: false
            referencedRelation: "interviews"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interview_feedback_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interview_feedback_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      interviews: {
        Row: {
          cancelled_at: string | null
          candidate_id: string
          created_at: string
          created_by: string | null
          id: string
          meeting_id: string | null
          updated_at: string
          updated_by: string | null
          wanted_by: string | null
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          candidate_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          meeting_id?: string | null
          updated_at?: string
          updated_by?: string | null
          wanted_by?: string | null
        }
        Update: {
          cancelled_at?: string | null
          candidate_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          meeting_id?: string | null
          updated_at?: string
          updated_by?: string | null
          wanted_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "interviews_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: false
            referencedRelation: "candidates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interviews_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: false
            referencedRelation: "candidates_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interviews_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interviews_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interviews_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          amount: number
          brand_id: string
          contract_id: string | null
          created_at: string
          created_by: string | null
          due_on: string | null
          external_id: string | null
          gst: number | null
          id: string
          issued_on: string | null
          kind: Database["public"]["Enums"]["invoice_kind"]
          number: string | null
          paid_on: string | null
          pdf_url: string | null
          period_month: string | null
          sent_by: string | null
          sent_on: string | null
          source: Database["public"]["Enums"]["invoice_source"] | null
          status: Database["public"]["Enums"]["invoice_status"]
          total: number | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          brand_id: string
          contract_id?: string | null
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          external_id?: string | null
          gst?: number | null
          id?: string
          issued_on?: string | null
          kind: Database["public"]["Enums"]["invoice_kind"]
          number?: string | null
          paid_on?: string | null
          pdf_url?: string | null
          period_month?: string | null
          sent_by?: string | null
          sent_on?: string | null
          source?: Database["public"]["Enums"]["invoice_source"] | null
          status?: Database["public"]["Enums"]["invoice_status"]
          total?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          amount?: number
          brand_id?: string
          contract_id?: string | null
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          external_id?: string | null
          gst?: number | null
          id?: string
          issued_on?: string | null
          kind?: Database["public"]["Enums"]["invoice_kind"]
          number?: string | null
          paid_on?: string | null
          pdf_url?: string | null
          period_month?: string | null
          sent_by?: string | null
          sent_on?: string | null
          source?: Database["public"]["Enums"]["invoice_source"] | null
          status?: Database["public"]["Enums"]["invoice_status"]
          total?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoices_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_sent_by_fkey"
            columns: ["sent_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      joiner_setups: {
        Row: {
          approver_id: string | null
          buddy_id: string | null
          cancelled_reason: string | null
          checks: Json | null
          created_at: string
          created_by: string | null
          created_person_at: string | null
          decided_at: string | null
          decision_note: string | null
          department_id: string | null
          draft: Json | null
          full_name: string
          id: string
          intro_meeting_at: string | null
          joining_on: string | null
          manager_id: string | null
          person_id: string | null
          policies: string[] | null
          role: Database["public"]["Enums"]["app_role"] | null
          sheet_columns: Json | null
          sheet_link: string | null
          sheet_setup_by: Database["public"]["Enums"]["sheet_setup_by"] | null
          sheet_template_id: string | null
          status: Database["public"]["Enums"]["joiner_setup_status"]
          step: number | null
          submitted_at: string | null
          submitted_by: string | null
          tools: string[] | null
          updated_at: string
          updated_by: string | null
          welcome_note: string | null
          work_email: string
        }
        ComputedFields: never
        Insert: {
          approver_id?: string | null
          buddy_id?: string | null
          cancelled_reason?: string | null
          checks?: Json | null
          created_at?: string
          created_by?: string | null
          created_person_at?: string | null
          decided_at?: string | null
          decision_note?: string | null
          department_id?: string | null
          draft?: Json | null
          full_name: string
          id?: string
          intro_meeting_at?: string | null
          joining_on?: string | null
          manager_id?: string | null
          person_id?: string | null
          policies?: string[] | null
          role?: Database["public"]["Enums"]["app_role"] | null
          sheet_columns?: Json | null
          sheet_link?: string | null
          sheet_setup_by?: Database["public"]["Enums"]["sheet_setup_by"] | null
          sheet_template_id?: string | null
          status?: Database["public"]["Enums"]["joiner_setup_status"]
          step?: number | null
          submitted_at?: string | null
          submitted_by?: string | null
          tools?: string[] | null
          updated_at?: string
          updated_by?: string | null
          welcome_note?: string | null
          work_email: string
        }
        Update: {
          approver_id?: string | null
          buddy_id?: string | null
          cancelled_reason?: string | null
          checks?: Json | null
          created_at?: string
          created_by?: string | null
          created_person_at?: string | null
          decided_at?: string | null
          decision_note?: string | null
          department_id?: string | null
          draft?: Json | null
          full_name?: string
          id?: string
          intro_meeting_at?: string | null
          joining_on?: string | null
          manager_id?: string | null
          person_id?: string | null
          policies?: string[] | null
          role?: Database["public"]["Enums"]["app_role"] | null
          sheet_columns?: Json | null
          sheet_link?: string | null
          sheet_setup_by?: Database["public"]["Enums"]["sheet_setup_by"] | null
          sheet_template_id?: string | null
          status?: Database["public"]["Enums"]["joiner_setup_status"]
          step?: number | null
          submitted_at?: string | null
          submitted_by?: string | null
          tools?: string[] | null
          updated_at?: string
          updated_by?: string | null
          welcome_note?: string | null
          work_email?: string
        }
        Relationships: [
          {
            foreignKeyName: "joiner_setups_approver_id_fkey"
            columns: ["approver_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_buddy_id_fkey"
            columns: ["buddy_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_manager_id_fkey"
            columns: ["manager_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_sheet_template_id_fkey"
            columns: ["sheet_template_id"]
            isOneToOne: false
            referencedRelation: "sheet_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      kpi_definitions: {
        Row: {
          active: boolean | null
          cadence: Database["public"]["Enums"]["period_type"]
          cadence_text: string | null
          code: string
          department_code: string | null
          direction: string
          evidence: string | null
          formula: string
          name: string
          retired: boolean
          role: Database["public"]["Enums"]["app_role"] | null
          sort: number | null
          unit: Database["public"]["Enums"]["kpi_unit"]
          weight: number | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          cadence: Database["public"]["Enums"]["period_type"]
          cadence_text?: string | null
          code: string
          department_code?: string | null
          direction: string
          evidence?: string | null
          formula: string
          name: string
          retired?: boolean
          role?: Database["public"]["Enums"]["app_role"] | null
          sort?: number | null
          unit: Database["public"]["Enums"]["kpi_unit"]
          weight?: number | null
        }
        Update: {
          active?: boolean | null
          cadence?: Database["public"]["Enums"]["period_type"]
          cadence_text?: string | null
          code?: string
          department_code?: string | null
          direction?: string
          evidence?: string | null
          formula?: string
          name?: string
          retired?: boolean
          role?: Database["public"]["Enums"]["app_role"] | null
          sort?: number | null
          unit?: Database["public"]["Enums"]["kpi_unit"]
          weight?: number | null
        }
        Relationships: []
      }
      kpi_measurements: {
        Row: {
          actual_value: number | null
          breakdown: Json | null
          computed_at: string
          created_at: string
          created_by: string | null
          data_complete: boolean | null
          denominator: number | null
          id: string
          kpi_code: string
          numerator: number | null
          period_end: string
          period_start: string
          source_record_ids: string[] | null
          subject_id: string | null
          subject_type: string
          target_value: number | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          actual_value?: number | null
          breakdown?: Json | null
          computed_at?: string
          created_at?: string
          created_by?: string | null
          data_complete?: boolean | null
          denominator?: number | null
          id?: string
          kpi_code: string
          numerator?: number | null
          period_end: string
          period_start: string
          source_record_ids?: string[] | null
          subject_id?: string | null
          subject_type: string
          target_value?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          actual_value?: number | null
          breakdown?: Json | null
          computed_at?: string
          created_at?: string
          created_by?: string | null
          data_complete?: boolean | null
          denominator?: number | null
          id?: string
          kpi_code?: string
          numerator?: number | null
          period_end?: string
          period_start?: string
          source_record_ids?: string[] | null
          subject_id?: string | null
          subject_type?: string
          target_value?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "kpi_measurements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kpi_measurements_kpi_code_fkey"
            columns: ["kpi_code"]
            isOneToOne: false
            referencedRelation: "kpi_definitions"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "kpi_measurements_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      kpi_targets: {
        Row: {
          baseline_value: number | null
          created_at: string
          created_by: string | null
          effective_from: string
          id: string
          kpi_code: string
          period_type: Database["public"]["Enums"]["period_type"]
          scope_id: string | null
          scope_type: string
          target_value: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          baseline_value?: number | null
          created_at?: string
          created_by?: string | null
          effective_from: string
          id?: string
          kpi_code: string
          period_type: Database["public"]["Enums"]["period_type"]
          scope_id?: string | null
          scope_type: string
          target_value: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          baseline_value?: number | null
          created_at?: string
          created_by?: string | null
          effective_from?: string
          id?: string
          kpi_code?: string
          period_type?: Database["public"]["Enums"]["period_type"]
          scope_id?: string | null
          scope_type?: string
          target_value?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "kpi_targets_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kpi_targets_kpi_code_fkey"
            columns: ["kpi_code"]
            isOneToOne: false
            referencedRelation: "kpi_definitions"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "kpi_targets_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      leave_requests: {
        Row: {
          created_at: string
          created_by: string | null
          decided_at: string | null
          decided_by: string | null
          from_date: string
          id: string
          kind: string
          person_id: string
          reason: string | null
          status: Database["public"]["Enums"]["leave_status"] | null
          to_date: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          from_date: string
          id?: string
          kind: string
          person_id: string
          reason?: string | null
          status?: Database["public"]["Enums"]["leave_status"] | null
          to_date: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          from_date?: string
          id?: string
          kind?: string
          person_id?: string
          reason?: string | null
          status?: Database["public"]["Enums"]["leave_status"] | null
          to_date?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "leave_requests_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_requests_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_requests_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_requests_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      meeting_participants: {
        Row: {
          created_at: string
          created_by: string | null
          external_email: string | null
          gcal_response: Database["public"]["Enums"]["rsvp"] | null
          id: string
          meeting_id: string
          person_id: string | null
          removed_at: string | null
          required: boolean | null
          response: Database["public"]["Enums"]["rsvp"] | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          external_email?: string | null
          gcal_response?: Database["public"]["Enums"]["rsvp"] | null
          id?: string
          meeting_id: string
          person_id?: string | null
          removed_at?: string | null
          required?: boolean | null
          response?: Database["public"]["Enums"]["rsvp"] | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          external_email?: string | null
          gcal_response?: Database["public"]["Enums"]["rsvp"] | null
          id?: string
          meeting_id?: string
          person_id?: string | null
          removed_at?: string | null
          required?: boolean | null
          response?: Database["public"]["Enums"]["rsvp"] | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "meeting_participants_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_participants_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_participants_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_participants_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      meetings: {
        Row: {
          agenda: string | null
          brand_id: string | null
          conflict_reason: string | null
          created_at: string
          created_by: string | null
          ends_at: string
          gcal_error: string | null
          gcal_event_id: string | null
          gcal_synced_at: string | null
          id: string
          kind: Database["public"]["Enums"]["meeting_kind"]
          location: string | null
          meet_url: string | null
          opportunity_id: string | null
          organizer_id: string | null
          outcome: string | null
          project_id: string | null
          starts_at: string
          status: string | null
          title: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          agenda?: string | null
          brand_id?: string | null
          conflict_reason?: string | null
          created_at?: string
          created_by?: string | null
          ends_at: string
          gcal_error?: string | null
          gcal_event_id?: string | null
          gcal_synced_at?: string | null
          id?: string
          kind: Database["public"]["Enums"]["meeting_kind"]
          location?: string | null
          meet_url?: string | null
          opportunity_id?: string | null
          organizer_id?: string | null
          outcome?: string | null
          project_id?: string | null
          starts_at: string
          status?: string | null
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          agenda?: string | null
          brand_id?: string | null
          conflict_reason?: string | null
          created_at?: string
          created_by?: string | null
          ends_at?: string
          gcal_error?: string | null
          gcal_event_id?: string | null
          gcal_synced_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["meeting_kind"]
          location?: string | null
          meet_url?: string | null
          opportunity_id?: string | null
          organizer_id?: string | null
          outcome?: string | null
          project_id?: string | null
          starts_at?: string
          status?: string | null
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "meetings_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_organizer_id_fkey"
            columns: ["organizer_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      message_reactions: {
        Row: {
          emoji: string
          message_id: string
          person_id: string
          thread_id: string | null
        }
        ComputedFields: never
        Insert: {
          emoji: string
          message_id: string
          person_id: string
          thread_id?: string | null
        }
        Update: {
          emoji?: string
          message_id?: string
          person_id?: string
          thread_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "message_reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "thread_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_reactions_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_reactions_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      milestones: {
        Row: {
          accept_barred_ids: string[] | null
          acceptance_criteria: string | null
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          created_by: string | null
          due_on: string
          id: string
          name: string
          project_id: string
          status: Database["public"]["Enums"]["milestone_status"]
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          accept_barred_ids?: string[] | null
          acceptance_criteria?: string | null
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          created_by?: string | null
          due_on: string
          id?: string
          name: string
          project_id: string
          status?: Database["public"]["Enums"]["milestone_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          accept_barred_ids?: string[] | null
          acceptance_criteria?: string | null
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          created_by?: string | null
          due_on?: string
          id?: string
          name?: string
          project_id?: string
          status?: Database["public"]["Enums"]["milestone_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "milestones_accepted_by_fkey"
            columns: ["accepted_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "milestones_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "milestones_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "milestones_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "milestones_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      monthly_deliverables: {
        Row: {
          brand_id: string
          corrected_at: string | null
          corrected_by: string | null
          correction_note: string | null
          correction_qty: number | null
          created_at: string
          created_by: string | null
          delivered_qty: number | null
          id: string
          month: string
          note: string | null
          planned_qty: number | null
          sow_item_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          corrected_at?: string | null
          corrected_by?: string | null
          correction_note?: string | null
          correction_qty?: number | null
          created_at?: string
          created_by?: string | null
          delivered_qty?: number | null
          id?: string
          month: string
          note?: string | null
          planned_qty?: number | null
          sow_item_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand_id?: string
          corrected_at?: string | null
          corrected_by?: string | null
          correction_note?: string | null
          correction_qty?: number | null
          created_at?: string
          created_by?: string | null
          delivered_qty?: number | null
          id?: string
          month?: string
          note?: string | null
          planned_qty?: number | null
          sow_item_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "monthly_deliverables_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "monthly_deliverables_corrected_by_fkey"
            columns: ["corrected_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "monthly_deliverables_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "monthly_deliverables_sow_item_id_fkey"
            columns: ["sow_item_id"]
            isOneToOne: false
            referencedRelation: "sow_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "monthly_deliverables_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          email: boolean | null
          in_app: boolean | null
          kind: string
          person_id: string
          push: boolean | null
          whatsapp: boolean | null
        }
        ComputedFields: never
        Insert: {
          email?: boolean | null
          in_app?: boolean | null
          kind: string
          person_id: string
          push?: boolean | null
          whatsapp?: boolean | null
        }
        Update: {
          email?: boolean | null
          in_app?: boolean | null
          kind?: string
          person_id?: string
          push?: boolean | null
          whatsapp?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          actor_id: string | null
          alert_id: string | null
          body: string | null
          created_at: string
          created_by: string | null
          done_at: string | null
          email_attempts: number
          email_detail: string | null
          email_next_at: string | null
          email_sent_at: string | null
          email_state: Database["public"]["Enums"]["delivery_state"] | null
          group_key: string | null
          held_back_digest_id: string | null
          id: string
          kind: string
          link_path: string
          link_query: string | null
          on_behalf_of: string | null
          priority: Database["public"]["Enums"]["notif_priority"] | null
          push_attempts: number
          push_detail: string | null
          push_next_at: string | null
          push_sent_at: string | null
          push_state: Database["public"]["Enums"]["delivery_state"] | null
          read_at: string | null
          reason: string
          recipient_id: string
          record_id: string | null
          record_type: string | null
          seen_at: string | null
          snoozed_until: string | null
          thread_id: string | null
          title: string
          updated_at: string
          updated_by: string | null
          whatsapp_attempts: number
          whatsapp_detail: string | null
          whatsapp_next_at: string | null
          whatsapp_sent_at: string | null
          whatsapp_state: Database["public"]["Enums"]["delivery_state"] | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          alert_id?: string | null
          body?: string | null
          created_at?: string
          created_by?: string | null
          done_at?: string | null
          email_attempts?: number
          email_detail?: string | null
          email_next_at?: string | null
          email_sent_at?: string | null
          email_state?: Database["public"]["Enums"]["delivery_state"] | null
          group_key?: string | null
          held_back_digest_id?: string | null
          id?: string
          kind: string
          link_path: string
          link_query?: string | null
          on_behalf_of?: string | null
          priority?: Database["public"]["Enums"]["notif_priority"] | null
          push_attempts?: number
          push_detail?: string | null
          push_next_at?: string | null
          push_sent_at?: string | null
          push_state?: Database["public"]["Enums"]["delivery_state"] | null
          read_at?: string | null
          reason: string
          recipient_id: string
          record_id?: string | null
          record_type?: string | null
          seen_at?: string | null
          snoozed_until?: string | null
          thread_id?: string | null
          title: string
          updated_at?: string
          updated_by?: string | null
          whatsapp_attempts?: number
          whatsapp_detail?: string | null
          whatsapp_next_at?: string | null
          whatsapp_sent_at?: string | null
          whatsapp_state?: Database["public"]["Enums"]["delivery_state"] | null
        }
        Update: {
          actor_id?: string | null
          alert_id?: string | null
          body?: string | null
          created_at?: string
          created_by?: string | null
          done_at?: string | null
          email_attempts?: number
          email_detail?: string | null
          email_next_at?: string | null
          email_sent_at?: string | null
          email_state?: Database["public"]["Enums"]["delivery_state"] | null
          group_key?: string | null
          held_back_digest_id?: string | null
          id?: string
          kind?: string
          link_path?: string
          link_query?: string | null
          on_behalf_of?: string | null
          priority?: Database["public"]["Enums"]["notif_priority"] | null
          push_attempts?: number
          push_detail?: string | null
          push_next_at?: string | null
          push_sent_at?: string | null
          push_state?: Database["public"]["Enums"]["delivery_state"] | null
          read_at?: string | null
          reason?: string
          recipient_id?: string
          record_id?: string | null
          record_type?: string | null
          seen_at?: string | null
          snoozed_until?: string | null
          thread_id?: string | null
          title?: string
          updated_at?: string
          updated_by?: string | null
          whatsapp_attempts?: number
          whatsapp_detail?: string | null
          whatsapp_next_at?: string | null
          whatsapp_sent_at?: string | null
          whatsapp_state?: Database["public"]["Enums"]["delivery_state"] | null
        }
        Relationships: [
          {
            foreignKeyName: "notifications_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_alert_id_fkey"
            columns: ["alert_id"]
            isOneToOne: false
            referencedRelation: "alerts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_held_back_digest_id_fkey"
            columns: ["held_back_digest_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_on_behalf_of_fkey"
            columns: ["on_behalf_of"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      onboarding_items: {
        Row: {
          brand_id: string
          created_at: string
          created_by: string | null
          done_at: string | null
          done_by: string | null
          due_on: string | null
          id: string
          item_code: string
          label: string
          na_reason: string | null
          opportunity_id: string | null
          owner_id: string | null
          status: Database["public"]["Enums"]["checklist_status"]
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          created_at?: string
          created_by?: string | null
          done_at?: string | null
          done_by?: string | null
          due_on?: string | null
          id?: string
          item_code: string
          label: string
          na_reason?: string | null
          opportunity_id?: string | null
          owner_id?: string | null
          status?: Database["public"]["Enums"]["checklist_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand_id?: string
          created_at?: string
          created_by?: string | null
          done_at?: string | null
          done_by?: string | null
          due_on?: string | null
          id?: string
          item_code?: string
          label?: string
          na_reason?: string | null
          opportunity_id?: string | null
          owner_id?: string | null
          status?: Database["public"]["Enums"]["checklist_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "onboarding_items_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "onboarding_items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "onboarding_items_done_by_fkey"
            columns: ["done_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "onboarding_items_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "onboarding_items_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "onboarding_items_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "onboarding_items_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      opportunities: {
        Row: {
          account_manager_id: string | null
          brand_id: string | null
          city: string | null
          code: string
          company_name: string
          competitor_context: string | null
          contact_email: string | null
          contact_name: string | null
          contact_phone: string | null
          created_at: string
          created_by: string | null
          crm_lead_id: string | null
          duplicate_of: string | null
          expected_monthly_value: number | null
          expected_term_months: number | null
          first_contacted_at: string | null
          follow_up_on: string | null
          id: string
          lost_at_stage: Database["public"]["Enums"]["opp_stage"] | null
          lost_reason: string | null
          next_action: string | null
          next_action_due_on: string | null
          nurture_until: string | null
          owner_assigned_at: string | null
          owner_id: string | null
          qualification: Database["public"]["Enums"]["qualification"] | null
          sector_id: string | null
          services_interested: string[] | null
          source: Database["public"]["Enums"]["lead_source"]
          source_detail: string | null
          stage: Database["public"]["Enums"]["opp_stage"]
          stage_entered_at: string | null
          updated_at: string
          updated_by: string | null
          won_at: string | null
        }
        ComputedFields: never
        Insert: {
          account_manager_id?: string | null
          brand_id?: string | null
          city?: string | null
          code: string
          company_name: string
          competitor_context?: string | null
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by?: string | null
          crm_lead_id?: string | null
          duplicate_of?: string | null
          expected_monthly_value?: number | null
          expected_term_months?: number | null
          first_contacted_at?: string | null
          follow_up_on?: string | null
          id?: string
          lost_at_stage?: Database["public"]["Enums"]["opp_stage"] | null
          lost_reason?: string | null
          next_action?: string | null
          next_action_due_on?: string | null
          nurture_until?: string | null
          owner_assigned_at?: string | null
          owner_id?: string | null
          qualification?: Database["public"]["Enums"]["qualification"] | null
          sector_id?: string | null
          services_interested?: string[] | null
          source: Database["public"]["Enums"]["lead_source"]
          source_detail?: string | null
          stage?: Database["public"]["Enums"]["opp_stage"]
          stage_entered_at?: string | null
          updated_at?: string
          updated_by?: string | null
          won_at?: string | null
        }
        Update: {
          account_manager_id?: string | null
          brand_id?: string | null
          city?: string | null
          code?: string
          company_name?: string
          competitor_context?: string | null
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by?: string | null
          crm_lead_id?: string | null
          duplicate_of?: string | null
          expected_monthly_value?: number | null
          expected_term_months?: number | null
          first_contacted_at?: string | null
          follow_up_on?: string | null
          id?: string
          lost_at_stage?: Database["public"]["Enums"]["opp_stage"] | null
          lost_reason?: string | null
          next_action?: string | null
          next_action_due_on?: string | null
          nurture_until?: string | null
          owner_assigned_at?: string | null
          owner_id?: string | null
          qualification?: Database["public"]["Enums"]["qualification"] | null
          sector_id?: string | null
          services_interested?: string[] | null
          source?: Database["public"]["Enums"]["lead_source"]
          source_detail?: string | null
          stage?: Database["public"]["Enums"]["opp_stage"]
          stage_entered_at?: string | null
          updated_at?: string
          updated_by?: string | null
          won_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "opportunities_account_manager_id_fkey"
            columns: ["account_manager_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_duplicate_of_fkey"
            columns: ["duplicate_of"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_duplicate_of_fkey"
            columns: ["duplicate_of"]
            isOneToOne: false
            referencedRelation: "opportunities_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_sector_id_fkey"
            columns: ["sector_id"]
            isOneToOne: false
            referencedRelation: "sectors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      opportunity_stage_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          created_at: string
          created_by: string | null
          from_stage: Database["public"]["Enums"]["opp_stage"] | null
          id: string
          note: string | null
          opportunity_id: string
          to_stage: Database["public"]["Enums"]["opp_stage"]
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          created_at?: string
          created_by?: string | null
          from_stage?: Database["public"]["Enums"]["opp_stage"] | null
          id?: string
          note?: string | null
          opportunity_id: string
          to_stage: Database["public"]["Enums"]["opp_stage"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          created_at?: string
          created_by?: string | null
          from_stage?: Database["public"]["Enums"]["opp_stage"] | null
          id?: string
          note?: string | null
          opportunity_id?: string
          to_stage?: Database["public"]["Enums"]["opp_stage"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "opportunity_stage_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_stage_history_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_stage_history_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_stage_history_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_stage_history_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          created_at: string
          created_by: string | null
          id: string
          invoice_id: string
          method: Database["public"]["Enums"]["payment_method"] | null
          received_on: string
          reference: string | null
          tds: number | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          invoice_id: string
          method?: Database["public"]["Enums"]["payment_method"] | null
          received_on: string
          reference?: string | null
          tds?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          amount?: number
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          invoice_id?: string
          method?: Database["public"]["Enums"]["payment_method"] | null
          received_on?: string
          reference?: string | null
          tds?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      people: {
        Row: {
          auth_user_id: string | null
          avatar_url: string | null
          capacity_points_per_week: number | null
          created_at: string
          created_by: string | null
          daily_update_required: boolean | null
          department_id: string | null
          designation: string | null
          display_name: string | null
          employee_code: string | null
          employment_status: Database["public"]["Enums"]["employment_status"]
          employment_type: Database["public"]["Enums"]["employment_type"] | null
          exit_on: string | null
          first_sign_in_at: string | null
          full_name: string
          id: string
          joined_on: string | null
          location: string | null
          manager_id: string | null
          probation_ends_on: string | null
          role: Database["public"]["Enums"]["app_role"]
          role_changed_at: string | null
          setup_completed_at: string | null
          unit_id: string
          updated_at: string
          updated_by: string | null
          welcome_sent_at: string | null
          work_email: string
          work_phone: string | null
          working_days: number[] | null
        }
        ComputedFields: never
        Insert: {
          auth_user_id?: string | null
          avatar_url?: string | null
          capacity_points_per_week?: number | null
          created_at?: string
          created_by?: string | null
          daily_update_required?: boolean | null
          department_id?: string | null
          designation?: string | null
          display_name?: string | null
          employee_code?: string | null
          employment_status?: Database["public"]["Enums"]["employment_status"]
          employment_type?:
            | Database["public"]["Enums"]["employment_type"]
            | null
          exit_on?: string | null
          first_sign_in_at?: string | null
          full_name: string
          id?: string
          joined_on?: string | null
          location?: string | null
          manager_id?: string | null
          probation_ends_on?: string | null
          role: Database["public"]["Enums"]["app_role"]
          role_changed_at?: string | null
          setup_completed_at?: string | null
          unit_id: string
          updated_at?: string
          updated_by?: string | null
          welcome_sent_at?: string | null
          work_email: string
          work_phone?: string | null
          working_days?: number[] | null
        }
        Update: {
          auth_user_id?: string | null
          avatar_url?: string | null
          capacity_points_per_week?: number | null
          created_at?: string
          created_by?: string | null
          daily_update_required?: boolean | null
          department_id?: string | null
          designation?: string | null
          display_name?: string | null
          employee_code?: string | null
          employment_status?: Database["public"]["Enums"]["employment_status"]
          employment_type?:
            | Database["public"]["Enums"]["employment_type"]
            | null
          exit_on?: string | null
          first_sign_in_at?: string | null
          full_name?: string
          id?: string
          joined_on?: string | null
          location?: string | null
          manager_id?: string | null
          probation_ends_on?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          role_changed_at?: string | null
          setup_completed_at?: string | null
          unit_id?: string
          updated_at?: string
          updated_by?: string | null
          welcome_sent_at?: string | null
          work_email?: string
          work_phone?: string | null
          working_days?: number[] | null
        }
        Relationships: [
          {
            foreignKeyName: "people_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "people_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "people_manager_id_fkey"
            columns: ["manager_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "people_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "business_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "people_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      people_costs: {
        Row: {
          created_at: string
          created_by: string | null
          effective_from: string
          id: string
          monthly_cost: number
          person_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          effective_from: string
          id?: string
          monthly_cost: number
          person_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          effective_from?: string
          id?: string
          monthly_cost?: number
          person_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "people_costs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "people_costs_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "people_costs_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      people_private: {
        Row: {
          date_of_birth: string | null
          documents_complete: boolean | null
          documents_due_on: string | null
          emergency_contact: string | null
          person_id: string
          personal_email: string | null
          personal_phone: string | null
        }
        ComputedFields: never
        Insert: {
          date_of_birth?: string | null
          documents_complete?: boolean | null
          documents_due_on?: string | null
          emergency_contact?: string | null
          person_id: string
          personal_email?: string | null
          personal_phone?: string | null
        }
        Update: {
          date_of_birth?: string | null
          documents_complete?: boolean | null
          documents_due_on?: string | null
          emergency_contact?: string | null
          person_id?: string
          personal_email?: string | null
          personal_phone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "people_private_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: true
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      performance_reviews: {
        Row: {
          acknowledged_at: string | null
          completed_at: string | null
          correction_reason: string | null
          created_at: string
          created_by: string | null
          cycle: string
          due_on: string
          goals: Json | null
          id: string
          improvements: string | null
          kpi_snapshot: Json | null
          person_comment: string | null
          person_id: string
          replaces_id: string | null
          reviewer_id: string
          score: number | null
          status: Database["public"]["Enums"]["perf_review_status"] | null
          strengths: string | null
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          completed_at?: string | null
          correction_reason?: string | null
          created_at?: string
          created_by?: string | null
          cycle: string
          due_on: string
          goals?: Json | null
          id?: string
          improvements?: string | null
          kpi_snapshot?: Json | null
          person_comment?: string | null
          person_id: string
          replaces_id?: string | null
          reviewer_id: string
          score?: number | null
          status?: Database["public"]["Enums"]["perf_review_status"] | null
          strengths?: string | null
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          acknowledged_at?: string | null
          completed_at?: string | null
          correction_reason?: string | null
          created_at?: string
          created_by?: string | null
          cycle?: string
          due_on?: string
          goals?: Json | null
          id?: string
          improvements?: string | null
          kpi_snapshot?: Json | null
          person_comment?: string | null
          person_id?: string
          replaces_id?: string | null
          reviewer_id?: string
          score?: number | null
          status?: Database["public"]["Enums"]["perf_review_status"] | null
          strengths?: string | null
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "performance_reviews_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "performance_reviews_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "performance_reviews_replaces_id_fkey"
            columns: ["replaces_id"]
            isOneToOne: false
            referencedRelation: "performance_reviews"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "performance_reviews_reviewer_id_fkey"
            columns: ["reviewer_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "performance_reviews_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      person_settings: {
        Row: {
          digest_time: string | null
          email_unread_delay_min: number | null
          person_id: string
          quiet_end: string | null
          quiet_start: string | null
          theme: string | null
        }
        ComputedFields: never
        Insert: {
          digest_time?: string | null
          email_unread_delay_min?: number | null
          person_id: string
          quiet_end?: string | null
          quiet_start?: string | null
          theme?: string | null
        }
        Update: {
          digest_time?: string | null
          email_unread_delay_min?: number | null
          person_id?: string
          quiet_end?: string | null
          quiet_start?: string | null
          theme?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "person_settings_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: true
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      person_setup_steps: {
        Row: {
          created_at: string
          created_by: string | null
          done_at: string | null
          due_on: string | null
          id: string
          label: string
          link_path: string
          person_id: string
          required: boolean | null
          skipped_reason: string | null
          step_code: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          done_at?: string | null
          due_on?: string | null
          id?: string
          label: string
          link_path: string
          person_id: string
          required?: boolean | null
          skipped_reason?: string | null
          step_code: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          done_at?: string | null
          due_on?: string | null
          id?: string
          label?: string
          link_path?: string
          person_id?: string
          required?: boolean | null
          skipped_reason?: string | null
          step_code?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "person_setup_steps_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "person_setup_steps_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "person_setup_steps_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_access: {
        Row: {
          brand_id: string
          connected_at: string | null
          connected_by: string | null
          created_at: string
          created_by: string | null
          id: string
          not_needed_reason: string | null
          platform: string
          requested_at: string | null
          requested_by: string | null
          status: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          connected_at?: string | null
          connected_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          not_needed_reason?: string | null
          platform: string
          requested_at?: string | null
          requested_by?: string | null
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand_id?: string
          connected_at?: string | null
          connected_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          not_needed_reason?: string | null
          platform?: string
          requested_at?: string | null
          requested_by?: string | null
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "platform_access_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_access_connected_by_fkey"
            columns: ["connected_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_access_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_access_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_access_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      policy_acknowledgements: {
        Row: {
          acknowledged_at: string | null
          assigned_on: string
          created_at: string
          created_by: string | null
          id: string
          person_id: string
          policy: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          assigned_on: string
          created_at?: string
          created_by?: string | null
          id?: string
          person_id: string
          policy: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          acknowledged_at?: string | null
          assigned_on?: string
          created_at?: string
          created_by?: string | null
          id?: string
          person_id?: string
          policy?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "policy_acknowledgements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policy_acknowledgements_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policy_acknowledgements_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      project_members: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          person_id: string
          project_id: string
          role: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          person_id: string
          project_id: string
          role?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          person_id?: string
          project_id?: string
          role?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "project_members_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_members_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_members_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_members_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_members_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          approval_asker_ids: string[] | null
          approval_owner_ids: string[] | null
          approved_at: string | null
          approved_by: string | null
          approver_id: string | null
          brand_id: string | null
          code: string
          created_at: string
          created_by: string | null
          department_id: string | null
          description: string | null
          docs_complete: boolean | null
          health: Database["public"]["Enums"]["health"] | null
          health_reason: string | null
          id: string
          kind: Database["public"]["Enums"]["project_kind"]
          name: string
          needs_approval: boolean | null
          next_milestone_id: string | null
          owner_id: string
          proposal_version: number
          start_on: string | null
          status: Database["public"]["Enums"]["project_status"]
          target_end_on: string | null
          unit_id: string
          updated_at: string
          updated_by: string | null
          value: number | null
          waiting_since: string | null
        }
        ComputedFields: never
        Insert: {
          approval_asker_ids?: string[] | null
          approval_owner_ids?: string[] | null
          approved_at?: string | null
          approved_by?: string | null
          approver_id?: string | null
          brand_id?: string | null
          code: string
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          description?: string | null
          docs_complete?: boolean | null
          health?: Database["public"]["Enums"]["health"] | null
          health_reason?: string | null
          id?: string
          kind: Database["public"]["Enums"]["project_kind"]
          name: string
          needs_approval?: boolean | null
          next_milestone_id?: string | null
          owner_id: string
          proposal_version?: number
          start_on?: string | null
          status?: Database["public"]["Enums"]["project_status"]
          target_end_on?: string | null
          unit_id: string
          updated_at?: string
          updated_by?: string | null
          value?: number | null
          waiting_since?: string | null
        }
        Update: {
          approval_asker_ids?: string[] | null
          approval_owner_ids?: string[] | null
          approved_at?: string | null
          approved_by?: string | null
          approver_id?: string | null
          brand_id?: string | null
          code?: string
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          description?: string | null
          docs_complete?: boolean | null
          health?: Database["public"]["Enums"]["health"] | null
          health_reason?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["project_kind"]
          name?: string
          needs_approval?: boolean | null
          next_milestone_id?: string | null
          owner_id?: string
          proposal_version?: number
          start_on?: string | null
          status?: Database["public"]["Enums"]["project_status"]
          target_end_on?: string | null
          unit_id?: string
          updated_at?: string
          updated_by?: string | null
          value?: number | null
          waiting_since?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "projects_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_approver_id_fkey"
            columns: ["approver_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_next_milestone_id_fkey"
            columns: ["next_milestone_id"]
            isOneToOne: false
            referencedRelation: "milestones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "business_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      proposal_follow_ups: {
        Row: {
          at: string
          channel: Database["public"]["Enums"]["contact_channel"]
          created_at: string
          created_by: string | null
          id: string
          next_follow_up_on: string | null
          outcome: string
          proposal_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          at?: string
          channel: Database["public"]["Enums"]["contact_channel"]
          created_at?: string
          created_by?: string | null
          id?: string
          next_follow_up_on?: string | null
          outcome: string
          proposal_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          at?: string
          channel?: Database["public"]["Enums"]["contact_channel"]
          created_at?: string
          created_by?: string | null
          id?: string
          next_follow_up_on?: string | null
          outcome?: string
          proposal_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "proposal_follow_ups_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposal_follow_ups_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "proposals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposal_follow_ups_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "proposals_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposal_follow_ups_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      proposals: {
        Row: {
          approved_at: string | null
          approver_id: string | null
          below_billing_rule: boolean | null
          brief_sent_at: string | null
          created_at: string
          created_by: string | null
          decision_due_on: string | null
          file_url: string | null
          follow_up_due_on: string | null
          id: string
          last_follow_up_at: string | null
          monthly_value: number | null
          opportunity_id: string
          prepared_by: string | null
          sent_at: string | null
          services: string[] | null
          status: Database["public"]["Enums"]["proposal_status"]
          term_months: number | null
          updated_at: string
          updated_by: string | null
          valid_until: string | null
          value: number | null
          version: number
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approver_id?: string | null
          below_billing_rule?: boolean | null
          brief_sent_at?: string | null
          created_at?: string
          created_by?: string | null
          decision_due_on?: string | null
          file_url?: string | null
          follow_up_due_on?: string | null
          id?: string
          last_follow_up_at?: string | null
          monthly_value?: number | null
          opportunity_id: string
          prepared_by?: string | null
          sent_at?: string | null
          services?: string[] | null
          status?: Database["public"]["Enums"]["proposal_status"]
          term_months?: number | null
          updated_at?: string
          updated_by?: string | null
          valid_until?: string | null
          value?: number | null
          version?: number
        }
        Update: {
          approved_at?: string | null
          approver_id?: string | null
          below_billing_rule?: boolean | null
          brief_sent_at?: string | null
          created_at?: string
          created_by?: string | null
          decision_due_on?: string | null
          file_url?: string | null
          follow_up_due_on?: string | null
          id?: string
          last_follow_up_at?: string | null
          monthly_value?: number | null
          opportunity_id?: string
          prepared_by?: string | null
          sent_at?: string | null
          services?: string[] | null
          status?: Database["public"]["Enums"]["proposal_status"]
          term_months?: number | null
          updated_at?: string
          updated_by?: string | null
          valid_until?: string | null
          value?: number | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "proposals_approver_id_fkey"
            columns: ["approver_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposals_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposals_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposals_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposals_prepared_by_fkey"
            columns: ["prepared_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposals_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          created_by: string | null
          endpoint: string
          expired_at: string | null
          id: string
          p256dh: string
          person_id: string
          updated_at: string
          updated_by: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          created_by?: string | null
          endpoint: string
          expired_at?: string | null
          id?: string
          p256dh: string
          person_id: string
          updated_at?: string
          updated_by?: string | null
          user_agent?: string | null
        }
        Update: {
          auth?: string
          created_at?: string
          created_by?: string | null
          endpoint?: string
          expired_at?: string | null
          id?: string
          p256dh?: string
          person_id?: string
          updated_at?: string
          updated_by?: string | null
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_subscriptions_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_subscriptions_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      qc_templates: {
        Row: {
          active: boolean | null
          applies_to: string
          created_at: string
          created_by: string | null
          id: string
          items: NonNullable<Json>
          name: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          applies_to: string
          created_at?: string
          created_by?: string | null
          id?: string
          items: NonNullable<Json>
          name: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active?: boolean | null
          applies_to?: string
          created_at?: string
          created_by?: string | null
          id?: string
          items?: NonNullable<Json>
          name?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "qc_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qc_templates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      recommendations: {
        Row: {
          brand_id: string
          created_at: string
          created_by: string | null
          id: string
          source: string | null
          status: string | null
          text: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          source?: string | null
          status?: string | null
          text: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          source?: string | null
          status?: string | null
          text?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "recommendations_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recommendations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recommendations_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      releases: {
        Row: {
          caused_incident: boolean | null
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          project_id: string
          released_at: string
          rolled_back: boolean | null
          updated_at: string
          updated_by: string | null
          version: string
        }
        ComputedFields: never
        Insert: {
          caused_incident?: boolean | null
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          project_id: string
          released_at: string
          rolled_back?: boolean | null
          updated_at?: string
          updated_by?: string | null
          version: string
        }
        Update: {
          caused_incident?: boolean | null
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          project_id?: string
          released_at?: string
          rolled_back?: boolean | null
          updated_at?: string
          updated_by?: string | null
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "releases_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "releases_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "releases_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "releases_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      requisition_events: {
        Row: {
          at: string
          created_at: string
          created_by: string | null
          details: string | null
          id: string
          kind: string
          person_id: string | null
          requisition_id: string
          to_status: Database["public"]["Enums"]["requisition_status"] | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          at?: string
          created_at?: string
          created_by?: string | null
          details?: string | null
          id?: string
          kind: string
          person_id?: string | null
          requisition_id: string
          to_status?: Database["public"]["Enums"]["requisition_status"] | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          at?: string
          created_at?: string
          created_by?: string | null
          details?: string | null
          id?: string
          kind?: string
          person_id?: string | null
          requisition_id?: string
          to_status?: Database["public"]["Enums"]["requisition_status"] | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "requisition_events_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "requisition_events_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "requisition_events_requisition_id_fkey"
            columns: ["requisition_id"]
            isOneToOne: false
            referencedRelation: "requisitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "requisition_events_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      requisitions: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          closed_at: string | null
          created_at: string
          created_by: string | null
          decision_note: string | null
          department_id: string
          first_shortlist_on: string | null
          id: string
          reason: string | null
          requested_by: string | null
          role_title: string
          skills: string | null
          status: Database["public"]["Enums"]["requisition_status"] | null
          updated_at: string
          updated_by: string | null
          urgency: Database["public"]["Enums"]["priority"] | null
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          decision_note?: string | null
          department_id: string
          first_shortlist_on?: string | null
          id?: string
          reason?: string | null
          requested_by?: string | null
          role_title: string
          skills?: string | null
          status?: Database["public"]["Enums"]["requisition_status"] | null
          updated_at?: string
          updated_by?: string | null
          urgency?: Database["public"]["Enums"]["priority"] | null
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          decision_note?: string | null
          department_id?: string
          first_shortlist_on?: string | null
          id?: string
          reason?: string | null
          requested_by?: string | null
          role_title?: string
          skills?: string | null
          status?: Database["public"]["Enums"]["requisition_status"] | null
          updated_at?: string
          updated_by?: string | null
          urgency?: Database["public"]["Enums"]["priority"] | null
        }
        Relationships: [
          {
            foreignKeyName: "requisitions_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "requisitions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "requisitions_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "requisitions_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "requisitions_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      reviews: {
        Row: {
          content_version: number | null
          created_at: string
          created_by: string | null
          decided_at: string
          decision: Database["public"]["Enums"]["review_decision"]
          files_url: string | null
          id: string
          kind: string
          note: string | null
          record_id: string
          record_type: string
          reviewer_id: string
          round: number
          score: number | null
          submitted_at: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          content_version?: number | null
          created_at?: string
          created_by?: string | null
          decided_at?: string
          decision: Database["public"]["Enums"]["review_decision"]
          files_url?: string | null
          id?: string
          kind?: string
          note?: string | null
          record_id: string
          record_type: string
          reviewer_id: string
          round?: number
          score?: number | null
          submitted_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          content_version?: number | null
          created_at?: string
          created_by?: string | null
          decided_at?: string
          decision?: Database["public"]["Enums"]["review_decision"]
          files_url?: string | null
          id?: string
          kind?: string
          note?: string | null
          record_id?: string
          record_type?: string
          reviewer_id?: string
          round?: number
          score?: number | null
          submitted_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reviews_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_reviewer_id_fkey"
            columns: ["reviewer_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      role_profiles: {
        Row: {
          capacity_points_per_week: number | null
          daily_update_required: boolean | null
          default_kpi_codes: string[] | null
          get_started_steps: NonNullable<Json>
          home_page: string
          joiner_items: NonNullable<Json>
          role: Database["public"]["Enums"]["app_role"]
        }
        ComputedFields: never
        Insert: {
          capacity_points_per_week?: number | null
          daily_update_required?: boolean | null
          default_kpi_codes?: string[] | null
          get_started_steps: NonNullable<Json>
          home_page: string
          joiner_items: NonNullable<Json>
          role: Database["public"]["Enums"]["app_role"]
        }
        Update: {
          capacity_points_per_week?: number | null
          daily_update_required?: boolean | null
          default_kpi_codes?: string[] | null
          get_started_steps?: NonNullable<Json>
          home_page?: string
          joiner_items?: NonNullable<Json>
          role?: Database["public"]["Enums"]["app_role"]
        }
        Relationships: []
      }
      saved_views: {
        Row: {
          created_at: string
          created_by: string | null
          filters: NonNullable<Json>
          id: string
          name: string
          page_key: string
          person_id: string
          removed_at: string | null
          shared: boolean | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          filters: NonNullable<Json>
          id?: string
          name: string
          page_key: string
          person_id: string
          removed_at?: string | null
          shared?: boolean | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          filters?: NonNullable<Json>
          id?: string
          name?: string
          page_key?: string
          person_id?: string
          removed_at?: string | null
          shared?: boolean | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "saved_views_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_views_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_views_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      sectors: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          id: string
          name: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sectors_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sectors_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      seo_issues: {
        Row: {
          agreed_for_month: string | null
          created_at: string
          created_by: string | null
          due_on: string | null
          fixed_on: string | null
          found_on: string | null
          id: string
          owner_id: string | null
          priority: boolean | null
          severity: Database["public"]["Enums"]["severity"] | null
          site_id: string
          status: Database["public"]["Enums"]["seo_issue_status"] | null
          title: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          agreed_for_month?: string | null
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          fixed_on?: string | null
          found_on?: string | null
          id?: string
          owner_id?: string | null
          priority?: boolean | null
          severity?: Database["public"]["Enums"]["severity"] | null
          site_id: string
          status?: Database["public"]["Enums"]["seo_issue_status"] | null
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          agreed_for_month?: string | null
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          fixed_on?: string | null
          found_on?: string | null
          id?: string
          owner_id?: string | null
          priority?: boolean | null
          severity?: Database["public"]["Enums"]["severity"] | null
          site_id?: string
          status?: Database["public"]["Enums"]["seo_issue_status"] | null
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "seo_issues_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seo_issues_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seo_issues_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "seo_sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seo_issues_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      seo_keywords: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          current_position: number | null
          id: string
          keyword: string
          last_checked_on: string | null
          priority: boolean | null
          site_id: string
          target_position: number
          updated_at: string
          updated_by: string | null
          url: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          current_position?: number | null
          id?: string
          keyword: string
          last_checked_on?: string | null
          priority?: boolean | null
          site_id: string
          target_position?: number
          updated_at?: string
          updated_by?: string | null
          url?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          current_position?: number | null
          id?: string
          keyword?: string
          last_checked_on?: string | null
          priority?: boolean | null
          site_id?: string
          target_position?: number
          updated_at?: string
          updated_by?: string | null
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "seo_keywords_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seo_keywords_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "seo_sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seo_keywords_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      seo_metrics_daily: {
        Row: {
          avg_position: number | null
          clicks: number | null
          date: string
          impressions: number | null
          organic_conversions: number | null
          organic_sessions: number | null
          site_id: string
        }
        ComputedFields: never
        Insert: {
          avg_position?: number | null
          clicks?: number | null
          date: string
          impressions?: number | null
          organic_conversions?: number | null
          organic_sessions?: number | null
          site_id: string
        }
        Update: {
          avg_position?: number | null
          clicks?: number | null
          date?: string
          impressions?: number | null
          organic_conversions?: number | null
          organic_sessions?: number | null
          site_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "seo_metrics_daily_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "seo_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      seo_sites: {
        Row: {
          brand_id: string
          connection_status:
            | Database["public"]["Enums"]["connection_status"]
            | null
          created_at: string
          created_by: string | null
          domain: string
          ga4_error: string | null
          ga4_property_id: string | null
          ga4_synced_at: string | null
          gsc_error: string | null
          gsc_property: string | null
          gsc_synced_at: string | null
          id: string
          owner_id: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          connection_status?:
            | Database["public"]["Enums"]["connection_status"]
            | null
          created_at?: string
          created_by?: string | null
          domain: string
          ga4_error?: string | null
          ga4_property_id?: string | null
          ga4_synced_at?: string | null
          gsc_error?: string | null
          gsc_property?: string | null
          gsc_synced_at?: string | null
          id?: string
          owner_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand_id?: string
          connection_status?:
            | Database["public"]["Enums"]["connection_status"]
            | null
          created_at?: string
          created_by?: string | null
          domain?: string
          ga4_error?: string | null
          ga4_property_id?: string | null
          ga4_synced_at?: string | null
          gsc_error?: string | null
          gsc_property?: string | null
          gsc_synced_at?: string | null
          id?: string
          owner_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "seo_sites_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seo_sites_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seo_sites_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seo_sites_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      service_pitches: {
        Row: {
          brand_id: string
          created_at: string
          created_by: string | null
          department_id: string
          id: string
          note: string | null
          outcome: Database["public"]["Enums"]["pitch_outcome"]
          outcome_at: string | null
          outcome_by: string | null
          pitched_by: string
          pitched_on: string
          service_id: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          created_at?: string
          created_by?: string | null
          department_id: string
          id?: string
          note?: string | null
          outcome?: Database["public"]["Enums"]["pitch_outcome"]
          outcome_at?: string | null
          outcome_by?: string | null
          pitched_by: string
          pitched_on?: string
          service_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand_id?: string
          created_at?: string
          created_by?: string | null
          department_id?: string
          id?: string
          note?: string | null
          outcome?: Database["public"]["Enums"]["pitch_outcome"]
          outcome_at?: string | null
          outcome_by?: string | null
          pitched_by?: string
          pitched_on?: string
          service_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "service_pitches_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_pitches_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_pitches_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_pitches_outcome_by_fkey"
            columns: ["outcome_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_pitches_pitched_by_fkey"
            columns: ["pitched_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_pitches_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_pitches_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      services: {
        Row: {
          active: boolean | null
          code: string
          created_at: string
          created_by: string | null
          deliverable_unit: string | null
          department_id: string | null
          description: string | null
          id: string
          min_monthly_fee: number | null
          name: string
          unit_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          code: string
          created_at?: string
          created_by?: string | null
          deliverable_unit?: string | null
          department_id?: string | null
          description?: string | null
          id?: string
          min_monthly_fee?: number | null
          name: string
          unit_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active?: boolean | null
          code?: string
          created_at?: string
          created_by?: string | null
          deliverable_unit?: string | null
          department_id?: string | null
          description?: string | null
          id?: string
          min_monthly_fee?: number | null
          name?: string
          unit_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "services_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "services_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "services_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "business_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "services_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      settings: {
        Row: {
          description: string | null
          key: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          key: string
          value: NonNullable<Json>
        }
        Update: {
          description?: string | null
          key?: string
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      setup_requests: {
        Row: {
          approver_id: string
          created_at: string
          created_by: string | null
          decided_at: string | null
          decision_note: string | null
          handover_from_id: string | null
          id: string
          joiner_setup_id: string | null
          kind: Database["public"]["Enums"]["setup_request_kind"]
          note: string | null
          person_id: string
          role_on_brand: Database["public"]["Enums"]["member_role"] | null
          scope_id: string
          status: Database["public"]["Enums"]["access_status"]
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          approver_id: string
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decision_note?: string | null
          handover_from_id?: string | null
          id?: string
          joiner_setup_id?: string | null
          kind: Database["public"]["Enums"]["setup_request_kind"]
          note?: string | null
          person_id: string
          role_on_brand?: Database["public"]["Enums"]["member_role"] | null
          scope_id: string
          status?: Database["public"]["Enums"]["access_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          approver_id?: string
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decision_note?: string | null
          handover_from_id?: string | null
          id?: string
          joiner_setup_id?: string | null
          kind?: Database["public"]["Enums"]["setup_request_kind"]
          note?: string | null
          person_id?: string
          role_on_brand?: Database["public"]["Enums"]["member_role"] | null
          scope_id?: string
          status?: Database["public"]["Enums"]["access_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "setup_requests_approver_id_fkey"
            columns: ["approver_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setup_requests_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setup_requests_handover_from_id_fkey"
            columns: ["handover_from_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setup_requests_joiner_setup_id_fkey"
            columns: ["joiner_setup_id"]
            isOneToOne: false
            referencedRelation: "joiner_setups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setup_requests_joiner_setup_id_fkey"
            columns: ["joiner_setup_id"]
            isOneToOne: false
            referencedRelation: "joiner_setups_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setup_requests_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setup_requests_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      sheet_files: {
        Row: {
          busy_until: string | null
          channel_id: string | null
          channel_until: string | null
          connected_by: string
          created_at: string
          created_by: string | null
          error: string | null
          fails: number
          file_id: string
          id: string
          last_change_at: string | null
          last_ok_at: string | null
          next_look_at: string
          prepare: string[] | null
          run_id: string | null
          share_note: string | null
          share_warning: string | null
          shared: Json | null
          status: Database["public"]["Enums"]["sheet_file_status"]
          title: string | null
          touched_at: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          busy_until?: string | null
          channel_id?: string | null
          channel_until?: string | null
          connected_by: string
          created_at?: string
          created_by?: string | null
          error?: string | null
          fails?: number
          file_id: string
          id?: string
          last_change_at?: string | null
          last_ok_at?: string | null
          next_look_at?: string
          prepare?: string[] | null
          run_id?: string | null
          share_note?: string | null
          share_warning?: string | null
          shared?: Json | null
          status?: Database["public"]["Enums"]["sheet_file_status"]
          title?: string | null
          touched_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          busy_until?: string | null
          channel_id?: string | null
          channel_until?: string | null
          connected_by?: string
          created_at?: string
          created_by?: string | null
          error?: string | null
          fails?: number
          file_id?: string
          id?: string
          last_change_at?: string | null
          last_ok_at?: string | null
          next_look_at?: string
          prepare?: string[] | null
          run_id?: string | null
          share_note?: string | null
          share_warning?: string | null
          shared?: Json | null
          status?: Database["public"]["Enums"]["sheet_file_status"]
          title?: string | null
          touched_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sheet_files_connected_by_fkey"
            columns: ["connected_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sheet_files_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sheet_files_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      sheet_rows: {
        Row: {
          answer: string | null
          cells: Json | null
          choices: Json | null
          created_at: string
          created_by: string | null
          from_start: boolean
          gone_at: string | null
          held: boolean
          held_text: Json | null
          id: string
          message: string | null
          not_same: string[] | null
          owed: Json | null
          panel: Json | null
          panel_at: string | null
          record_id: string | null
          row_key: string
          row_no: number | null
          same_as: string | null
          saved_at: string | null
          seen: Json | null
          seen_hash: string | null
          since: string | null
          status: Database["public"]["Enums"]["sheet_row_status"]
          tab_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          answer?: string | null
          cells?: Json | null
          choices?: Json | null
          created_at?: string
          created_by?: string | null
          from_start?: boolean
          gone_at?: string | null
          held?: boolean
          held_text?: Json | null
          id?: string
          message?: string | null
          not_same?: string[] | null
          owed?: Json | null
          panel?: Json | null
          panel_at?: string | null
          record_id?: string | null
          row_key: string
          row_no?: number | null
          same_as?: string | null
          saved_at?: string | null
          seen?: Json | null
          seen_hash?: string | null
          since?: string | null
          status?: Database["public"]["Enums"]["sheet_row_status"]
          tab_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          answer?: string | null
          cells?: Json | null
          choices?: Json | null
          created_at?: string
          created_by?: string | null
          from_start?: boolean
          gone_at?: string | null
          held?: boolean
          held_text?: Json | null
          id?: string
          message?: string | null
          not_same?: string[] | null
          owed?: Json | null
          panel?: Json | null
          panel_at?: string | null
          record_id?: string | null
          row_key?: string
          row_no?: number | null
          same_as?: string | null
          saved_at?: string | null
          seen?: Json | null
          seen_hash?: string | null
          since?: string | null
          status?: Database["public"]["Enums"]["sheet_row_status"]
          tab_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sheet_rows_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sheet_rows_tab_id_fkey"
            columns: ["tab_id"]
            isOneToOne: false
            referencedRelation: "sheet_tabs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sheet_rows_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      sheet_tabs: {
        Row: {
          content_hash: string | null
          created_at: string
          created_by: string | null
          department_id: string | null
          file_id: string
          gid: number
          header: string[] | null
          id: string
          kind: string | null
          laid_out: boolean
          leaders: Json | null
          lists_hash: string | null
          notes: Json | null
          person_id: string | null
          person_role: Database["public"]["Enums"]["app_role"] | null
          preview: Json | null
          rows_total: number
          saved_at: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["sheet_tab_status"]
          stopped_for: string | null
          title: string
          tried_at: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          content_hash?: string | null
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          file_id: string
          gid: number
          header?: string[] | null
          id?: string
          kind?: string | null
          laid_out?: boolean
          leaders?: Json | null
          lists_hash?: string | null
          notes?: Json | null
          person_id?: string | null
          person_role?: Database["public"]["Enums"]["app_role"] | null
          preview?: Json | null
          rows_total?: number
          saved_at?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["sheet_tab_status"]
          stopped_for?: string | null
          title: string
          tried_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          content_hash?: string | null
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          file_id?: string
          gid?: number
          header?: string[] | null
          id?: string
          kind?: string | null
          laid_out?: boolean
          leaders?: Json | null
          lists_hash?: string | null
          notes?: Json | null
          person_id?: string | null
          person_role?: Database["public"]["Enums"]["app_role"] | null
          preview?: Json | null
          rows_total?: number
          saved_at?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["sheet_tab_status"]
          stopped_for?: string | null
          title?: string
          tried_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sheet_tabs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sheet_tabs_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sheet_tabs_file_id_fkey"
            columns: ["file_id"]
            isOneToOne: false
            referencedRelation: "sheet_files"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sheet_tabs_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sheet_tabs_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      sheet_template_columns: {
        Row: {
          col_key: string
          col_order: number
          col_type: Database["public"]["Enums"]["sheet_column_type"]
          created_at: string
          created_by: string | null
          id: string
          label: string
          maps_to: string | null
          options: string[] | null
          required: boolean
          template_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          col_key: string
          col_order: number
          col_type: Database["public"]["Enums"]["sheet_column_type"]
          created_at?: string
          created_by?: string | null
          id?: string
          label: string
          maps_to?: string | null
          options?: string[] | null
          required?: boolean
          template_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          col_key?: string
          col_order?: number
          col_type?: Database["public"]["Enums"]["sheet_column_type"]
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string
          maps_to?: string | null
          options?: string[] | null
          required?: boolean
          template_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sheet_template_columns_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sheet_template_columns_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "sheet_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sheet_template_columns_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      sheet_templates: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          default_setup_by: Database["public"]["Enums"]["sheet_setup_by"]
          department_id: string | null
          id: string
          name: string
          role: Database["public"]["Enums"]["app_role"]
          row_grain: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          default_setup_by?: Database["public"]["Enums"]["sheet_setup_by"]
          department_id?: string | null
          id?: string
          name: string
          role: Database["public"]["Enums"]["app_role"]
          row_grain?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          default_setup_by?: Database["public"]["Enums"]["sheet_setup_by"]
          department_id?: string | null
          id?: string
          name?: string
          role?: Database["public"]["Enums"]["app_role"]
          row_grain?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sheet_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sheet_templates_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sheet_templates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      social_accounts: {
        Row: {
          brand_id: string
          connection_status:
            | Database["public"]["Enums"]["connection_status"]
            | null
          created_at: string
          created_by: string | null
          external_id: string | null
          handle: string
          id: string
          last_error: string | null
          last_synced_at: string | null
          owner_id: string | null
          platform: Database["public"]["Enums"]["social_platform"]
          posts_per_month_target: number | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          connection_status?:
            | Database["public"]["Enums"]["connection_status"]
            | null
          created_at?: string
          created_by?: string | null
          external_id?: string | null
          handle: string
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          owner_id?: string | null
          platform: Database["public"]["Enums"]["social_platform"]
          posts_per_month_target?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand_id?: string
          connection_status?:
            | Database["public"]["Enums"]["connection_status"]
            | null
          created_at?: string
          created_by?: string | null
          external_id?: string | null
          handle?: string
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          owner_id?: string | null
          platform?: Database["public"]["Enums"]["social_platform"]
          posts_per_month_target?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "social_accounts_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_accounts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_accounts_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_accounts_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      social_metrics_daily: {
        Row: {
          date: string
          engagements: number | null
          followers: number | null
          impressions: number | null
          link_clicks: number | null
          reach: number | null
          saves: number | null
          shares: number | null
          social_account_id: string
        }
        ComputedFields: never
        Insert: {
          date: string
          engagements?: number | null
          followers?: number | null
          impressions?: number | null
          link_clicks?: number | null
          reach?: number | null
          saves?: number | null
          shares?: number | null
          social_account_id: string
        }
        Update: {
          date?: string
          engagements?: number | null
          followers?: number | null
          impressions?: number | null
          link_clicks?: number | null
          reach?: number | null
          saves?: number | null
          shares?: number | null
          social_account_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "social_metrics_daily_social_account_id_fkey"
            columns: ["social_account_id"]
            isOneToOne: false
            referencedRelation: "social_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      sow_items: {
        Row: {
          acceptance_criteria: string | null
          archived_at: string | null
          created_at: string
          created_by: string | null
          deliverable: string
          exclusions: string | null
          goal_metric: string | null
          id: string
          owner_department_id: string | null
          owner_person_id: string | null
          quantity_per_month: number | null
          service_id: string
          sow_id: string
          timeline: string | null
          unit: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          acceptance_criteria?: string | null
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          deliverable: string
          exclusions?: string | null
          goal_metric?: string | null
          id?: string
          owner_department_id?: string | null
          owner_person_id?: string | null
          quantity_per_month?: number | null
          service_id: string
          sow_id: string
          timeline?: string | null
          unit?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          acceptance_criteria?: string | null
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          deliverable?: string
          exclusions?: string | null
          goal_metric?: string | null
          id?: string
          owner_department_id?: string | null
          owner_person_id?: string | null
          quantity_per_month?: number | null
          service_id?: string
          sow_id?: string
          timeline?: string | null
          unit?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sow_items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sow_items_owner_department_id_fkey"
            columns: ["owner_department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sow_items_owner_person_id_fkey"
            columns: ["owner_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sow_items_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sow_items_sow_id_fkey"
            columns: ["sow_id"]
            isOneToOne: false
            referencedRelation: "sows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sow_items_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      sows: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          brand_id: string | null
          client_signatory: string | null
          contract_id: string | null
          created_at: string
          created_by: string | null
          end_on: string | null
          file_url: string | null
          id: string
          imported_on: string | null
          opportunity_id: string | null
          proposal_id: string | null
          reporting_cadence: string | null
          review_requested_at: string | null
          sent_on: string | null
          signed_file_url: string | null
          signed_on: string | null
          start_on: string | null
          status: Database["public"]["Enums"]["sow_status"]
          updated_at: string
          updated_by: string | null
          version: number
          written_by: string | null
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          brand_id?: string | null
          client_signatory?: string | null
          contract_id?: string | null
          created_at?: string
          created_by?: string | null
          end_on?: string | null
          file_url?: string | null
          id?: string
          imported_on?: string | null
          opportunity_id?: string | null
          proposal_id?: string | null
          reporting_cadence?: string | null
          review_requested_at?: string | null
          sent_on?: string | null
          signed_file_url?: string | null
          signed_on?: string | null
          start_on?: string | null
          status?: Database["public"]["Enums"]["sow_status"]
          updated_at?: string
          updated_by?: string | null
          version?: number
          written_by?: string | null
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          brand_id?: string | null
          client_signatory?: string | null
          contract_id?: string | null
          created_at?: string
          created_by?: string | null
          end_on?: string | null
          file_url?: string | null
          id?: string
          imported_on?: string | null
          opportunity_id?: string | null
          proposal_id?: string | null
          reporting_cadence?: string | null
          review_requested_at?: string | null
          sent_on?: string | null
          signed_file_url?: string | null
          signed_on?: string | null
          start_on?: string | null
          status?: Database["public"]["Enums"]["sow_status"]
          updated_at?: string
          updated_by?: string | null
          version?: number
          written_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sows_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sows_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sows_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sows_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sows_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sows_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sows_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sows_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "proposals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sows_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "proposals_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sows_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sows_written_by_fkey"
            columns: ["written_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      studio_categories: {
        Row: {
          active: boolean
          code: string
          created_at: string
          created_by: string | null
          id: string
          name: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "studio_categories_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "studio_categories_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      studio_items: {
        Row: {
          approved_by_id: string | null
          asset_url: string | null
          brand_id: string
          brief_ready: boolean | null
          brief_ready_at: string | null
          category_id: string | null
          client_approved_at: string | null
          created_at: string
          created_by: string | null
          delivered_on: string | null
          due_on: string
          handover_files_url: string | null
          handover_ok: boolean | null
          id: string
          location: string | null
          owner_id: string
          rework: boolean | null
          rework_reason: string | null
          shoot_date: string | null
          shot_list_url: string | null
          sow_item_id: string | null
          stage: Database["public"]["Enums"]["studio_stage"]
          title: string
          type: Database["public"]["Enums"]["studio_type"]
          updated_at: string
          updated_by: string | null
          updated_by_name: string | null
          worker_ids: string[] | null
        }
        ComputedFields: never
        Insert: {
          approved_by_id?: string | null
          asset_url?: string | null
          brand_id: string
          brief_ready?: boolean | null
          brief_ready_at?: string | null
          category_id?: string | null
          client_approved_at?: string | null
          created_at?: string
          created_by?: string | null
          delivered_on?: string | null
          due_on: string
          handover_files_url?: string | null
          handover_ok?: boolean | null
          id?: string
          location?: string | null
          owner_id: string
          rework?: boolean | null
          rework_reason?: string | null
          shoot_date?: string | null
          shot_list_url?: string | null
          sow_item_id?: string | null
          stage?: Database["public"]["Enums"]["studio_stage"]
          title: string
          type: Database["public"]["Enums"]["studio_type"]
          updated_at?: string
          updated_by?: string | null
          updated_by_name?: string | null
          worker_ids?: string[] | null
        }
        Update: {
          approved_by_id?: string | null
          asset_url?: string | null
          brand_id?: string
          brief_ready?: boolean | null
          brief_ready_at?: string | null
          category_id?: string | null
          client_approved_at?: string | null
          created_at?: string
          created_by?: string | null
          delivered_on?: string | null
          due_on?: string
          handover_files_url?: string | null
          handover_ok?: boolean | null
          id?: string
          location?: string | null
          owner_id?: string
          rework?: boolean | null
          rework_reason?: string | null
          shoot_date?: string | null
          shot_list_url?: string | null
          sow_item_id?: string | null
          stage?: Database["public"]["Enums"]["studio_stage"]
          title?: string
          type?: Database["public"]["Enums"]["studio_type"]
          updated_at?: string
          updated_by?: string | null
          updated_by_name?: string | null
          worker_ids?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "studio_items_approved_by_id_fkey"
            columns: ["approved_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "studio_items_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "studio_items_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "studio_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "studio_items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "studio_items_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "studio_items_sow_item_id_fkey"
            columns: ["sow_item_id"]
            isOneToOne: false
            referencedRelation: "sow_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "studio_items_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      sync_runs: {
        Row: {
          complete_at: string | null
          connection_id: string | null
          created_at: string
          created_by: string | null
          error: string | null
          finished_at: string | null
          has_more: boolean | null
          id: string
          job: string
          lease_until: string | null
          operations: number | null
          provider: Database["public"]["Enums"]["provider"]
          resume: Json | null
          rows_failed: number | null
          rows_in: number | null
          rows_upserted: number | null
          secret_ref: string | null
          started_at: string
          status: Database["public"]["Enums"]["run_status"]
          targets_failed: number | null
          targets_total: number | null
          up_to_date: boolean | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          complete_at?: string | null
          connection_id?: string | null
          created_at?: string
          created_by?: string | null
          error?: string | null
          finished_at?: string | null
          has_more?: never
          id?: string
          job: string
          lease_until?: string | null
          operations?: number | null
          provider: Database["public"]["Enums"]["provider"]
          resume?: Json | null
          rows_failed?: number | null
          rows_in?: number | null
          rows_upserted?: number | null
          secret_ref?: string | null
          started_at?: string
          status?: Database["public"]["Enums"]["run_status"]
          targets_failed?: number | null
          targets_total?: number | null
          up_to_date?: boolean | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          complete_at?: string | null
          connection_id?: string | null
          created_at?: string
          created_by?: string | null
          error?: string | null
          finished_at?: string | null
          has_more?: never
          id?: string
          job?: string
          lease_until?: string | null
          operations?: number | null
          provider?: Database["public"]["Enums"]["provider"]
          resume?: Json | null
          rows_failed?: number | null
          rows_in?: number | null
          rows_upserted?: number | null
          secret_ref?: string | null
          started_at?: string
          status?: Database["public"]["Enums"]["run_status"]
          targets_failed?: number | null
          targets_total?: number | null
          up_to_date?: boolean | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sync_runs_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "integration_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sync_runs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sync_runs_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      task_events: {
        Row: {
          actor_id: string | null
          at: string
          created_at: string
          created_by: string | null
          from_value: string | null
          id: string
          kind: string
          note: string | null
          task_id: string
          to_value: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          at?: string
          created_at?: string
          created_by?: string | null
          from_value?: string | null
          id?: string
          kind: string
          note?: string | null
          task_id: string
          to_value?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          actor_id?: string | null
          at?: string
          created_at?: string
          created_by?: string | null
          from_value?: string | null
          id?: string
          kind?: string
          note?: string | null
          task_id?: string
          to_value?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "task_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_events_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_events_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_events_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      task_templates: {
        Row: {
          active: boolean | null
          brand_id: string | null
          created_at: string
          created_by: string | null
          department_id: string | null
          due_time: string | null
          for_role: Database["public"]["Enums"]["app_role"] | null
          gives_to: Database["public"]["Enums"]["recurring_receiver"]
          id: string
          instructions: string | null
          items: NonNullable<Json>
          name: string
          person_id: string | null
          recurrence: string | null
          service_id: string | null
          starts_on: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          due_time?: string | null
          for_role?: Database["public"]["Enums"]["app_role"] | null
          gives_to?: Database["public"]["Enums"]["recurring_receiver"]
          id?: string
          instructions?: string | null
          items: NonNullable<Json>
          name: string
          person_id?: string | null
          recurrence?: string | null
          service_id?: string | null
          starts_on?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active?: boolean | null
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          due_time?: string | null
          for_role?: Database["public"]["Enums"]["app_role"] | null
          gives_to?: Database["public"]["Enums"]["recurring_receiver"]
          id?: string
          instructions?: string | null
          items?: NonNullable<Json>
          name?: string
          person_id?: string | null
          recurrence?: string | null
          service_id?: string | null
          starts_on?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "task_templates_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_templates_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_templates_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_templates_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_templates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          acceptance_criteria: string | null
          acknowledged_at: string | null
          approved_at: string | null
          assigned_by: string
          assignee_id: string
          blocked_needed_from: string | null
          blocked_reason: string | null
          brand_id: string | null
          cancelled_reason: string | null
          closed_at: string | null
          created_at: string
          created_by: string | null
          deliverable_url: string | null
          department_id: string
          description: string | null
          due_at: string
          effort: Database["public"]["Enums"]["effort"]
          first_pass: boolean | null
          id: string
          key: string
          meet_url: string | null
          milestone_id: string | null
          priority: Database["public"]["Enums"]["priority"]
          project_id: string | null
          reviewed_at: string | null
          reviewer_id: string | null
          source: Database["public"]["Enums"]["task_source"] | null
          source_ref: string | null
          sow_item_id: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["task_status"]
          submitted_at: string | null
          template_id: string | null
          title: string
          unit_id: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          acceptance_criteria?: string | null
          acknowledged_at?: string | null
          approved_at?: string | null
          assigned_by: string
          assignee_id: string
          blocked_needed_from?: string | null
          blocked_reason?: string | null
          brand_id?: string | null
          cancelled_reason?: string | null
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          deliverable_url?: string | null
          department_id: string
          description?: string | null
          due_at: string
          effort?: Database["public"]["Enums"]["effort"]
          first_pass?: boolean | null
          id?: string
          key: string
          meet_url?: string | null
          milestone_id?: string | null
          priority?: Database["public"]["Enums"]["priority"]
          project_id?: string | null
          reviewed_at?: string | null
          reviewer_id?: string | null
          source?: Database["public"]["Enums"]["task_source"] | null
          source_ref?: string | null
          sow_item_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          submitted_at?: string | null
          template_id?: string | null
          title: string
          unit_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          acceptance_criteria?: string | null
          acknowledged_at?: string | null
          approved_at?: string | null
          assigned_by?: string
          assignee_id?: string
          blocked_needed_from?: string | null
          blocked_reason?: string | null
          brand_id?: string | null
          cancelled_reason?: string | null
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          deliverable_url?: string | null
          department_id?: string
          description?: string | null
          due_at?: string
          effort?: Database["public"]["Enums"]["effort"]
          first_pass?: boolean | null
          id?: string
          key?: string
          meet_url?: string | null
          milestone_id?: string | null
          priority?: Database["public"]["Enums"]["priority"]
          project_id?: string | null
          reviewed_at?: string | null
          reviewer_id?: string | null
          source?: Database["public"]["Enums"]["task_source"] | null
          source_ref?: string | null
          sow_item_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          submitted_at?: string | null
          template_id?: string | null
          title?: string
          unit_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tasks_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_blocked_needed_from_fkey"
            columns: ["blocked_needed_from"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_milestone_id_fkey"
            columns: ["milestone_id"]
            isOneToOne: false
            referencedRelation: "milestones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_reviewer_id_fkey"
            columns: ["reviewer_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_sow_item_id_fkey"
            columns: ["sow_item_id"]
            isOneToOne: false
            referencedRelation: "sow_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "task_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "business_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      thread_messages: {
        Row: {
          attachments: Json | null
          author_id: string
          body: string
          created_at: string
          created_by: string | null
          edited_at: string | null
          id: string
          kind: Database["public"]["Enums"]["message_kind"] | null
          mentions: string[] | null
          original_body: string | null
          removed_at: string | null
          system_event: string | null
          thread_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          attachments?: Json | null
          author_id: string
          body: string
          created_at?: string
          created_by?: string | null
          edited_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["message_kind"] | null
          mentions?: string[] | null
          original_body?: string | null
          removed_at?: string | null
          system_event?: string | null
          thread_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          attachments?: Json | null
          author_id?: string
          body?: string
          created_at?: string
          created_by?: string | null
          edited_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["message_kind"] | null
          mentions?: string[] | null
          original_body?: string | null
          removed_at?: string | null
          system_event?: string | null
          thread_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "thread_messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "thread_messages_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "thread_messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "thread_messages_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      thread_participants: {
        Row: {
          last_read_at: string | null
          muted: boolean | null
          person_id: string
          role: Database["public"]["Enums"]["participant_role"]
          thread_id: string
        }
        ComputedFields: never
        Insert: {
          last_read_at?: string | null
          muted?: boolean | null
          person_id: string
          role: Database["public"]["Enums"]["participant_role"]
          thread_id: string
        }
        Update: {
          last_read_at?: string | null
          muted?: boolean | null
          person_id?: string
          role?: Database["public"]["Enums"]["participant_role"]
          thread_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "thread_participants_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "thread_participants_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      threads: {
        Row: {
          anchor: string | null
          assignee_id: string | null
          brand_id: string | null
          created_at: string
          created_by: string | null
          department_id: string | null
          due_at: string | null
          escalated_at: string | null
          id: string
          last_message_at: string | null
          message_count: number | null
          page_key: string
          priority: Database["public"]["Enums"]["priority"] | null
          record_id: string | null
          record_label: string
          record_type: string
          resolved_at: string | null
          resolved_by: string | null
          status: Database["public"]["Enums"]["thread_status"]
          type: Database["public"]["Enums"]["thread_type"]
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          anchor?: string | null
          assignee_id?: string | null
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          due_at?: string | null
          escalated_at?: string | null
          id?: string
          last_message_at?: string | null
          message_count?: number | null
          page_key: string
          priority?: Database["public"]["Enums"]["priority"] | null
          record_id?: string | null
          record_label: string
          record_type: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["thread_status"]
          type?: Database["public"]["Enums"]["thread_type"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          anchor?: string | null
          assignee_id?: string | null
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          due_at?: string | null
          escalated_at?: string | null
          id?: string
          last_message_at?: string | null
          message_count?: number | null
          page_key?: string
          priority?: Database["public"]["Enums"]["priority"] | null
          record_id?: string | null
          record_label?: string
          record_type?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["thread_status"]
          type?: Database["public"]["Enums"]["thread_type"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "threads_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "threads_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "threads_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "threads_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "threads_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "threads_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      tracking_checks: {
        Row: {
          ad_account_id: string
          capi_ok: boolean | null
          checked_by: string | null
          checked_on: string
          created_at: string
          created_by: string | null
          events_ok: boolean | null
          id: string
          notes: string | null
          pixel_ok: boolean | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          capi_ok?: boolean | null
          checked_by?: string | null
          checked_on: string
          created_at?: string
          created_by?: string | null
          events_ok?: boolean | null
          id?: string
          notes?: string | null
          pixel_ok?: boolean | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          ad_account_id?: string
          capi_ok?: boolean | null
          checked_by?: string | null
          checked_on?: string
          created_at?: string
          created_by?: string | null
          events_ok?: boolean | null
          id?: string
          notes?: string | null
          pixel_ok?: boolean | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tracking_checks_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tracking_checks_checked_by_fkey"
            columns: ["checked_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tracking_checks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tracking_checks_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_stops: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          number_key: string
          started_at: string | null
          stopped_at: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          number_key: string
          started_at?: string | null
          stopped_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          number_key?: string
          started_at?: string | null
          stopped_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_stops_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_stops_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      work_sheet_columns: {
        Row: {
          added_by: string | null
          archived_at: string | null
          col_key: string
          col_order: number
          col_type: Database["public"]["Enums"]["sheet_column_type"]
          created_at: string
          created_by: string | null
          id: string
          label: string
          maps_to: string | null
          options: string[] | null
          required: boolean
          source: string
          updated_at: string
          updated_by: string | null
          work_sheet_id: string
        }
        ComputedFields: never
        Insert: {
          added_by?: string | null
          archived_at?: string | null
          col_key: string
          col_order: number
          col_type: Database["public"]["Enums"]["sheet_column_type"]
          created_at?: string
          created_by?: string | null
          id?: string
          label: string
          maps_to?: string | null
          options?: string[] | null
          required?: boolean
          source?: string
          updated_at?: string
          updated_by?: string | null
          work_sheet_id: string
        }
        Update: {
          added_by?: string | null
          archived_at?: string | null
          col_key?: string
          col_order?: number
          col_type?: Database["public"]["Enums"]["sheet_column_type"]
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string
          maps_to?: string | null
          options?: string[] | null
          required?: boolean
          source?: string
          updated_at?: string
          updated_by?: string | null
          work_sheet_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_sheet_columns_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheet_columns_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheet_columns_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheet_columns_work_sheet_id_fkey"
            columns: ["work_sheet_id"]
            isOneToOne: false
            referencedRelation: "work_sheets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheet_columns_work_sheet_id_fkey"
            columns: ["work_sheet_id"]
            isOneToOne: false
            referencedRelation: "work_sheets_public"
            referencedColumns: ["id"]
          },
        ]
      }
      work_sheet_rows: {
        Row: {
          brand_id: string | null
          cells: NonNullable<Json>
          created_at: string
          created_by: string | null
          daily_update_id: string | null
          errors: Json | null
          id: string
          person_id: string
          read_at: string
          row_date: string | null
          row_key: string
          sheet_row: number | null
          status: string
          updated_at: string
          updated_by: string | null
          work_sheet_id: string
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          cells: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          daily_update_id?: string | null
          errors?: Json | null
          id?: string
          person_id: string
          read_at: string
          row_date?: string | null
          row_key: string
          sheet_row?: number | null
          status?: string
          updated_at?: string
          updated_by?: string | null
          work_sheet_id: string
        }
        Update: {
          brand_id?: string | null
          cells?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          daily_update_id?: string | null
          errors?: Json | null
          id?: string
          person_id?: string
          read_at?: string
          row_date?: string | null
          row_key?: string
          sheet_row?: number | null
          status?: string
          updated_at?: string
          updated_by?: string | null
          work_sheet_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_sheet_rows_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheet_rows_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheet_rows_daily_update_id_fkey"
            columns: ["daily_update_id"]
            isOneToOne: false
            referencedRelation: "daily_update_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheet_rows_daily_update_id_fkey"
            columns: ["daily_update_id"]
            isOneToOne: false
            referencedRelation: "daily_updates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheet_rows_daily_update_id_fkey"
            columns: ["daily_update_id"]
            isOneToOne: false
            referencedRelation: "daily_updates_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheet_rows_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheet_rows_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheet_rows_work_sheet_id_fkey"
            columns: ["work_sheet_id"]
            isOneToOne: false
            referencedRelation: "work_sheets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheet_rows_work_sheet_id_fkey"
            columns: ["work_sheet_id"]
            isOneToOne: false
            referencedRelation: "work_sheets_public"
            referencedColumns: ["id"]
          },
        ]
      }
      work_sheets: {
        Row: {
          created_at: string
          created_by: string | null
          google_file_id: string | null
          header_locked: boolean
          id: string
          last_sync_error: string | null
          last_synced_at: string | null
          linked_existing: boolean
          made_at: string | null
          made_by: string | null
          person_id: string
          rows_invalid: number
          rows_synced: number
          setup_by: Database["public"]["Enums"]["sheet_setup_by"]
          status: Database["public"]["Enums"]["work_sheet_status"]
          template_id: string | null
          updated_at: string
          updated_by: string | null
          url: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          google_file_id?: string | null
          header_locked?: boolean
          id?: string
          last_sync_error?: string | null
          last_synced_at?: string | null
          linked_existing?: boolean
          made_at?: string | null
          made_by?: string | null
          person_id: string
          rows_invalid?: number
          rows_synced?: number
          setup_by: Database["public"]["Enums"]["sheet_setup_by"]
          status?: Database["public"]["Enums"]["work_sheet_status"]
          template_id?: string | null
          updated_at?: string
          updated_by?: string | null
          url?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          google_file_id?: string | null
          header_locked?: boolean
          id?: string
          last_sync_error?: string | null
          last_synced_at?: string | null
          linked_existing?: boolean
          made_at?: string | null
          made_by?: string | null
          person_id?: string
          rows_invalid?: number
          rows_synced?: number
          setup_by?: Database["public"]["Enums"]["sheet_setup_by"]
          status?: Database["public"]["Enums"]["work_sheet_status"]
          template_id?: string | null
          updated_at?: string
          updated_by?: string | null
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "work_sheets_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheets_made_by_fkey"
            columns: ["made_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheets_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheets_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "sheet_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheets_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      brand_contacts_public: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          brand_id: string | null
          created_at: string | null
          created_by: string | null
          designation: string | null
          email: string | null
          id: string | null
          is_approver: boolean | null
          is_billing: boolean | null
          is_decision_maker: boolean | null
          is_primary: boolean | null
          name: string | null
          phone: string | null
          receives_daily_report: boolean | null
          updated_at: string | null
          updated_by: string | null
          whatsapp_opt_in: boolean | null
          whatsapp_opt_in_at: string | null
          whatsapp_stopped_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "brand_contacts_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_contacts_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_contacts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_contacts_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      candidates_public: {
        Row: {
          cleared_at: string | null
          consent_on: string | null
          created_at: string | null
          created_by: string | null
          email: string | null
          id: string | null
          joined: boolean | null
          joining_on: string | null
          name: string | null
          offer_accepted: boolean | null
          offer_issued_on: string | null
          owner_id: string | null
          requisition_id: string | null
          source: string | null
          stage: Database["public"]["Enums"]["candidate_stage"] | null
          stage_at: string | null
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "candidates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidates_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidates_requisition_id_fkey"
            columns: ["requisition_id"]
            isOneToOne: false
            referencedRelation: "requisitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_services_public: {
        Row: {
          brand_id: string | null
          contract_id: string | null
          created_at: string | null
          created_by: string | null
          end_on: string | null
          id: string | null
          monthly_fee: number | null
          one_time_fee: number | null
          service_code: string | null
          service_id: string | null
          service_name: string | null
          start_on: string | null
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "contract_services_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_services_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_services_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_services_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_services_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      contracts_public: {
        Row: {
          approved_by: string | null
          below_billing_rule: boolean | null
          brand_id: string | null
          created_at: string | null
          created_by: string | null
          end_decided_at: string | null
          end_on: string | null
          ended_at: string | null
          gst_rate: number | null
          id: string | null
          monthly_fee: number | null
          number: string | null
          one_time_fee: number | null
          opportunity_id: string | null
          payment_terms_days: number | null
          performance_terms: Json | null
          pricing_model: Database["public"]["Enums"]["pricing_model"] | null
          renewal_on: string | null
          signed_deed_url: string | null
          signed_on: string | null
          start_on: string | null
          status: Database["public"]["Enums"]["contract_status"] | null
          term_months: number | null
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "contracts_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      creators_public: {
        Row: {
          avg_views: number | null
          categories: string[] | null
          city: string | null
          contact_email: string | null
          contact_phone: string | null
          created_at: string | null
          created_by: string | null
          engagement_rate: number | null
          followers: number | null
          handle: string | null
          id: string | null
          internal_score: number | null
          last_outreach_at: string | null
          manager_name: string | null
          name: string | null
          platform: Database["public"]["Enums"]["social_platform"] | null
          profile_url: string | null
          rate_card: Json | null
          sector_id: string | null
          status: string | null
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "creators_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creators_sector_id_fkey"
            columns: ["sector_id"]
            isOneToOne: false
            referencedRelation: "sectors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creators_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_update_status: {
        Row: {
          id: string | null
          is_late: boolean | null
          person_id: string | null
          submitted_at: string | null
          work_date: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string | null
          is_late?: boolean | null
          person_id?: string | null
          submitted_at?: string | null
          work_date?: string | null
        }
        Update: {
          id?: string | null
          is_late?: boolean | null
          person_id?: string | null
          submitted_at?: string | null
          work_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "daily_updates_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_updates_public: {
        Row: {
          blocker: string | null
          completed: string | null
          created_at: string | null
          created_by: string | null
          dept_fields: Json | null
          id: string | null
          in_progress: string | null
          is_late: boolean | null
          next_step: string | null
          no_blocker: boolean | null
          pending: string | null
          person_id: string | null
          submitted_at: string | null
          updated_at: string | null
          updated_by: string | null
          work_date: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "daily_updates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_updates_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_updates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      hr_requests_public: {
        Row: {
          created_at: string | null
          created_by: string | null
          due_at: string | null
          founder_only: boolean | null
          given_to_hr_at: string | null
          id: string | null
          person_id: string | null
          resolved_at: string | null
          status: Database["public"]["Enums"]["request_status"] | null
          summary: string | null
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "hr_requests_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hr_requests_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hr_requests_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      joiner_setups_public: {
        Row: {
          approver_id: string | null
          buddy_id: string | null
          cancelled_reason: string | null
          checks: Json | null
          created_at: string | null
          created_by: string | null
          created_person_at: string | null
          decided_at: string | null
          decision_note: string | null
          department_id: string | null
          draft: Json | null
          full_name: string | null
          id: string | null
          intro_meeting_at: string | null
          joining_on: string | null
          manager_id: string | null
          person_id: string | null
          policies: string[] | null
          role: Database["public"]["Enums"]["app_role"] | null
          sheet_columns: Json | null
          sheet_link: string | null
          sheet_setup_by: Database["public"]["Enums"]["sheet_setup_by"] | null
          sheet_template_id: string | null
          status: Database["public"]["Enums"]["joiner_setup_status"] | null
          step: number | null
          submitted_at: string | null
          submitted_by: string | null
          tools: string[] | null
          updated_at: string | null
          updated_by: string | null
          welcome_note: string | null
          work_email: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "joiner_setups_approver_id_fkey"
            columns: ["approver_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_buddy_id_fkey"
            columns: ["buddy_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_manager_id_fkey"
            columns: ["manager_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_sheet_template_id_fkey"
            columns: ["sheet_template_id"]
            isOneToOne: false
            referencedRelation: "sheet_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "joiner_setups_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      leave_requests_public: {
        Row: {
          created_at: string | null
          created_by: string | null
          decided_at: string | null
          decided_by: string | null
          from_date: string | null
          id: string | null
          kind: string | null
          person_id: string | null
          reason: string | null
          status: Database["public"]["Enums"]["leave_status"] | null
          to_date: string | null
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "leave_requests_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_requests_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_requests_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_requests_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      meeting_participants_public: {
        Row: {
          created_at: string | null
          created_by: string | null
          external_email: string | null
          id: string | null
          meeting_id: string | null
          person_id: string | null
          removed_at: string | null
          required: boolean | null
          response: Database["public"]["Enums"]["rsvp"] | null
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "meeting_participants_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_participants_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_participants_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_participants_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      opportunities_public: {
        Row: {
          account_manager_id: string | null
          brand_id: string | null
          city: string | null
          code: string | null
          company_name: string | null
          competitor_context: string | null
          contact_email: string | null
          contact_name: string | null
          contact_phone: string | null
          created_at: string | null
          created_by: string | null
          crm_lead_id: string | null
          duplicate_of: string | null
          expected_monthly_value: number | null
          expected_term_months: number | null
          first_contacted_at: string | null
          follow_up_on: string | null
          id: string | null
          lost_at_stage: Database["public"]["Enums"]["opp_stage"] | null
          lost_reason: string | null
          next_action: string | null
          next_action_due_on: string | null
          nurture_until: string | null
          owner_assigned_at: string | null
          owner_id: string | null
          qualification: Database["public"]["Enums"]["qualification"] | null
          sector_id: string | null
          services_interested: string[] | null
          source: Database["public"]["Enums"]["lead_source"] | null
          source_detail: string | null
          stage: Database["public"]["Enums"]["opp_stage"] | null
          stage_entered_at: string | null
          updated_at: string | null
          updated_by: string | null
          won_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "opportunities_account_manager_id_fkey"
            columns: ["account_manager_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_duplicate_of_fkey"
            columns: ["duplicate_of"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_duplicate_of_fkey"
            columns: ["duplicate_of"]
            isOneToOne: false
            referencedRelation: "opportunities_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_sector_id_fkey"
            columns: ["sector_id"]
            isOneToOne: false
            referencedRelation: "sectors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      people_costs_public: {
        Row: {
          created_at: string | null
          created_by: string | null
          effective_from: string | null
          id: string | null
          monthly_cost: number | null
          person_id: string | null
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "people_costs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "people_costs_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "people_costs_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      people_private_public: {
        Row: {
          date_of_birth: string | null
          documents_complete: boolean | null
          documents_due_on: string | null
          emergency_contact: string | null
          person_id: string | null
          personal_email: string | null
          personal_phone: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "people_private_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: true
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      projects_public: {
        Row: {
          approval_asker_ids: string[] | null
          approval_owner_ids: string[] | null
          approved_at: string | null
          approved_by: string | null
          approver_id: string | null
          brand_id: string | null
          code: string | null
          created_at: string | null
          created_by: string | null
          department_id: string | null
          description: string | null
          docs_complete: boolean | null
          health: Database["public"]["Enums"]["health"] | null
          health_reason: string | null
          id: string | null
          kind: Database["public"]["Enums"]["project_kind"] | null
          name: string | null
          needs_approval: boolean | null
          next_milestone_id: string | null
          owner_id: string | null
          proposal_version: number | null
          start_on: string | null
          status: Database["public"]["Enums"]["project_status"] | null
          target_end_on: string | null
          unit_id: string | null
          updated_at: string | null
          updated_by: string | null
          value: number | null
          waiting_since: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "projects_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_approver_id_fkey"
            columns: ["approver_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_next_milestone_id_fkey"
            columns: ["next_milestone_id"]
            isOneToOne: false
            referencedRelation: "milestones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "business_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      proposals_public: {
        Row: {
          approved_at: string | null
          approver_id: string | null
          below_billing_rule: boolean | null
          brief_sent_at: string | null
          created_at: string | null
          created_by: string | null
          decision_due_on: string | null
          file_url: string | null
          follow_up_due_on: string | null
          id: string | null
          last_follow_up_at: string | null
          monthly_value: number | null
          opportunity_id: string | null
          prepared_by: string | null
          sent_at: string | null
          services: string[] | null
          status: Database["public"]["Enums"]["proposal_status"] | null
          term_months: number | null
          updated_at: string | null
          updated_by: string | null
          valid_until: string | null
          value: number | null
          version: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "proposals_approver_id_fkey"
            columns: ["approver_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposals_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposals_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposals_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposals_prepared_by_fkey"
            columns: ["prepared_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposals_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      work_sheets_public: {
        Row: {
          created_at: string | null
          created_by: string | null
          google_file_id: string | null
          header_locked: boolean | null
          id: string | null
          last_sync_error: string | null
          last_synced_at: string | null
          linked_existing: boolean | null
          made_at: string | null
          made_by: string | null
          person_id: string | null
          rows_invalid: number | null
          rows_synced: number | null
          setup_by: Database["public"]["Enums"]["sheet_setup_by"] | null
          status: Database["public"]["Enums"]["work_sheet_status"] | null
          template_id: string | null
          updated_at: string | null
          updated_by: string | null
          url: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "work_sheets_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheets_made_by_fkey"
            columns: ["made_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheets_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheets_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "sheet_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sheets_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      accept_handoff: {
        Args: {
          p_assignee_id: string
          p_description?: string
          p_due_at: string
          p_handoff_id: string
          p_title?: string
        }
        Returns: {
          created: boolean
          task_id: string
          task_key: string
        }[]
      }
      access_requests_overview: {
        Args: Record<PropertyKey, never>
        Returns: {
          approver_name: string
          can_decide: boolean
          can_revoke: boolean
          created_at: string
          decided_at: string
          decider_name: string
          decision_note: string
          grant_ends_at: string
          grant_id: string
          grant_until: string
          id: string
          mine: boolean
          on_behalf_of_name: string
          person_id: string
          person_name: string
          reason: string
          routed_to_me: boolean
          scope_id: string
          scope_label: string
          scope_path: string
          scope_type: Database["public"]["Enums"]["scope_type"]
          shown_status: string
          status: Database["public"]["Enums"]["access_status"]
          why_not: string
        }[]
      }
      access_scope_exists: {
        Args: {
          p_scope_id: string
          p_scope_type: Database["public"]["Enums"]["scope_type"]
        }
        Returns: boolean
      }
      access_target: {
        Args: {
          p_ref: string
          p_scope_type: Database["public"]["Enums"]["scope_type"]
        }
        Returns: {
          approver_name: string
          grant_ends_at: string
          has_access: boolean
          label: string
          open_requests: number
          pending_request_id: string
          pending_since: string
          scope_id: string
          scope_type: Database["public"]["Enums"]["scope_type"]
        }[]
      }
      acknowledge_performance_review: {
        Args: { p_comment?: string; p_id: string }
        Returns: undefined
      }
      ad_replacement_due: { Args: Record<PropertyKey, never>; Returns: string }
      ad_replacements: {
        Args: { p_brand_id?: string; p_open?: boolean }
        Returns: {
          ad_creative_id: string
          ad_name: string
          asked_at: string
          asked_by: string
          brand_id: string
          brand_name: string
          brand_slug: string
          due_on: string
          format: Database["public"]["Enums"]["creative_format"]
          from_department: string
          handoff_id: string
          platform: string
          status: Database["public"]["Enums"]["handoff_status"]
          thumbnail_url: string
        }[]
      }
      add_to_chat: { Args: { p_chat_id: string; p_people: string[] }; Returns: number }
      ads_accounts: {
        Args: { p_brand_id?: string }
        Returns: {
          ad_account_id: string
          budget: number
          budget_from: string
          cap_pct: number
          cap_state: string
          fresh: boolean
          last_check_on: string
          last_day: string
          month_spend: number
          needs_check: boolean
          next_check_on: string
          pace_days: number
          pace_pct: number
          pace_state: string
          plan_amount: number
          platform_accounts: number
          spend_at: string
          spend_today: number
          today: string
          up_to_date: boolean
        }[]
      }
      ads_sync_done: {
        Args: {
          p_ad_account_id: string
          p_error?: string
          p_history_read?: boolean
          p_read_to: string
          p_status?: string
        }
        Returns: undefined
      }
      ads_sync_targets: {
        Args: { p_provider: string }
        Returns: {
          ad_account_id: string
          awaited: boolean
          external_id: string
          is_new: boolean
          objective: string
        }[]
      }
      ads_sync_token_refused: {
        Args: { p_error: string; p_provider: string }
        Returns: undefined
      }
      ads_sync_write: {
        Args: { p_ad_account_id: string; p_rows: Json }
        Returns: number
      }
      ads_sync_write_google: {
        Args: { p_ad_account_id: string; p_rows: Json }
        Returns: number
      }
      ads_totals: {
        Args: {
          p_ad_account_id?: string
          p_brand_id?: string
          p_by_campaign?: boolean
        }
        Returns: {
          ad_account_id: string
          campaign_id: string
          clicks: number
          complete: boolean
          first_day: string
          impressions: number
          last_day: string
          leads: number
          period: string
          purchases: number
          results: number
          revenue: number
          spend: number
        }[]
      }
      alert_act: {
        Args: {
          p_action: string
          p_alert_id: string
          p_note?: string
          p_owner?: string
          p_until?: string
        }
        Returns: {
          ack_note: string | null
          acknowledged_at: string | null
          acknowledged_by: string | null
          brand_id: string | null
          created_at: string
          created_by: string | null
          dedupe_key: string
          department_id: string | null
          detail: string
          escalated_at: string | null
          escalation_level: number | null
          first_seen_at: string
          id: string
          last_seen_at: string
          link_path: string
          link_query: string | null
          owner_id: string
          record_id: string | null
          record_type: string
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          rule_code: string
          rule_owner_id: string | null
          severity: Database["public"]["Enums"]["severity"]
          snooze_seconds: number
          snoozed_until: string | null
          state: Database["public"]["Enums"]["alert_state"]
          task_id: string | null
          title: string
          updated_at: string
          updated_by: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "alerts"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      alert_badges_for: {
        Args: { p_keys: Json }
        Returns: {
          newest_alert_id: string
          open_count: number
          record_id: string
          record_type: string
          top_severity: Database["public"]["Enums"]["severity"]
        }[]
      }
      alert_handover_people: {
        Args: { p_alert_id: string }
        Returns: {
          person_id: string
          person_name: string
          role: Database["public"]["Enums"]["app_role"]
        }[]
      }
      alert_make_task: {
        Args: {
          p_alert_id: string
          p_assignee_id?: string
          p_description?: string
          p_due_at?: string
          p_priority?: Database["public"]["Enums"]["priority"]
          p_title: string
        }
        Returns: {
          created: boolean
          task_id: string
        }[]
      }
      alert_rules_overview: {
        Args: Record<PropertyKey, never>
        Returns: {
          can_edit: boolean
          code: string
          editable_columns: string[]
          enabled: boolean
          escalation: Json
          escalation_in_force: Json
          manual_resolve: boolean
          name: string
          param_defaults: Json
          params: Json
          run_bucket: string
          runs: boolean
          schedule: string
          severity: Database["public"]["Enums"]["severity"]
        }[]
      }
      alert_rules_state: {
        Args: Record<PropertyKey, never>
        Returns: {
          changed_at: string
          changed_by: string
          code: string
          first_also: string[]
          limits: Json
          open_count: number
          standard_ladder: Json
        }[]
      }
      alert_window: { Args: { p_alert_id: string }; Returns: Json }
      alert_window_act: {
        Args: {
          p_action: string
          p_alert_id: string
          p_note?: string
          p_owner?: string
          p_seen: string
          p_until?: string
        }
        Returns: Json
      }
      approve_budget_plan: {
        Args: { p_plan_id: string; p_seen: string }
        Returns: undefined
      }
      approve_client_report: {
        Args: { p_report_id: string; p_seen: string; p_summary: string }
        Returns: undefined
      }
      approve_sow: {
        Args: { p_seen: Json; p_sow_id: string }
        Returns: undefined
      }
      ask_interview: {
        Args: { p_candidate_id: string; p_wanted_by: string }
        Returns: undefined
      }
      assign_policy: {
        Args: {
          p_department_id?: string
          p_person_id?: string
          p_policy: string
        }
        Returns: Json
      }
      audit_config_entries: {
        Args: { p_key: string; p_table: string }
        Returns: number[]
      }
      audit_coverage: {
        Args: Record<PropertyKey, never>
        Returns: {
          column_name: string
          kind: string
          table_name: string
        }[]
      }
      audit_images: {
        Args: { p_ids: number[] }
        Returns: {
          after: Json
          before: Json
          id: number
        }[]
      }
      book_interview: {
        Args: {
          p_candidate_id: string
          p_conflict_reason?: string
          p_details: Json
          p_interview_id: string
          p_people: string[]
          p_seen?: Json
          p_version: string
        }
        Returns: Json
      }
      brand_changes: {
        Args: { p_brand_id: string; p_limit?: number }
        Returns: {
          at: string
          detail: string
          new_value: string
          old_value: string
          record_id: string
          still_archived: boolean
          what: string
          who: string
        }[]
      }
      brand_deliverables: {
        Args: { p_brand_id: string; p_months?: number }
        Returns: {
          behind: boolean
          can_correct: boolean
          corrected_at: string
          corrected_by_name: string
          correction_note: string
          correction_qty: number
          deliverable: string
          delivered_qty: number
          department: string
          expected_qty: number
          from_day: string
          id: string
          in_force: boolean
          month: string
          note: string
          planned_qty: number
          service: string
          sow_item_id: string
          sow_version: number
          to_day: string
          undated: number
          unit: string
          was_paused: boolean
        }[]
      }
      brand_team_choices: { Args: { p_brand_id: string }; Returns: Json }
      brand_work_lines: {
        Args: { p_brand_id: string; p_from: string; p_to: string }
        Returns: {
          day: string
          hours: number
          line_id: string
          on_brand: boolean
          person_id: string
          person_name: string
          status: string
          task_hidden: boolean
          task_id: string
          task_key: string
          task_title: string
        }[]
      }
      brands_delivery: {
        Args: Record<PropertyKey, never>
        Returns: {
          behind: number
          brand_id: string
          done: number
          not_counted: number
          open: number
        }[]
      }
      calendar_finish: {
        Args: {
          p_done?: number
          p_error: string
          p_full: boolean
          p_items?: number
          p_status: Database["public"]["Enums"]["run_status"]
        }
        Returns: undefined
      }
      calendar_report: { Args: { p_results: Json }; Returns: Json }
      calendar_status: {
        Args: Record<PropertyKey, never>
        Returns: {
          connected: boolean
          last_ok_at: string
        }[]
      }
      calendar_work: { Args: { p_live: boolean }; Returns: Json }
      can_approve_budget_plan: {
        Args: { p_brand_id: string }
        Returns: boolean
      }
      can_approve_campaign_creator: {
        Args: { p_campaign_id: string }
        Returns: boolean
      }
      can_attach_to_chat: { Args: { p_chat_id: string; p_path: string }; Returns: boolean }
      can_attach_to_thread: {
        Args: { p_path: string; p_thread_id: string }
        Returns: boolean
      }
      can_check_task: { Args: { p_task_id: string }; Returns: boolean }
      can_correct_deliverable: {
        Args: { p_brand_id: string; p_month: string; p_sow_item_id: string }
        Returns: boolean
      }
      can_decide_access_request: {
        Args: { p_person_id: string }
        Returns: boolean
      }
      can_decide_request_of: { Args: { p_person_id: string }; Returns: boolean }
      can_edit_ad_account: {
        Args: { p_ad_account_id: string }
        Returns: boolean
      }
      can_edit_alert_rule: { Args: { p_code: string }; Returns: boolean }
      can_edit_blocker_for: {
        Args: {
          p_brand_id: string
          p_owner_id: string
          p_project_id: string
          p_raised_by: string
          p_task_id: string
        }
        Returns: boolean
      }
      can_edit_brand: { Args: { p_brand_id: string }; Returns: boolean }
      can_edit_brand_members: {
        Args: {
          p_brand_id: string
          p_department_id: string
          p_person_id: string
          p_role_on_brand: Database["public"]["Enums"]["member_role"]
        }
        Returns: boolean
      }
      can_edit_brand_work: {
        Args: { p_brand_id: string; p_department_code: string }
        Returns: boolean
      }
      can_edit_brands_work: {
        Args: { p_brand_ids: string[]; p_department_code: string }
        Returns: string[]
      }
      can_edit_candidates_of: {
        Args: { p_requisition_id: string }
        Returns: boolean
      }
      can_edit_competitor: {
        Args: { p_competitor_id: string }
        Returns: boolean
      }
      can_edit_daily_update: {
        Args: { p_daily_update_id: string }
        Returns: boolean
      }
      can_edit_deliverable: {
        Args: { p_brand_id: string; p_sow_item_id: string }
        Returns: boolean
      }
      can_edit_handoff_for: {
        Args: { p_from: string; p_requested_by: string; p_to: string }
        Returns: boolean
      }
      can_edit_influencer_campaign: {
        Args: { p_campaign_id: string }
        Returns: boolean
      }
      can_edit_influencer_pool: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      can_edit_insight: { Args: { p_brand_id: string }; Returns: boolean }
      can_edit_invoice: { Args: { p_invoice_id: string }; Returns: boolean }
      can_edit_invoice_for: {
        Args: { p_brand_id: string; p_contract_id: string }
        Returns: boolean
      }
      can_edit_kpi_scope: {
        Args: { p_scope_id: string; p_scope_type: string }
        Returns: boolean
      }
      can_edit_meeting: { Args: { p_meeting_id: string }; Returns: boolean }
      can_edit_opportunity: {
        Args: { p_opportunity_id: string }
        Returns: boolean
      }
      can_edit_project: { Args: { p_project_id: string }; Returns: boolean }
      can_edit_proposal: { Args: { p_proposal_id: string }; Returns: boolean }
      can_edit_requisition: {
        Args: { p_department_id: string }
        Returns: boolean
      }
      can_edit_seo_site: { Args: { p_site_id: string }; Returns: boolean }
      can_edit_setting: { Args: { p_key: string }; Returns: boolean }
      can_edit_sow: { Args: { p_sow_id: string }; Returns: boolean }
      can_edit_sow_for: {
        Args: {
          p_brand_id: string
          p_contract_id: string
          p_opportunity_id: string
        }
        Returns: boolean
      }
      can_edit_sow_item: { Args: { p_sow_item_id: string }; Returns: boolean }
      can_edit_sow_line: {
        Args: {
          p_owner_department_id: string
          p_service_id: string
          p_sow_id: string
        }
        Returns: boolean
      }
      can_edit_task: { Args: { p_task_id: string }; Returns: boolean }
      can_hand_on_task: { Args: { p_task_id: string }; Returns: boolean }
      can_join_live_topic: { Args: { p_topic: string }; Returns: boolean }
      can_join_person_topic: { Args: { p_topic: string }; Returns: boolean }
      can_lead_department: {
        Args: { p_department_id: string }
        Returns: boolean
      }
      can_link_ad_campaign: {
        Args: { p_ad_account_id: string; p_campaign_id: string }
        Returns: boolean
      }
      can_link_ad_creative: {
        Args: { p_ad_account_id: string; p_studio_item_id: string }
        Returns: boolean
      }
      can_link_content: {
        Args: {
          p_brand_id: string
          p_social_account_id: string
          p_studio_item_id: string
        }
        Returns: boolean
      }
      can_link_meeting: {
        Args: {
          p_brand_id: string
          p_opportunity_id: string
          p_project_id: string
        }
        Returns: boolean
      }
      can_link_outreach: {
        Args: {
          p_brand_id: string
          p_campaign_id: string
          p_creator_id: string
        }
        Returns: boolean
      }
      can_link_release: {
        Args: { p_project_id: string; p_release_id: string }
        Returns: boolean
      }
      can_link_sow_item: {
        Args: { p_brand_id: string; p_sow_item_id: string }
        Returns: boolean
      }
      can_link_studio_item: {
        Args: { p_brand_id: string; p_sow_item_id: string }
        Returns: boolean
      }
      can_log_daily_item: {
        Args: { p_brand_id: string; p_task_id: string }
        Returns: boolean
      }
      can_manage_person: { Args: { p_person_id: string }; Returns: boolean }
      can_oversee_department: {
        Args: { p_department_id: string }
        Returns: boolean
      }
      can_raise_blocker_for: {
        Args: {
          p_brand_id: string
          p_id: string
          p_project_id: string
          p_task_id: string
        }
        Returns: boolean
      }
      can_raise_decision: {
        Args: { p_brand_id: string; p_owner_id: string }
        Returns: boolean
      }
      can_react_to: { Args: { p_message_id: string }; Returns: boolean }
      can_read_audit_content: { Args: { p_audit_id: number }; Returns: boolean }
      can_read_chat_file: { Args: { p_name: string }; Returns: boolean }
      can_read_thread_file: { Args: { p_name: string }; Returns: boolean }
      can_record_client_answer: {
        Args: { p_studio_item_id: string }
        Returns: boolean
      }
      can_record_content_answer: { Args: { p_id: string }; Returns: boolean }
      can_review: {
        Args: { p_record_id: string; p_record_type: string }
        Returns: boolean
      }
      can_see_ad_account: {
        Args: { p_ad_account_id: string }
        Returns: boolean
      }
      can_see_alert_for: {
        Args: { p_owner_id: string; p_rule_code: string }
        Returns: boolean
      }
      can_see_alert_reached: {
        Args: {
          p_department_id: string
          p_level: number
          p_owner_id: string
          p_rule_code: string
        }
        Returns: boolean
      }
      can_see_audit_row: { Args: { p_table_name: string }; Returns: boolean }
      can_see_blocker_for: {
        Args: {
          p_brand_id: string
          p_owner_id: string
          p_project_id: string
          p_raised_by: string
          p_task_id: string
        }
        Returns: boolean
      }
      can_see_brand: { Args: { p_brand_id: string }; Returns: boolean }
      can_see_brand_contacts: { Args: { p_brand_id: string }; Returns: boolean }
      can_see_brand_fees: { Args: { p_brand_id: string }; Returns: boolean }
      can_see_brand_row: {
        Args: { p_account_manager_id: string; p_brand_id: string }
        Returns: boolean
      }
      can_see_brand_work: {
        Args: { p_brand_id: string; p_department_code: string }
        Returns: boolean
      }
      can_see_candidate: { Args: { p_candidate_id: string }; Returns: boolean }
      can_see_candidate_contacts: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      can_see_candidates_of: {
        Args: { p_requisition_id: string }
        Returns: boolean
      }
      can_see_chat: { Args: { p_chat_id: string }; Returns: boolean }
      can_see_chat_attachment: { Args: { p_chat_id: string; p_path: string }; Returns: boolean }
      can_see_competitor: {
        Args: { p_competitor_id: string }
        Returns: boolean
      }
      can_see_content_item_row: {
        Args: {
          p_brand_id: string
          p_designer_id: string
          p_owner_id: string
          p_studio_item_id: string
        }
        Returns: boolean
      }
      can_see_contract_services: {
        Args: { p_contract_id: string }
        Returns: boolean
      }
      can_see_creator: { Args: { p_creator_id: string }; Returns: boolean }
      can_see_creator_contacts: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      can_see_daily_update: {
        Args: { p_daily_update_id: string }
        Returns: boolean
      }
      can_see_decision_row: { Args: { p_owner_id: string }; Returns: boolean }
      can_see_department: {
        Args: { p_department_id: string }
        Returns: boolean
      }
      can_see_department_summary: {
        Args: { p_department_id: string }
        Returns: boolean
      }
      can_see_handoff_for: {
        Args: { p_from: string; p_requested_by: string; p_to: string }
        Returns: boolean
      }
      can_see_influencer_campaign: {
        Args: { p_campaign_id: string }
        Returns: boolean
      }
      can_see_influencer_pool: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      can_see_interview: { Args: { p_interview_id: string }; Returns: boolean }
      can_see_invoice: { Args: { p_invoice_id: string }; Returns: boolean }
      can_see_joiner_setup_row: {
        Args: {
          p_manager_id: string
          p_status: Database["public"]["Enums"]["joiner_setup_status"]
        }
        Returns: boolean
      }
      can_see_kpi: {
        Args: { p_kpi_code: string; p_scope_id: string; p_scope_type: string }
        Returns: boolean
      }
      can_see_kpi_scope: {
        Args: { p_scope_id: string; p_scope_type: string }
        Returns: boolean
      }
      can_see_meeting: { Args: { p_meeting_id: string }; Returns: boolean }
      can_see_meeting_guests: {
        Args: { p_meeting_id: string }
        Returns: boolean
      }
      can_see_meeting_row: {
        Args: {
          p_id: string
          p_kind: Database["public"]["Enums"]["meeting_kind"]
          p_organizer_id: string
        }
        Returns: boolean
      }
      can_see_message: { Args: { p_message_id: string }; Returns: boolean }
      can_see_onboarding_item: {
        Args: { p_category: string; p_owner_id: string; p_person_id: string }
        Returns: boolean
      }
      can_see_opportunity: {
        Args: { p_opportunity_id: string }
        Returns: boolean
      }
      can_see_opportunity_contacts: {
        Args: { p_opportunity_id: string }
        Returns: boolean
      }
      can_see_opportunity_fees: {
        Args: { p_opportunity_id: string }
        Returns: boolean
      }
      can_see_opportunity_row: {
        Args: { p_account_manager_id: string; p_owner_id: string }
        Returns: boolean
      }
      can_see_page: { Args: { p_page_key: string }; Returns: boolean }
      can_see_performance_review_row: {
        Args: {
          p_person_id: string
          p_reviewer_id: string
          p_status: Database["public"]["Enums"]["perf_review_status"]
        }
        Returns: boolean
      }
      can_see_person: { Args: { p_person_id: string }; Returns: boolean }
      can_see_person_work: { Args: { p_person_id: string }; Returns: boolean }
      can_see_project: { Args: { p_project_id: string }; Returns: boolean }
      can_see_project_row: {
        Args: {
          p_brand_id: string
          p_department_id: string
          p_id: string
          p_owner_id: string
          p_unit_id: string
        }
        Returns: boolean
      }
      can_see_proposal: { Args: { p_proposal_id: string }; Returns: boolean }
      can_see_record: {
        Args: { p_record_id: string; p_record_type: string }
        Returns: boolean
      }
      can_see_requisition: {
        Args: { p_department_id: string }
        Returns: boolean
      }
      can_see_saved_view: {
        Args: { p_person_id: string; p_shared: boolean }
        Returns: boolean
      }
      can_see_seo_site: { Args: { p_site_id: string }; Returns: boolean }
      can_see_setup_request_row: {
        Args: { p_approver_id: string; p_person_id: string }
        Returns: boolean
      }
      can_see_social_account: {
        Args: { p_social_account_id: string }
        Returns: boolean
      }
      can_see_sow: { Args: { p_sow_id: string }; Returns: boolean }
      can_see_sow_row: {
        Args: { p_brand_id: string; p_opportunity_id: string; p_sow_id: string }
        Returns: boolean
      }
      can_see_studio_item: {
        Args: { p_studio_item_id: string }
        Returns: boolean
      }
      can_see_studio_item_row: {
        Args: { p_brand_id: string; p_owner_id: string }
        Returns: boolean
      }
      can_see_task: { Args: { p_task_id: string }; Returns: boolean }
      can_see_task_row: {
        Args: {
          p_assigned_by: string
          p_assignee_id: string
          p_brand_id: string
          p_department_id: string
          p_project_id: string
          p_reviewer_id: string
        }
        Returns: boolean
      }
      can_see_thread: { Args: { p_thread_id: string }; Returns: boolean }
      can_see_thread_audit_row: {
        Args: {
          p_after: Json
          p_before: Json
          p_record_id: string
          p_table_name: string
        }
        Returns: boolean
      }
      can_see_thread_record: {
        Args: { p_page_key: string; p_record_id: string; p_record_type: string }
        Returns: boolean
      }
      can_see_work_sheet: {
        Args: { p_work_sheet_id: string }
        Returns: boolean
      }
      can_send_client_report: { Args: { p_brand_id: string }; Returns: boolean }
      can_set_ad_limits: { Args: { p_brand_id: string }; Returns: boolean }
      can_start_performance_reviews: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      can_start_remark: {
        Args: { p_type: Database["public"]["Enums"]["thread_type"] }
        Returns: boolean
      }
      can_upload_chat_file: { Args: { p_name: string }; Returns: boolean }
      can_upload_thread_file: { Args: { p_name: string }; Returns: boolean }
      can_use_realtime_topic: { Args: { p_topic: string }; Returns: boolean }
      can_work_on_project: { Args: { p_project_id: string }; Returns: boolean }
      can_write_chat: { Args: { p_chat_id: string }; Returns: boolean }
      can_write_client_report: {
        Args: { p_brand_id: string }
        Returns: boolean
      }
      can_write_handoff: {
        Args: {
          p_accepted_at: string
          p_accepted_by: string
          p_brand_id: string
          p_from: string
          p_id: string
          p_requested_by: string
          p_status: Database["public"]["Enums"]["handoff_status"]
          p_task_id: string
          p_to: string
        }
        Returns: boolean
      }
      can_write_performance_review: {
        Args: {
          p_id: string
          p_person_id: string
          p_reviewer_id: string
          p_status: Database["public"]["Enums"]["perf_review_status"]
        }
        Returns: boolean
      }
      can_write_project: {
        Args: {
          p_brand_id: string
          p_department_id: string
          p_id: string
          p_unit_id: string
        }
        Returns: boolean
      }
      can_write_task: {
        Args: {
          p_approved_at: string
          p_assignee_id: string
          p_brand_id: string
          p_department_id: string
          p_first_pass: boolean
          p_id: string
          p_milestone_id: string
          p_project_id: string
          p_reviewer_id: string
          p_status: Database["public"]["Enums"]["task_status"]
          p_unit_id: string
        }
        Returns: boolean
      }
      can_write_task_columns: {
        Args: {
          p_assigned_by: string
          p_assignee_id: string
          p_due_at: string
          p_id: string
        }
        Returns: boolean
      }
      cancel_interview: {
        Args: { p_interview_id: string; p_version: string }
        Returns: undefined
      }
      candidate_history: {
        Args: { p_candidate_id: string }
        Returns: {
          from_stage: Database["public"]["Enums"]["candidate_stage"]
          moved_at: string
          moved_by_name: string
          note: string
          to_stage: Database["public"]["Enums"]["candidate_stage"]
        }[]
      }
      candidate_moves: {
        Args: { p_id: string }
        Returns: Database["public"]["Enums"]["candidate_stage"][]
      }
      capacity_gaps: {
        Args: Record<PropertyKey, never>
        Returns: {
          department_id: string
          department_name: string
          detail: string
          people: number
          role_title: string
          since: string
          waiting: number
        }[]
      }
      change_person_place: {
        Args: {
          p_department_id: string
          p_manager_id: string
          p_person_id: string
          p_role: Database["public"]["Enums"]["app_role"]
          p_unit_id: string
          p_was: Json
        }
        Returns: Json
      }
      chat_people: {
        Args: { p_chat_id: string }
        Returns: {
          avatar_url: string
          department: string
          here: boolean
          is_owner: boolean
          name: string
          person_id: string
          role: Database["public"]["Enums"]["app_role"]
        }[]
      }
      client_issue_owners: {
        Args: { p_brand_id: string }
        Returns: {
          has_login: boolean
          person_id: string
          person_name: string
        }[]
      }
      client_report_claim: {
        Args: { p_channels: string[]; p_email_daily?: number; p_limit?: number }
        Returns: {
          address: string
          attempt: number
          channel: string
          contact_name: string
          data: Json
          delivery_id: string
          kind: string
          revision: number
          summary: string
        }[]
      }
      client_report_recipients: {
        Args: {
          p_brand_id: string
          p_kind: Database["public"]["Enums"]["report_kind"]
        }
        Returns: {
          channel: string
          contact_id: string
          name: string
        }[]
      }
      client_report_result: { Args: { p_results: Json }; Returns: number }
      close_meta_leads: {
        Args: { p_count: number; p_newest: string }
        Returns: undefined
      }
      config_changes: {
        Args: { p_table: string }
        Returns: {
          after: Json
          at: string
          before: Json
          changed_by: string
          id: number
          key: string
        }[]
      }
      content_item_reviewers: {
        Args: { p_id: string }
        Returns: {
          id: string
          name: string
        }[]
      }
      contract_history: {
        Args: { p_brand_id: string }
        Returns: {
          at: string
          contract_id: string
          day: string
          reason: string
          what: string
          who: string
        }[]
      }
      correct_deliverable: {
        Args: {
          p_correction_note: string
          p_correction_qty: number
          p_id: string
          p_note: string
          p_seen: Json
        }
        Returns: {
          correction_note: string
          correction_qty: number
          id: string
          note: string
        }[]
      }
      correct_performance_review: {
        Args: { p_id: string; p_reason: string }
        Returns: string
      }
      create_joiner: {
        Args: { p_private?: Json; p_seen: string; p_setup_id: string }
        Returns: string
      }
      create_project: {
        Args: { p_project: Json; p_steps?: Json }
        Returns: string
      }
      current_person_id: { Args: Record<PropertyKey, never>; Returns: string }
      daily_update_board: {
        Args: { p_department_id?: string; p_from: string; p_to: string }
        Returns: {
          day: string
          department_id: string
          department_name: string
          is_late: boolean
          note: string
          person_id: string
          person_name: string
          status: string
          submitted_at: string
          update_id: string
        }[]
      }
      decide_access_request: {
        Args: {
          p_approve: boolean
          p_note?: string
          p_request_id: string
          p_until?: string
        }
        Returns: {
          created_at: string
          created_by: string | null
          decided_at: string | null
          decider_id: string | null
          decision_note: string | null
          grant_until: string | null
          id: string
          person_id: string
          reason: string
          scope_id: string
          scope_type: Database["public"]["Enums"]["scope_type"]
          status: Database["public"]["Enums"]["access_status"] | null
          updated_at: string
          updated_by: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "access_requests"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      decide_joiner_setup: {
        Args: {
          p_approve: boolean
          p_note?: string
          p_seen: string
          p_setup_id: string
        }
        Returns: string
      }
      decide_project_proposal: {
        Args: {
          p_approve: boolean
          p_note?: string
          p_project_id: string
          p_seen?: Json
        }
        Returns: undefined
      }
      decide_requisition: {
        Args: {
          p_approve: boolean
          p_id: string
          p_note?: string
          p_seen: string
        }
        Returns: undefined
      }
      decide_setup_request: {
        Args: { p_approve: boolean; p_note?: string; p_request_id: string }
        Returns: string
      }
      defect_fix_hours: {
        Args: Record<PropertyKey, never>
        Returns: {
          hours: number
          severity: Database["public"]["Enums"]["severity"]
        }[]
      }
      delegated_to_me: {
        Args: { p_person_id: string; p_what?: string }
        Returns: boolean
      }
      department_deliverables: {
        Args: { p_department: string; p_month?: string }
        Returns: {
          behind: boolean
          brand_id: string
          brand_name: string
          brand_slug: string
          correction_qty: number
          deliverable: string
          delivered_qty: number
          expected_qty: number
          id: string
          in_force: boolean
          planned_qty: number
          replaced: boolean
          service: string
          service_code: string
          total_qty: number
          unit: string
        }[]
      }
      department_team: {
        Args: { p_department_id: string }
        Returns: {
          blocked: number
          brands: number
          designation: string
          is_lead: boolean
          last_update: string
          name: string
          open: number
          overdue: number
          person_id: string
          reads_work: boolean
          role: Database["public"]["Enums"]["app_role"]
          update_state: string
        }[]
      }
      departments_overview: {
        Args: Record<PropertyKey, never>
        Returns: {
          blocked: number
          code: string
          health: string
          id: string
          last_update: string
          lead_id: string
          lead_name: string
          name: string
          open: number
          overdue: number
          people: number
          unit_code: string
          unit_name: string
          update_state: string
        }[]
      }
      digest_claim: {
        Args: {
          p_email_daily?: number
          p_email_live?: boolean
          p_limit?: number
        }
        Returns: {
          attempt: number
          digest_date: string
          display_name: string
          email: string
          notification_id: string
          recipient_id: string
          sections: Json
          title: string
        }[]
      }
      dispatch_claim: {
        Args: { p_channels: string[]; p_email_daily?: number; p_limit?: number }
        Returns: {
          attempt: number
          channel: string
          display_name: string
          email: string
          kind: string
          link: string
          notification_id: string
          phone: string
          priority: Database["public"]["Enums"]["notif_priority"]
          recipient_id: string
          subscriptions: Json
          title: string
        }[]
      }
      dispatch_report: {
        Args: { p_job?: string; p_results: Json }
        Returns: number
      }
      draft_sow_line: {
        Args: { p_line: Json; p_line_id: string; p_version: string }
        Returns: string
      }
      drop_interview_request: {
        Args: { p_interview_id: string }
        Returns: undefined
      }
      edit_top_person: {
        Args: { p_fields: Json; p_person_id: string }
        Returns: undefined
      }
      email_not_delivered: { Args: { p_updates: Json }; Returns: number }
      end_ad_request: {
        Args: { p_handoff_id: string; p_reason: string }
        Returns: undefined
      }
      end_delegation: { Args: { p_delegation_id: string }; Returns: undefined }
      end_loaded_sow: {
        Args: {
          p_id: string
          p_last_day: string
          p_move: string
          p_seen: string
        }
        Returns: string
      }
      founder_can_answer: { Args: Record<PropertyKey, never>; Returns: boolean }
      give_request_to_hr: {
        Args: { p_id: string; p_seen: string }
        Returns: undefined
      }
      grant_remit: {
        Args: {
          p_person_id: string
          p_reason: string
          p_scope_id: string
          p_scope_type: Database["public"]["Enums"]["scope_type"]
        }
        Returns: string
      }
      hand_over: {
        Args: {
          p_before?: Json
          p_check: boolean
          p_moves: Json
          p_person_id: string
        }
        Returns: Json
      }
      hand_over_chat: { Args: { p_chat_id: string; p_person_id: string }; Returns: undefined }
      handoff_side: {
        Args: { p_from: string; p_requested_by: string; p_to: string }
        Returns: string
      }
      handoffs_to_move: { Args: { p_ids: string[] }; Returns: string[] }
      handover_items: {
        Args: { p_person_id: string }
        Returns: {
          kind: string
          label: string
          link_path: string
          record_id: string
        }[]
      }
      handover_people: {
        Args: Record<PropertyKey, never>
        Returns: {
          cannot_sign_in: boolean
          department: string
          last_day: string
          name: string
          open_items: number
          person_id: string
          role: Database["public"]["Enums"]["app_role"]
        }[]
      }
      handover_records: {
        Args: { p_person_id: string }
        Returns: {
          detail: string
          kind: string
          label: string
          link_path: string
          record_id: string
        }[]
      }
      handover_sections: {
        Args: { p_person_id: string }
        Returns: {
          how: string
          kind: string
          many: string
          one: string
          roles: Database["public"]["Enums"]["app_role"][]
          total: number
          who: string
        }[]
      }
      hiring_interviewers: {
        Args: { p_candidate_id: string }
        Returns: {
          id: string
          name: string
          role: Database["public"]["Enums"]["app_role"]
        }[]
      }
      hiring_interviews: {
        Args: { p_candidate_id?: string }
        Returns: {
          asked_at: string
          can_open: boolean
          candidate_id: string
          candidate_name: string
          ends_at: string
          interview_id: string
          location: string
          meeting_id: string
          organizer_id: string
          organizer_name: string
          panel: Json
          requisition_id: string
          role_title: string
          starts_at: string
          status: string
          version: string
          wanted_by: string
        }[]
      }
      home_alerts: { Args: { p_rows?: number }; Returns: Json }
      home_brands_cards: {
        Args: { p_brand_ids?: string[]; p_rows?: number }
        Returns: Json
      }
      home_cross_sell: { Args: { p_rows?: number }; Returns: Json }
      home_decisions: { Args: { p_rows?: number }; Returns: Json }
      home_fee_months: {
        Args: { p_months?: number }
        Returns: {
          amount: number
          as_of: string
          before_panel: boolean
          fees: number
          known: boolean
          missing: number
          month: string
          unit_code: string
          unit_name: string
        }[]
      }
      home_kpis: {
        Args: { p_wanted: Json }
        Returns: {
          code: string
          kpi: Json
          name: string
          scope: string
          scope_code: string
          scope_id: string
        }[]
      }
      home_meetings: { Args: { p_rows?: number }; Returns: Json }
      home_records: {
        Args: {
          p_from?: number
          p_key?: string
          p_limit?: number
          p_tile: string
        }
        Returns: Json
      }
      home_section: {
        Args: {
          p_key?: string
          p_list?: string
          p_rows?: number
          p_tiles: string[]
        }
        Returns: Json
      }
      home_work: { Args: { p_rows?: number }; Returns: Json }
      hr_role_request: { Args: { p_person_id: string }; Returns: Json }
      import_rows: {
        Args: {
          p_apply?: boolean
          p_headers: string[]
          p_import_id: string
          p_rows: Json
        }
        Returns: Json
      }
      import_sheets: { Args: Record<PropertyKey, never>; Returns: string[] }
      import_start: {
        Args: { p_file_name: string; p_sheet: string }
        Returns: Json
      }
      in_line_of: { Args: { p_person_id: string }; Returns: boolean }
      integration_health: {
        Args: Record<PropertyKey, never>
        Returns: {
          all_read: boolean
          connection_id: string
          last_run_failed: boolean
          stale_since: string
          token_stored: boolean
        }[]
      }
      invoices_to_send: {
        Args: { p_month?: string }
        Returns: {
          brand_id: string
          contract_id: string
          due_by: string
          invoice_id: string
          month: string
        }[]
      }
      is_my_upload: { Args: { p_owner_id: string }; Returns: boolean }
      is_setup_approver: {
        Args: {
          p_approver: string
          p_kind: Database["public"]["Enums"]["setup_request_kind"]
          p_person: string
          p_scope: string
        }
        Returns: boolean
      }
      is_top: { Args: Record<PropertyKey, never>; Returns: boolean }
      joiner_email_check: {
        Args: { p_email: string; p_setup_id?: string }
        Returns: Json
      }
      joiner_private_status: { Args: { p_setup_id: string }; Returns: Json }
      joiner_scope_options: {
        Args: Record<PropertyKey, never>
        Returns: {
          holder_id: string
          holder_name: string
          id: string
          kind: string
          name: string
        }[]
      }
      joiner_setup_checks: { Args: { p_setup_id: string }; Returns: Json }
      joiner_sheet_review: { Args: { p_setup_id: string }; Returns: Json }
      kpi_changes: {
        Args: { p_kpi_code: string; p_scope_id: string; p_scope_type: string }
        Returns: {
          at: string
          baseline: number
          became: number
          target_scope: string
          valid_from: string
          was: number
          what: string
          who: string
        }[]
      }
      kpi_measurement_record_page: {
        Args: { p_from?: number; p_limit?: number; p_measurement_id: string }
        Returns: Json
      }
      kpi_measurement_records: {
        Args: { p_measurement_id: string }
        Returns: {
          record_id: string
          record_type: string
        }[]
      }
      kpi_scorecard: {
        Args: {
          p_code?: string
          p_finished?: boolean
          p_scope_id: string
          p_scope_type: string
        }
        Returns: {
          active: boolean
          actual: number
          baseline: number
          breakdown: Json
          cadence: Database["public"]["Enums"]["period_type"]
          cadence_text: string
          code: string
          computed_at: string
          counted: string
          data_complete: boolean
          denominator: number
          department_code: string
          direction: string
          evidence: string
          formula: string
          hidden: boolean
          measurement_id: string
          name: string
          numerator: number
          past: Json
          period_end: string
          period_start: string
          role: Database["public"]["Enums"]["app_role"]
          role_target: number
          running: boolean
          sort: number
          source: string
          target: number
          target_from: string
          target_scope: string
          unit: Database["public"]["Enums"]["kpi_unit"]
          weight: number
        }[]
      }
      kpi_scorecards: {
        Args: Record<PropertyKey, never>
        Returns: {
          can_set: boolean
          detail: string
          name: string
          scope_id: string
          scope_type: string
        }[]
      }
      latest_changes: {
        Args: { p_limit?: number }
        Returns: {
          actor: string
          at: string
          how: string
          id: number
          label: string
          now_is: string
          path: string
          place: string
          records: number
          what: string
        }[]
      }
      lead_choices: {
        Args: { p_id: string; p_scope: string }
        Returns: {
          hint: string
          leaves_on: string
          name: string
          person_id: string
          role: Database["public"]["Enums"]["app_role"]
        }[]
      }
      lead_duplicates: {
        Args: { p_ids: string[] }
        Returns: {
          capped: boolean
          deals: Json
          hidden: boolean
          lead_id: string
          visible: number
        }[]
      }
      lead_intake_facts: {
        Args: { p_ids: string[] }
        Returns: {
          assign_due_at: string
          assign_minutes_left: number
          contact_due_at: string
          contact_minutes_left: number
          enquiry: string
          lead_id: string
        }[]
      }
      lead_posts: {
        Args: Record<PropertyKey, never>
        Returns: {
          changed_at: string
          changed_by: string
          hint: string
          id: string
          leaves_on: string
          name: string
          people: number
          person_id: string
          person_name: string
          person_role: Database["public"]["Enums"]["app_role"]
          problem: string
          scope: string
          unit_name: string
        }[]
      }
      leave_chat: { Args: { p_chat_id: string }; Returns: undefined }
      leave_facts: {
        Args: { p_ids: string[] }
        Returns: {
          can_decide: boolean
          decides: string
          id: string
          working_days: number
        }[]
      }
      link_deal_brand: {
        Args: { p_brand_id: string; p_opportunity_id: string; p_seen: string }
        Returns: undefined
      }
      manages_brand: { Args: { p_brand_id: string }; Returns: boolean }
      mark_chat_unread: { Args: { p_chat_id: string }; Returns: boolean }
      mark_chats_read: { Args: { p_chat_ids?: string[]; p_upto?: string }; Returns: number }
      mark_threads_read: { Args: { p_thread_ids: string[] }; Returns: number }
      me: { Args: Record<PropertyKey, never>; Returns: Json }
      meeting_conflicts: {
        Args: {
          p_ends_at: string
          p_meeting_id?: string
          p_person_ids: string[]
          p_starts_at: string
        }
        Returns: {
          busy_from: string
          busy_to: string
          meeting_id: string
          person_id: string
          title: string
        }[]
      }
      meeting_respond: {
        Args: {
          p_meeting_id: string
          p_response: Database["public"]["Enums"]["rsvp"]
        }
        Returns: undefined
      }
      meetings_busy: {
        Args: { p_asks: Json }
        Returns: {
          busy_from: string
          busy_to: string
          meeting_id: string
          person_id: string
          title: string
        }[]
      }
      menu_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          open_count: number
          place: string
        }[]
      }
      meta_leads_to_fetch: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      meta_leads_waiting: {
        Args: Record<PropertyKey, never>
        Returns: {
          lost: number
          newest_at: string
          waiting: number
        }[]
      }
      move_candidate: {
        Args: {
          p_id: string
          p_note?: string
          p_on?: string
          p_seen: Database["public"]["Enums"]["candidate_stage"]
          p_to: Database["public"]["Enums"]["candidate_stage"]
        }
        Returns: undefined
      }
      move_contract: {
        Args: {
          p_day: string
          p_id: string
          p_move: string
          p_reason: string
          p_seen: string
        }
        Returns: string
      }
      move_opportunity: {
        Args: {
          p_lost_reason?: string
          p_note?: string
          p_nurture_until?: string
          p_opportunity_id: string
          p_seen_stage?: Database["public"]["Enums"]["opp_stage"]
          p_stage: Database["public"]["Enums"]["opp_stage"]
        }
        Returns: undefined
      }
      move_requisition: {
        Args: {
          p_id: string
          p_note?: string
          p_seen: Database["public"]["Enums"]["requisition_status"]
          p_to: Database["public"]["Enums"]["requisition_status"]
        }
        Returns: undefined
      }
      my_alerts: {
        Args: Record<PropertyKey, never>
        Returns: {
          detail: string
          first_seen_at: string
          id: string
          owner_id: string
          owner_name: string
          severity: Database["public"]["Enums"]["severity"]
          snoozed_until: string
          state: Database["public"]["Enums"]["alert_state"]
          title: string
          why: string
        }[]
      }
      my_chats: {
        Args: { p_chat_id?: string; p_limit?: number }
        Returns: {
          called: boolean
          id: string
          is_owner: boolean
          kind: Database["public"]["Enums"]["chat_kind"]
          last_at: string
          last_author: string
          last_author_id: string
          last_body: string
          last_read_at: string
          last_removed: boolean
          member_count: number
          muted: boolean
          name: string
          person_avatar: string
          person_department: string
          person_here: boolean
          person_id: string
          person_role: Database["public"]["Enums"]["app_role"]
          unread: number
        }[]
      }
      my_daily_update: { Args: { p_day: string }; Returns: Json }
      my_department_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      my_role: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["app_role"]
      }
      my_unit_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      new_project_brands: {
        Args: Record<PropertyKey, never>
        Returns: {
          brand_id: string
          brand_name: string
        }[]
      }
      new_project_departments: {
        Args: Record<PropertyKey, never>
        Returns: {
          department_code: string
          department_id: string
          department_name: string
          is_tech: boolean
          needs_brand: boolean
        }[]
      }
      onboarding_checklist: {
        Args: { p_opportunity_id: string }
        Returns: {
          by_panel: boolean
          done_at: string
          done_by: string
          due_on: string
          id: string
          item_code: string
          label: string
          na_reason: string
          name: string
          note: string
          owner_id: string
          status: Database["public"]["Enums"]["checklist_status"]
          updated_at: string
          waiting_for: string
        }[]
      }
      onboarding_progress: {
        Args: { p_opportunity_ids: string[] }
        Returns: {
          done: number
          opportunity_id: string
          total: number
        }[]
      }
      opportunity_stage_checks: {
        Args: { p_opportunity_id: string }
        Returns: {
          blocked_reason: string
          stage: Database["public"]["Enums"]["opp_stage"]
        }[]
      }
      performance_people: {
        Args: Record<PropertyKey, never>
        Returns: {
          closure_den: number
          closure_num: number
          department: string
          department_id: string
          from_day: string
          manager: string
          name: string
          on_time_num: number
          open_now: number
          overdue_now: number
          owes_updates: boolean
          person_id: string
          quality_den: number
          quality_num: number
          review_due_on: string
          review_id: string
          review_is_mine: boolean
          review_state: Database["public"]["Enums"]["perf_review_status"]
          role: Database["public"]["Enums"]["app_role"]
          tasks_due: number
          to_day: string
          unknown: number
          update_today: string
          updates_den: number
          updates_num: number
        }[]
      }
      performance_review_facts: {
        Args: { p_ids: string[] }
        Returns: {
          can_acknowledge: boolean
          can_cancel: boolean
          can_correct: boolean
          can_edit: boolean
          can_manage: boolean
          can_share: boolean
          id: string
          person_left: boolean
          reviewer_ok: boolean
          text_version: string
        }[]
      }
      performance_review_kpis: { Args: { p_id: string }; Returns: Json }
      performance_reviewers: {
        Args: { p_person_id: string }
        Returns: {
          id: string
          name: string
        }[]
      }
      performance_scores: { Args: Record<PropertyKey, never>; Returns: Json }
      person_changes: {
        Args: { p_person_id: string }
        Returns: {
          by_name: string
          changed_at: string
          field: string
          from_text: string
          to_text: string
        }[]
      }
      person_private: {
        Args: { p_person_id: string }
        Returns: {
          date_of_birth: string
          documents_complete: boolean
          documents_due_on: string
          emergency_contact: string
          personal_email: string
          personal_phone: string
          version: string
        }[]
      }
      person_scorecard: {
        Args: { p_person_id: string }
        Returns: {
          kpi_code: string
          name: string
          source: string
        }[]
      }
      promote_thread: {
        Args: {
          p_assignee_id?: string
          p_decider_id?: string
          p_department_id?: string
          p_due_at?: string
          p_kind: string
          p_message_id: string
          p_priority?: Database["public"]["Enums"]["priority"]
          p_required_by?: string
          p_title?: string
        }
        Returns: {
          created: boolean
          record_id: string
          record_key: string
          record_type: string
        }[]
      }
      receive_meta_leads: { Args: { p_leads: Json }; Returns: string }
      receive_website_lead: {
        Args: { p_body_hash: string; p_delivery_id: string; p_lead: Json }
        Returns: string
      }
      recurring_people: {
        Args: Record<PropertyKey, never>
        Returns: {
          brands: number
          checker: string
          person: string
          person_id: string
          template_id: string
        }[]
      }
      recurring_stops: {
        Args: Record<PropertyKey, never>
        Returns: {
          last_day: string
          reason: string
          template_id: string
        }[]
      }
      refresh_client_report: {
        Args: { p_report_id: string }
        Returns: undefined
      }
      remove_from_chat: { Args: { p_chat_id: string; p_person_id: string }; Returns: undefined }
      remove_holiday: {
        Args: { p_id: string; p_seen: string }
        Returns: undefined
      }
      rename_chat: { Args: { p_chat_id: string; p_name: string; p_seen: string }; Returns: undefined }
      reopen_client_report: {
        Args: { p_report_id: string }
        Returns: undefined
      }
      request_access: {
        Args: {
          p_reason: string
          p_scope_id: string
          p_scope_type: Database["public"]["Enums"]["scope_type"]
        }
        Returns: string
      }
      request_access_to: {
        Args: {
          p_reason: string
          p_ref: string
          p_scope_type: Database["public"]["Enums"]["scope_type"]
        }
        Returns: undefined
      }
      review_brand_health: {
        Args: {
          p_brand_id: string
          p_health: Database["public"]["Enums"]["health"]
          p_reason: string
          p_seen: string
        }
        Returns: string
      }
      revoke_access_grant: {
        Args: { p_grant_id: string; p_note?: string }
        Returns: undefined
      }
      revoke_exited_sessions: {
        Args: Record<PropertyKey, never>
        Returns: {
          person_id: string
          sessions_ended: number
        }[]
      }
      sales_call_form: {
        Args: { p_kind: Database["public"]["Enums"]["call_kind"] }
        Returns: {
          key: string
          label: string
          place: number
        }[]
      }
      sales_funnel: {
        Args: { p_from?: string }
        Returns: {
          deals: number
          left_out: number
          lost_here: number
          lost_pct: number
          open_here: number
          optional: boolean
          parked_here: number
          reached: number
          stage: Database["public"]["Enums"]["opp_stage"]
          step: number
        }[]
      }
      save_call: {
        Args: {
          p_call: Json
          p_call_id: string
          p_conflict_reason?: string
          p_seen?: Json
          p_version?: string
        }
        Returns: Json
      }
      save_candidate: {
        Args: { p_id: string; p_new: Json; p_was: Json }
        Returns: undefined
      }
      save_client_report_summary: {
        Args: { p_report_id: string; p_summary: string; p_was: string }
        Returns: Json
      }
      save_competitor_snapshot: {
        Args: {
          p_active_ads_google: number
          p_active_ads_meta: number
          p_channels: string[]
          p_competitor_id: string
          p_differentiators: string
          p_main_formats: string[]
          p_posts_per_week: number
          p_seen: string
          p_week: string
        }
        Returns: string
      }
      save_daily_update: {
        Args: {
          p_content: Json
          p_day: string
          p_lines: Json
          p_seen?: string
          p_submit: boolean
        }
        Returns: Json
      }
      save_joiner_private: {
        Args: { p_private: Json; p_setup_id: string }
        Returns: string
      }
      save_meeting: {
        Args: {
          p_conflict_reason?: string
          p_details: Json
          p_guests?: string[]
          p_meeting_id: string
          p_people?: Json
          p_seen?: Json
        }
        Returns: Json
      }
      save_performance_review: {
        Args: {
          p_goals: Json
          p_id: string
          p_improvements: string
          p_reason: string
          p_score: number
          p_seen: string
          p_strengths: string
        }
        Returns: string
      }
      save_person_private: {
        Args: {
          p_details: Json
          p_documents_complete: boolean
          p_person_id: string
          p_version: string
        }
        Returns: string
      }
      save_role_profile: {
        Args: {
          p_new: Json
          p_role: Database["public"]["Enums"]["app_role"]
          p_seen: Json
        }
        Returns: Json
      }
      search_records: {
        Args: { p_limit?: number; p_query: string }
        Returns: {
          detail: string
          id: string
          kind: string
          label: string
          ref: string
          status: string
        }[]
      }
      send_client_report: { Args: { p_report_id: string }; Returns: number }
      send_interview_feedback: {
        Args: {
          p_interview_id: string
          p_notes: string
          p_recommendation: string
        }
        Returns: undefined
      }
      seo_overview: {
        Args: { p_brand_id?: string; p_site_id?: string }
        Returns: {
          avg_position: number
          avg_position_before: number
          clicks: number
          clicks_before: number
          conversions: number
          conversions_before: number
          impressions: number
          impressions_before: number
          issues_open: number
          issues_overdue: number
          keywords: number
          keywords_at_target: number
          keywords_unknown: number
          search_days: number
          search_to: string
          sessions: number
          sessions_before: number
          site_id: string
          visits_days: number
          visits_to: string
        }[]
      }
      seo_sync_done: {
        Args: {
          p_domain: string
          p_error?: string
          p_property: string
          p_provider: string
          p_read_to: string
          p_site_id: string
        }
        Returns: undefined
      }
      seo_sync_targets: {
        Args: { p_provider: string }
        Returns: {
          awaited: boolean
          domain: string
          is_new: boolean
          keywords: string[]
          property: string
          site_id: string
        }[]
      }
      seo_sync_write: {
        Args: {
          p_domain: string
          p_property: string
          p_provider: string
          p_rows: Json
          p_site_id: string
        }
        Returns: number
      }
      set_ad_account_archived: {
        Args: { p_ad_account_id: string; p_archived: boolean }
        Returns: undefined
      }
      set_brand_contact_archived: {
        Args: {
          p_archived: boolean
          p_contact_id: string
          p_leave_none?: boolean
          p_next_primary_id?: string
        }
        Returns: undefined
      }
      set_brand_health: {
        Args: {
          p_brand_id: string
          p_health: Database["public"]["Enums"]["health"]
          p_reason?: string
        }
        Returns: undefined
      }
      set_brand_link_archived: {
        Args: { p_archived: boolean; p_link_id: string }
        Returns: undefined
      }
      set_competitor_archived: {
        Args: { p_archived: boolean; p_competitor_id: string }
        Returns: undefined
      }
      set_kpi_target: {
        Args: {
          p_baseline: number
          p_from: string
          p_kpi_code: string
          p_scope_id: string
          p_scope_type: string
          p_seen: string
          p_target: number
        }
        Returns: string
      }
      set_kpi_weights: {
        Args: {
          p_department_code: string
          p_role: Database["public"]["Enums"]["app_role"]
          p_seen: Json
          p_weights: Json
        }
        Returns: undefined
      }
      set_lead: {
        Args: { p_id: string; p_person: string; p_scope: string; p_was: string }
        Returns: Json
      }
      set_person_exit: {
        Args: {
          p_confirmed: boolean
          p_exit_on: string
          p_left: boolean
          p_person_id: string
          p_was: Json
        }
        Returns: Json
      }
      set_person_role: {
        Args: {
          p_person_id: string
          p_role: Database["public"]["Enums"]["app_role"]
        }
        Returns: undefined
      }
      settings_overview: {
        Args: Record<PropertyKey, never>
        Returns: {
          can_edit: boolean
          changed_at: string
          changed_by: string
          description: string
          in_use: boolean
          key: string
          rule: Json
          value: Json
        }[]
      }
      setup_request_card: { Args: { p_request_id: string }; Returns: Json }
      share_performance_review: {
        Args: { p_id: string; p_seen: string }
        Returns: undefined
      }
      sheet_claim: {
        Args: { p_file?: string; p_limit?: number }
        Returns: Json
      }
      sheet_connect: { Args: { p_link: string }; Returns: string }
      sheet_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          gone: number
          open: number
          tab_id: string
        }[]
      }
      sheet_disconnect: { Args: { p_file: string }; Returns: undefined }
      sheet_file_done: {
        Args: {
          p_changed: boolean
          p_error: string
          p_file: string
          p_run?: string
        }
        Returns: boolean
      }
      sheet_hold: { Args: { p_run: string }; Returns: boolean }
      sheet_is_copy: {
        Args: { p_ids: string[]; p_tab: string }
        Returns: boolean
      }
      sheet_kinds: {
        Args: Record<PropertyKey, never>
        Returns: {
          apart: string[]
          book: string
          columns: string[]
          extras: string[]
          kind: string
          place: number
          private_to: string[]
          readers: string[]
          shown: string[]
        }[]
      }
      sheet_listed: {
        Args: { p_hash: string; p_tab: string }
        Returns: undefined
      }
      sheet_lists: { Args: { p_tab: string }; Returns: Json }
      sheet_look_now: { Args: { p_file: string }; Returns: undefined }
      sheet_looked: {
        Args: {
          p_file: string
          p_prepared?: boolean
          p_shared: Json
          p_tabs: Json
          p_title: string
        }
        Returns: undefined
      }
      sheet_outbox: {
        Args: {
          p_header: string[]
          p_limit?: number
          p_run?: string
          p_tab: string
        }
        Returns: Json
      }
      sheet_prepare: {
        Args: { p_file: string; p_kinds: string[] }
        Returns: undefined
      }
      sheet_questions: {
        Args: Record<PropertyKey, never>
        Returns: {
          choices: Json
          hidden: number
          id: string
          question: string
          row_no: number
          says: string
          tab_id: string
        }[]
      }
      sheet_row_answer: {
        Args: { p_question: string; p_record?: string; p_row: string }
        Returns: undefined
      }
      sheet_rows_here: {
        Args: {
          p_changed?: Json
          p_header?: string[]
          p_rows: Json
          p_tab: string
        }
        Returns: undefined
      }
      sheet_rows_match: {
        Args: {
          p_header: string[]
          p_present: string[]
          p_rows: Json
          p_tab: string
        }
        Returns: Json
      }
      sheet_rows_take: {
        Args: {
          p_dry?: boolean
          p_header: string[]
          p_rows: Json
          p_run?: string
          p_tab: string
        }
        Returns: Json
      }
      sheet_run_note: {
        Args: { p_counts: Json; p_error: string }
        Returns: undefined
      }
      sheet_tab_begin: {
        Args: { p_header: string[]; p_rows?: number; p_tab: string }
        Returns: Json
      }
      sheet_tab_checked: {
        Args: {
          p_header?: string[]
          p_preview: Json
          p_rows?: Json
          p_tab: string
        }
        Returns: undefined
      }
      sheet_tab_done: {
        Args: { p_hash: string; p_laid_out: boolean; p_tab: string }
        Returns: undefined
      }
      sheet_tab_set: {
        Args: {
          p_department?: string
          p_kind: string
          p_person: string
          p_tab: string
        }
        Returns: undefined
      }
      sheet_tab_start: {
        Args: { p_leaders?: string; p_tab: string }
        Returns: undefined
      }
      sheet_tab_stop: { Args: { p_tab: string }; Returns: undefined }
      sheet_touched: {
        Args: { p_channel: string; p_token: string }
        Returns: boolean
      }
      sheet_watched: {
        Args: { p_channel: string; p_file: string; p_until: string }
        Returns: undefined
      }
      sheet_writing: {
        Args: { p_cells: Json; p_run?: string; p_tab: string }
        Returns: boolean
      }
      sheet_written: {
        Args: { p_keys: string[]; p_tab: string }
        Returns: number
      }
      sheets_address: { Args: Record<PropertyKey, never>; Returns: string }
      sheets_key: { Args: Record<PropertyKey, never>; Returns: string }
      social_sync_done: {
        Args: {
          p_error?: string
          p_note?: string
          p_read_to: string
          p_social_account_id: string
          p_status?: string
        }
        Returns: undefined
      }
      social_sync_targets: {
        Args: { p_provider: string }
        Returns: {
          awaited: boolean
          external_id: string
          handle: string
          is_new: boolean
          platform: string
          social_account_id: string
        }[]
      }
      social_sync_token_refused: {
        Args: { p_error: string; p_provider: string }
        Returns: undefined
      }
      social_sync_write: {
        Args: { p_rows: Json; p_social_account_id: string }
        Returns: number
      }
      sow_approval_values: { Args: { p_sow_id: string }; Returns: Json }
      sow_lines_to_link: {
        Args: { p_brand_id?: string }
        Returns: {
          brand_id: string
          deliverable: string
          id: string
          quantity_per_month: number
          service: string
          sow_version: number
          unit: string
        }[]
      }
      start_direct_chat: { Args: { p_person_id: string }; Returns: string }
      start_group_chat: { Args: { p_name: string; p_people: string[] }; Returns: string }
      start_performance_reviews: {
        Args: { p_cycle: string; p_due_on: string; p_person_id?: string }
        Returns: Json
      }
      start_thread: {
        Args: {
          p_anchor: string
          p_assignee_id?: string
          p_attachments?: Json
          p_body: string
          p_due_at?: string
          p_mentions?: string[]
          p_page_key: string
          p_priority?: Database["public"]["Enums"]["priority"]
          p_record_id: string
          p_record_type: string
          p_type: Database["public"]["Enums"]["thread_type"]
        }
        Returns: string
      }
      store_meta_lead: {
        Args: {
          p_counts: boolean
          p_error: string
          p_lead: Json
          p_lead_id: string
        }
        Returns: undefined
      }
      studio_item_reviewers: {
        Args: { p_studio_item_id: string }
        Returns: {
          id: string
          name: string
        }[]
      }
      sync_connections: {
        Args: { p_provider: string }
        Returns: {
          connection_id: string
          ready: boolean
        }[]
      }
      sync_finish: {
        Args: {
          p_alert_rules?: string[]
          p_complete_at?: string
          p_connection_status?: string
          p_counts: Json
          p_error: string
          p_resume: Json
          p_run_id: string
          p_status: string
          p_token_expires_at?: string
          p_up_to_date?: boolean
        }
        Returns: boolean
      }
      sync_progress: {
        Args: {
          p_counts: Json
          p_lease_seconds?: number
          p_resume: Json
          p_run_id: string
        }
        Returns: boolean
      }
      sync_run_operations: {
        Args: { p_operations: number; p_provider: string }
        Returns: undefined
      }
      sync_secret: { Args: { p_run_id: string }; Returns: string }
      sync_start: {
        Args: {
          p_connection_id: string
          p_job: string
          p_lease_seconds?: number
        }
        Returns: Json
      }
      task_assignee_lacks_client: {
        Args: { p_task_id: string }
        Returns: boolean
      }
      task_edit_rights: { Args: { p_task_id: string }; Returns: string }
      task_move: {
        Args: {
          p_needed_from?: string
          p_note?: string
          p_score?: number
          p_status: Database["public"]["Enums"]["task_status"]
          p_task_id: string
        }
        Returns: {
          id: string
          key: string
          status: Database["public"]["Enums"]["task_status"]
        }[]
      }
      team_away: {
        Args: { p_from: string; p_to: string }
        Returns: {
          from_date: string
          person_id: string
          person_name: string
          to_date: string
        }[]
      }
      tech_latest_evaluations: {
        Args: { p_project_id: string }
        Returns: {
          created_at: string
          created_by: string | null
          id: string
          metric: string
          project_id: string
          release_id: string | null
          run_at: string
          target: number | null
          updated_at: string
          updated_by: string | null
          value: number
        }[]
        SetofOptions: {
          from: "*"
          to: "evaluations"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      tech_project_people: {
        Args: { p_project_id: string }
        Returns: {
          can_approve: boolean
          can_fix: boolean
          person_id: string
          person_name: string
        }[]
      }
      tech_project_rights: {
        Args: { p_project_id: string }
        Returns: {
          can_accept: boolean
          can_decide: boolean
          can_edit: boolean
          can_lead: boolean
          can_work: boolean
        }[]
      }
      tech_projects_rights: {
        Args: { p_project_ids: string[] }
        Returns: {
          can_accept: boolean
          can_decide: boolean
          can_edit: boolean
          can_lead: boolean
          can_work: boolean
          project_id: string
        }[]
      }
      thread_badges_for: {
        Args: { p_keys: Json }
        Returns: {
          anchor: string
          escalation: boolean
          open_count: number
          overdue: boolean
          page_key: string
          record_id: string
          record_type: string
          unread_for_me: number
        }[]
      }
      thread_defaults: {
        Args: {
          p_anchor: string
          p_page_key: string
          p_record_id: string
          p_record_type: string
          p_type: Database["public"]["Enums"]["thread_type"]
        }
        Returns: {
          assignee_id: string
          assignee_name: string
          can_start: boolean
          due_at: string
          priority: Database["public"]["Enums"]["priority"]
        }[]
      }
      thread_mention_check: {
        Args: {
          p_page_key: string
          p_people: string[]
          p_record_id: string
          p_record_type: string
        }
        Returns: {
          can_see: boolean
          display_name: string
          person_id: string
        }[]
      }
      thread_people_check: {
        Args: { p_people: string[]; p_thread_id: string }
        Returns: {
          can_see: boolean
          display_name: string
          person_id: string
        }[]
      }
      thread_rights: {
        Args: { p_thread_id: string }
        Returns: {
          can_cancel: boolean
          can_mark_done: boolean
          can_reassign: boolean
          can_reopen: boolean
          can_reply: boolean
          can_resolve: boolean
          can_watch: boolean
          is_assignee: boolean
          is_participant: boolean
          is_raiser: boolean
        }[]
      }
      use_qc_template: { Args: { p_id: string }; Returns: boolean }
      weekly_summary_board: {
        Args: { p_weeks?: number }
        Returns: {
          can_write: boolean
          department_id: string
          department_name: string
          due_at: string
          is_late: boolean
          lead_id: string
          lead_name: string
          status: string
          submitted_at: string
          summary_id: string
          week_start: string
        }[]
      }
      whatsapp_delivery_updates: { Args: { p_updates: Json }; Returns: number }
      whatsapp_start: { Args: { p_starts: Json }; Returns: number }
      whatsapp_stop: { Args: { p_stops: Json }; Returns: number }
      withdraw_access_request: {
        Args: { p_request_id: string }
        Returns: undefined
      }
      withdraw_hr_request: {
        Args: { p_request_id: string }
        Returns: undefined
      }
    }
    Enums: {
      access_status:
        | "pending"
        | "approved"
        | "declined"
        | "expired"
        | "revoked"
        | "withdrawn"
      ad_objective:
        | "sales"
        | "leads"
        | "traffic"
        | "awareness"
        | "app_installs"
        | "engagement"
      ad_platform: "meta" | "google"
      alert_state:
        | "open"
        | "acknowledged"
        | "snoozed"
        | "resolved"
        | "auto_resolved"
      app_role:
        | "founder"
        | "business_head"
        | "digital_marketing_head"
        | "operations_head"
        | "sales_head"
        | "sales_exec"
        | "sales_ops"
        | "account_manager"
        | "team_lead"
        | "employee"
        | "hr"
        | "talent"
        | "finance"
        | "portal_admin"
      blocker_status: "open" | "resolved" | "cancelled"
      brand_kind: "client" | "internal"
      brand_status: "onboarding" | "active" | "paused" | "notice" | "churned"
      call_kind:
        | "sales_call"
        | "c1"
        | "c2"
        | "growth_plan"
        | "negotiation"
        | "account_review"
      call_status:
        | "scheduled"
        | "completed"
        | "no_show"
        | "cancelled"
        | "rescheduled"
      candidate_stage:
        | "sourced"
        | "screened"
        | "shortlisted"
        | "submitted"
        | "interview"
        | "offer"
        | "accepted"
        | "joined"
        | "rejected"
        | "withdrawn"
      chat_kind: "direct" | "group"
      chat_role: "owner" | "member"
      checklist_status: "pending" | "done" | "not_applicable"
      connection_status:
        | "connected"
        | "request_sent"
        | "token_expired"
        | "access_removed"
        | "payment_issue"
        | "disconnected"
      contact_channel: "call" | "email" | "whatsapp" | "meeting" | "other"
      content_format:
        | "post"
        | "reel"
        | "story"
        | "carousel"
        | "short"
        | "video"
        | "blog"
        | "page"
        | "newsletter"
      content_status:
        | "idea"
        | "brief"
        | "in_production"
        | "internal_review"
        | "changes_requested"
        | "client_review"
        | "approved"
        | "scheduled"
        | "published"
        | "cancelled"
      contract_status: "draft" | "active" | "paused" | "ended" | "cancelled"
      creative_format:
        | "video"
        | "reel"
        | "static"
        | "carousel"
        | "collection"
        | "text"
      creator_status:
        | "shortlisted"
        | "submitted"
        | "accepted"
        | "rejected"
        | "contracted"
        | "content_due"
        | "content_received"
        | "approved"
        | "live"
        | "paid"
        | "cancelled"
      decision_status: "open" | "decided" | "deferred" | "cancelled"
      delivery_state:
        | "waiting"
        | "sending"
        | "sent"
        | "skipped"
        | "failed"
        | "provider_off"
      effort: "xs" | "s" | "m" | "l" | "xl"
      employment_status:
        | "onboarding"
        | "active"
        | "on_leave"
        | "notice"
        | "exited"
      employment_type:
        | "full_time"
        | "part_time"
        | "intern"
        | "contract"
        | "consultant"
      handoff_status: "requested" | "accepted" | "declined" | "done"
      health: "green" | "amber" | "red"
      import_status: "validating" | "ready" | "applied" | "failed" | "cancelled"
      invoice_kind: "pro_forma" | "tax_invoice" | "credit_note"
      invoice_source: "panel" | "finance_invoice"
      invoice_status:
        | "draft"
        | "not_sent"
        | "sent"
        | "partially_paid"
        | "paid"
        | "void"
      issue_status: "open" | "responded" | "resolved" | "cancelled"
      joiner_setup_status: "draft" | "submitted" | "created" | "cancelled"
      kpi_unit: "pct" | "count" | "inr" | "days" | "hours" | "ratio" | "score"
      lead_source:
        | "website"
        | "referral"
        | "meta_ads"
        | "google_ads"
        | "outbound"
        | "event"
        | "partner"
        | "crm"
        | "import"
        | "other"
      leave_status: "pending" | "approved" | "declined" | "cancelled"
      link_kind:
        | "meta_ads_manager"
        | "google_ads"
        | "meta_business_suite"
        | "instagram"
        | "facebook"
        | "youtube_studio"
        | "linkedin"
        | "google_analytics"
        | "search_console"
        | "drive_folder"
        | "website"
        | "crm"
        | "brand_guidelines"
        | "other"
      meeting_kind:
        | "client_call"
        | "internal"
        | "shoot"
        | "interview"
        | "review"
        | "other"
      member_role:
        | "account_manager"
        | "team_lead"
        | "executor"
        | "reviewer"
        | "observer"
      message_kind: "message" | "system"
      milestone_status:
        | "planned"
        | "in_progress"
        | "submitted"
        | "accepted"
        | "changes_requested"
        | "missed"
        | "cancelled"
      notif_priority: "low" | "normal" | "high" | "critical"
      opp_stage:
        | "lead"
        | "contacted"
        | "c1"
        | "c2"
        | "growth_plan"
        | "proposal"
        | "negotiation"
        | "pro_forma"
        | "payment"
        | "sow"
        | "onboarding"
        | "active"
        | "review"
        | "lost"
        | "nurture"
      participant_role: "raiser" | "assignee" | "mentioned" | "watcher"
      payment_method:
        | "bank_transfer"
        | "upi"
        | "card"
        | "cheque"
        | "cash"
        | "other"
      perf_review_status: "draft" | "submitted" | "acknowledged" | "cancelled"
      period_type: "day" | "week" | "month" | "quarter" | "cycle"
      pitch_outcome: "waiting" | "accepted" | "declined" | "cancelled"
      pricing_model: "retainer" | "project" | "performance" | "hybrid"
      priority: "low" | "normal" | "high" | "urgent"
      project_kind:
        | "retainer_delivery"
        | "campaign"
        | "website"
        | "app"
        | "saas"
        | "ecommerce"
        | "chatbot"
        | "ai_agent"
        | "automation"
        | "ai_creative"
        | "consulting"
        | "shoot_series"
        | "seo"
        | "internal"
        | "product"
      project_status:
        | "proposal_drafting"
        | "awaiting_approval"
        | "proposal_sent"
        | "planning"
        | "build"
        | "uat"
        | "live"
        | "active"
        | "on_hold"
        | "done"
        | "cancelled"
      proposal_status:
        | "drafting"
        | "in_review"
        | "approved"
        | "sent"
        | "revised"
        | "accepted"
        | "rejected"
        | "expired"
      provider:
        | "meta"
        | "google_ads"
        | "ga4"
        | "search_console"
        | "google_calendar"
        | "google_drive"
        | "google_sheets"
        | "gmail"
        | "whatsapp"
        | "youtube"
        | "linkedin"
        | "kiganto_crm"
        | "finance_invoice"
        | "resend"
        | "web_push"
        | "brevo"
      qualification: "unqualified" | "qualified" | "disqualified"
      recurring_receiver: "lead" | "person" | "role" | "brand_managers"
      report_kind: "daily" | "weekly" | "monthly" | "quarterly"
      request_status: "open" | "in_progress" | "resolved" | "cancelled"
      requisition_status:
        | "draft"
        | "approved"
        | "open"
        | "on_hold"
        | "filled"
        | "cancelled"
      review_decision: "approved" | "changes_requested" | "rejected"
      rsvp: "needs_action" | "accepted" | "declined" | "tentative"
      run_status: "running" | "ok" | "partial" | "failed"
      scope_type: "unit" | "department" | "brand" | "project"
      seo_issue_status: "open" | "in_progress" | "fixed" | "wont_fix"
      setup_request_kind:
        | "department_lead"
        | "unit_head"
        | "scope_grant"
        | "brand_account_manager"
        | "brand_member"
        | "project_member"
        | "hr_role"
      severity: "critical" | "high" | "medium" | "low"
      sheet_column_type:
        | "text"
        | "number"
        | "money"
        | "date"
        | "yes_no"
        | "list"
      sheet_file_status: "looking" | "connected" | "failed" | "off"
      sheet_row_status: "saved" | "incomplete" | "waiting" | "refused" | "gone"
      sheet_setup_by: "hr" | "joiner" | "none"
      sheet_tab_status:
        | "found"
        | "checking"
        | "ready"
        | "first"
        | "live"
        | "stopped"
        | "off"
      social_platform:
        | "instagram"
        | "facebook"
        | "youtube"
        | "linkedin"
        | "x"
        | "whatsapp"
      sow_status:
        | "draft"
        | "in_review"
        | "approved"
        | "sent"
        | "signed"
        | "superseded"
      studio_stage:
        | "brief"
        | "scheduled"
        | "shoot_generate"
        | "edit"
        | "internal_review"
        | "client_review"
        | "changes"
        | "delivered"
        | "cancelled"
      studio_type:
        | "shoot"
        | "photo"
        | "video"
        | "raw_content"
        | "edit"
        | "design"
        | "animation"
        | "ugc"
        | "ai_creative"
      task_source:
        | "manual"
        | "remark"
        | "alert"
        | "decision"
        | "template"
        | "recurring"
        | "improvement"
        | "import"
      task_status:
        | "draft"
        | "assigned"
        | "acknowledged"
        | "in_progress"
        | "blocked"
        | "submitted"
        | "under_review"
        | "changes_requested"
        | "approved"
        | "closed"
        | "cancelled"
      thread_status:
        | "open"
        | "answered"
        | "done_check"
        | "resolved"
        | "reopened"
        | "cancelled"
      thread_type:
        | "instruction"
        | "question"
        | "feedback"
        | "decision"
        | "escalation"
        | "note"
      work_sheet_status:
        | "pending"
        | "created"
        | "linked"
        | "sync_error"
        | "archived"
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      access_status: [
        "pending",
        "approved",
        "declined",
        "expired",
        "revoked",
        "withdrawn",
      ],
      ad_objective: [
        "sales",
        "leads",
        "traffic",
        "awareness",
        "app_installs",
        "engagement",
      ],
      ad_platform: ["meta", "google"],
      alert_state: [
        "open",
        "acknowledged",
        "snoozed",
        "resolved",
        "auto_resolved",
      ],
      app_role: [
        "founder",
        "business_head",
        "digital_marketing_head",
        "operations_head",
        "sales_head",
        "sales_exec",
        "sales_ops",
        "account_manager",
        "team_lead",
        "employee",
        "hr",
        "talent",
        "finance",
        "portal_admin",
      ],
      blocker_status: ["open", "resolved", "cancelled"],
      brand_kind: ["client", "internal"],
      brand_status: ["onboarding", "active", "paused", "notice", "churned"],
      call_kind: [
        "sales_call",
        "c1",
        "c2",
        "growth_plan",
        "negotiation",
        "account_review",
      ],
      call_status: [
        "scheduled",
        "completed",
        "no_show",
        "cancelled",
        "rescheduled",
      ],
      candidate_stage: [
        "sourced",
        "screened",
        "shortlisted",
        "submitted",
        "interview",
        "offer",
        "accepted",
        "joined",
        "rejected",
        "withdrawn",
      ],
      chat_kind: ["direct", "group"],
      chat_role: ["owner", "member"],
      checklist_status: ["pending", "done", "not_applicable"],
      connection_status: [
        "connected",
        "request_sent",
        "token_expired",
        "access_removed",
        "payment_issue",
        "disconnected",
      ],
      contact_channel: ["call", "email", "whatsapp", "meeting", "other"],
      content_format: [
        "post",
        "reel",
        "story",
        "carousel",
        "short",
        "video",
        "blog",
        "page",
        "newsletter",
      ],
      content_status: [
        "idea",
        "brief",
        "in_production",
        "internal_review",
        "changes_requested",
        "client_review",
        "approved",
        "scheduled",
        "published",
        "cancelled",
      ],
      contract_status: ["draft", "active", "paused", "ended", "cancelled"],
      creative_format: [
        "video",
        "reel",
        "static",
        "carousel",
        "collection",
        "text",
      ],
      creator_status: [
        "shortlisted",
        "submitted",
        "accepted",
        "rejected",
        "contracted",
        "content_due",
        "content_received",
        "approved",
        "live",
        "paid",
        "cancelled",
      ],
      decision_status: ["open", "decided", "deferred", "cancelled"],
      delivery_state: [
        "waiting",
        "sending",
        "sent",
        "skipped",
        "failed",
        "provider_off",
      ],
      effort: ["xs", "s", "m", "l", "xl"],
      employment_status: [
        "onboarding",
        "active",
        "on_leave",
        "notice",
        "exited",
      ],
      employment_type: [
        "full_time",
        "part_time",
        "intern",
        "contract",
        "consultant",
      ],
      handoff_status: ["requested", "accepted", "declined", "done"],
      health: ["green", "amber", "red"],
      import_status: ["validating", "ready", "applied", "failed", "cancelled"],
      invoice_kind: ["pro_forma", "tax_invoice", "credit_note"],
      invoice_source: ["panel", "finance_invoice"],
      invoice_status: [
        "draft",
        "not_sent",
        "sent",
        "partially_paid",
        "paid",
        "void",
      ],
      issue_status: ["open", "responded", "resolved", "cancelled"],
      joiner_setup_status: ["draft", "submitted", "created", "cancelled"],
      kpi_unit: ["pct", "count", "inr", "days", "hours", "ratio", "score"],
      lead_source: [
        "website",
        "referral",
        "meta_ads",
        "google_ads",
        "outbound",
        "event",
        "partner",
        "crm",
        "import",
        "other",
      ],
      leave_status: ["pending", "approved", "declined", "cancelled"],
      link_kind: [
        "meta_ads_manager",
        "google_ads",
        "meta_business_suite",
        "instagram",
        "facebook",
        "youtube_studio",
        "linkedin",
        "google_analytics",
        "search_console",
        "drive_folder",
        "website",
        "crm",
        "brand_guidelines",
        "other",
      ],
      meeting_kind: [
        "client_call",
        "internal",
        "shoot",
        "interview",
        "review",
        "other",
      ],
      member_role: [
        "account_manager",
        "team_lead",
        "executor",
        "reviewer",
        "observer",
      ],
      message_kind: ["message", "system"],
      milestone_status: [
        "planned",
        "in_progress",
        "submitted",
        "accepted",
        "changes_requested",
        "missed",
        "cancelled",
      ],
      notif_priority: ["low", "normal", "high", "critical"],
      opp_stage: [
        "lead",
        "contacted",
        "c1",
        "c2",
        "growth_plan",
        "proposal",
        "negotiation",
        "pro_forma",
        "payment",
        "sow",
        "onboarding",
        "active",
        "review",
        "lost",
        "nurture",
      ],
      participant_role: ["raiser", "assignee", "mentioned", "watcher"],
      payment_method: [
        "bank_transfer",
        "upi",
        "card",
        "cheque",
        "cash",
        "other",
      ],
      perf_review_status: ["draft", "submitted", "acknowledged", "cancelled"],
      period_type: ["day", "week", "month", "quarter", "cycle"],
      pitch_outcome: ["waiting", "accepted", "declined", "cancelled"],
      pricing_model: ["retainer", "project", "performance", "hybrid"],
      priority: ["low", "normal", "high", "urgent"],
      project_kind: [
        "retainer_delivery",
        "campaign",
        "website",
        "app",
        "saas",
        "ecommerce",
        "chatbot",
        "ai_agent",
        "automation",
        "ai_creative",
        "consulting",
        "shoot_series",
        "seo",
        "internal",
        "product",
      ],
      project_status: [
        "proposal_drafting",
        "awaiting_approval",
        "proposal_sent",
        "planning",
        "build",
        "uat",
        "live",
        "active",
        "on_hold",
        "done",
        "cancelled",
      ],
      proposal_status: [
        "drafting",
        "in_review",
        "approved",
        "sent",
        "revised",
        "accepted",
        "rejected",
        "expired",
      ],
      provider: [
        "meta",
        "google_ads",
        "ga4",
        "search_console",
        "google_calendar",
        "google_drive",
        "google_sheets",
        "gmail",
        "whatsapp",
        "youtube",
        "linkedin",
        "kiganto_crm",
        "finance_invoice",
        "resend",
        "web_push",
        "brevo",
      ],
      qualification: ["unqualified", "qualified", "disqualified"],
      recurring_receiver: ["lead", "person", "role", "brand_managers"],
      report_kind: ["daily", "weekly", "monthly", "quarterly"],
      request_status: ["open", "in_progress", "resolved", "cancelled"],
      requisition_status: [
        "draft",
        "approved",
        "open",
        "on_hold",
        "filled",
        "cancelled",
      ],
      review_decision: ["approved", "changes_requested", "rejected"],
      rsvp: ["needs_action", "accepted", "declined", "tentative"],
      run_status: ["running", "ok", "partial", "failed"],
      scope_type: ["unit", "department", "brand", "project"],
      seo_issue_status: ["open", "in_progress", "fixed", "wont_fix"],
      setup_request_kind: [
        "department_lead",
        "unit_head",
        "scope_grant",
        "brand_account_manager",
        "brand_member",
        "project_member",
        "hr_role",
      ],
      severity: ["critical", "high", "medium", "low"],
      sheet_column_type: ["text", "number", "money", "date", "yes_no", "list"],
      sheet_file_status: ["looking", "connected", "failed", "off"],
      sheet_row_status: ["saved", "incomplete", "waiting", "refused", "gone"],
      sheet_setup_by: ["hr", "joiner", "none"],
      sheet_tab_status: [
        "found",
        "checking",
        "ready",
        "first",
        "live",
        "stopped",
        "off",
      ],
      social_platform: [
        "instagram",
        "facebook",
        "youtube",
        "linkedin",
        "x",
        "whatsapp",
      ],
      sow_status: [
        "draft",
        "in_review",
        "approved",
        "sent",
        "signed",
        "superseded",
      ],
      studio_stage: [
        "brief",
        "scheduled",
        "shoot_generate",
        "edit",
        "internal_review",
        "client_review",
        "changes",
        "delivered",
        "cancelled",
      ],
      studio_type: [
        "shoot",
        "photo",
        "video",
        "raw_content",
        "edit",
        "design",
        "animation",
        "ugc",
        "ai_creative",
      ],
      task_source: [
        "manual",
        "remark",
        "alert",
        "decision",
        "template",
        "recurring",
        "improvement",
        "import",
      ],
      task_status: [
        "draft",
        "assigned",
        "acknowledged",
        "in_progress",
        "blocked",
        "submitted",
        "under_review",
        "changes_requested",
        "approved",
        "closed",
        "cancelled",
      ],
      thread_status: [
        "open",
        "answered",
        "done_check",
        "resolved",
        "reopened",
        "cancelled",
      ],
      thread_type: [
        "instruction",
        "question",
        "feedback",
        "decision",
        "escalation",
        "note",
      ],
      work_sheet_status: [
        "pending",
        "created",
        "linked",
        "sync_error",
        "archived",
      ],
    },
  },
} as const
