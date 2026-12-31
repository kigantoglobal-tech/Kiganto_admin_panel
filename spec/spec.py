# Kiganto OS: single source of truth for the data model, the data sheets each
# account type fills, the KPIs and the alert rules.
#
#   Edit this file, then run from the repository root:   python spec/spec.py
#
# It regenerates (never edit these by hand):
#   spec/schema.json, spec/kpis.json, spec/alert_rules.json, spec/notification_kinds.json
#   spec/notification_kinds.sql, spec/push_endpoint.sql, spec/push_hosts.json (copied by migrations / read by tests)
#   docs/03a-alert-rules.generated.md
#   docs/05-data-model.generated.md
#   docs/06-role-data-sheets-and-kpis.generated.md
#   web/src/app/(app)/kpis/_lib/kpi-inputs.generated.json
#   templates/import/*.csv and templates/import/README.md
#
# It also checks the spec: every foreign key points at a real table, every KPI and
# alert input names a real column, every column has someone who fills it, and every
# role named exists. A failed check stops the run with a message.

import csv, datetime, json, os, re, sys
import sheet_words, xlsx  # beside this file: the words of the sheets, and the writer of their workbooks

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# --------------------------------------------------------------------------------------
# Roles. "code" is the short form used below in "@by"; "app_role" is the database enum.
# --------------------------------------------------------------------------------------
ROLES = [
    # code,       app_role,                 display name
    ("founder",   "founder",                "Founder"),
    ("bh",        "business_head",          "Business Head"),
    ("dmh",       "digital_marketing_head", "Digital Marketing Head (Agency)"),
    ("ops",       "operations_head",        "Operations Head"),
    ("sales_head","sales_head",             "Head of Sales"),
    ("sales",     "sales_exec",             "Sales executive"),
    ("sales_ops", "sales_ops",              "Sales Operations / CRM coordinator"),
    ("am",        "account_manager",        "Account Manager"),
    ("tl",        "team_lead",              "Team Lead (department head)"),
    ("emp",       "employee",               "Employee"),
    ("hr",        "hr",                     "HR"),
    ("talent",    "talent",                 "Talent Management"),
    ("finance",   "finance",                "Finance / accounts"),
    ("admin",     "portal_admin",           "Portal Admin (IT)"),
]
ROLE_CODES = {r[0] for r in ROLES}
ROLE_NAME = {r[0]: r[2] for r in ROLES}
SYSTEM_FILLERS = {"sys": "System (computed or set automatically)"}
INTEGRATIONS = {
    "integ.meta": "Meta Marketing API / Graph API sync",
    "integ.google_ads": "Google Ads API sync",
    "integ.ga4": "Google Analytics 4 Data API sync",
    "integ.gsc": "Google Search Console API sync",
    "integ.calendar": "Google Calendar sync",
    "integ.youtube": "YouTube Data / Analytics API sync",
    "integ.linkedin": "LinkedIn Community Management API sync",
    "integ.crm": "Kiganto CRM / Finance Invoice sync",
    "integ.adlibrary": "Meta Ad Library and Google Ads Transparency Center",
}

# --------------------------------------------------------------------------------------
# Enums
# --------------------------------------------------------------------------------------
ENUMS = {}
def E(name, values, note=""):
    ENUMS[name] = {"values": values.split(), "note": note}

E("app_role", " ".join(r[1] for r in ROLES), "One role per person; extra reach comes from access_grants.")
E("employment_status", "onboarding active on_leave notice exited")
E("employment_type", "full_time part_time intern contract consultant")
E("brand_kind", "client internal", "internal = Kiganto's own brands, the company's own branches (Kiganto Agency, Kiganto Studio, Kiganto AI, Kiganto Tech): counted in workload, never in revenue.")
E("brand_status", "onboarding active paused notice churned")
E("health", "green amber red")
E("member_role", "account_manager team_lead executor reviewer observer")
E("link_kind", "meta_ads_manager google_ads meta_business_suite instagram facebook youtube_studio linkedin google_analytics search_console drive_folder website crm brand_guidelines other")
E("pricing_model", "retainer project performance hybrid", "From the company profile: monthly retainer, one-time project, performance-based.")
E("contract_status", "draft active paused ended cancelled")
E("sow_status", "draft in_review approved sent signed superseded")
E("opp_stage", "lead contacted c1 c2 growth_plan proposal negotiation pro_forma payment sow onboarding active review lost nurture",
  "negotiation is optional (blueprint stage 8). sow sits between payment and onboarding.")
E("lead_source", "website referral meta_ads google_ads outbound event partner crm import other")
E("qualification", "unqualified qualified disqualified")
E("call_kind", "sales_call c1 c2 growth_plan negotiation account_review")
E("call_status", "scheduled completed no_show cancelled rescheduled")
E("proposal_status", "drafting in_review approved sent revised accepted rejected expired")
E("pitch_outcome", "waiting accepted declined cancelled", "cancelled = logged by mistake; a pitch is never deleted.")
E("contact_channel", "call email whatsapp meeting other")
E("checklist_status", "pending done not_applicable")
E("invoice_kind", "pro_forma tax_invoice credit_note")
E("invoice_status", "draft not_sent sent partially_paid paid void", "Overdue is derived: status in (sent, partially_paid) and due_on < today.")
E("invoice_source", "panel finance_invoice")
E("payment_method", "bank_transfer upi card cheque cash other")
E("project_kind", "retainer_delivery campaign website app saas ecommerce chatbot ai_agent automation ai_creative consulting shoot_series seo internal product")
E("project_status", "proposal_drafting awaiting_approval proposal_sent planning build uat live active on_hold done cancelled")
E("milestone_status", "planned in_progress submitted accepted changes_requested missed cancelled")
E("task_status", "draft assigned acknowledged in_progress blocked submitted under_review changes_requested approved closed cancelled",
  "From the blueprint, section 5.2.")
E("priority", "low normal high urgent")
E("effort", "xs s m l xl", "Weights 1, 2, 3, 5, 8 so a large AI integration and a small design fix do not count the same.")
E("recurring_receiver", "lead person role brand_managers",
  "Who gets the tasks of recurring work: the lead of the department; one person; everybody who has a role; the Account Manager of each active client brand, one task for each brand.")
E("task_source", "manual remark alert decision template recurring improvement import")
E("review_decision", "approved changes_requested rejected")
E("blocker_status", "open resolved cancelled")
E("handoff_status", "requested accepted declined done")
E("meeting_kind", "client_call internal shoot interview review other")
E("rsvp", "needs_action accepted declined tentative")
E("ad_platform", "meta google")
E("connection_status", "connected request_sent token_expired access_removed payment_issue disconnected")
E("ad_objective", "sales leads traffic awareness app_installs engagement")
E("creative_format", "video reel static carousel collection text")
E("social_platform", "instagram facebook youtube linkedin x whatsapp")
E("content_format", "post reel story carousel short video blog page newsletter")
E("content_status", "idea brief in_production internal_review changes_requested client_review approved scheduled published cancelled")
E("severity", "critical high medium low")
E("seo_issue_status", "open in_progress fixed wont_fix")
E("creator_status", "shortlisted submitted accepted rejected contracted content_due content_received approved live paid cancelled")
E("studio_type", "shoot photo video raw_content edit design animation ugc ai_creative")
E("studio_stage", "brief scheduled shoot_generate edit internal_review client_review changes delivered cancelled")
E("report_kind", "daily weekly monthly quarterly")
E("decision_status", "open decided deferred cancelled")
E("kpi_unit", "pct count inr days hours ratio score")
E("period_type", "day week month quarter cycle")
E("perf_review_status", "draft submitted acknowledged cancelled")
E("requisition_status", "draft approved open on_hold filled cancelled")
E("candidate_stage", "sourced screened shortlisted submitted interview offer accepted joined rejected withdrawn")
E("leave_status", "pending approved declined cancelled")
E("request_status", "open in_progress resolved cancelled")
E("thread_type", "instruction question feedback decision escalation note",
  "note has no reply-by date and no owner; every other type has a responsible person.")
E("thread_status", "open answered done_check resolved reopened cancelled",
  "Overdue is derived: due_at < now() and status in (open, reopened).")
E("message_kind", "message system")
E("participant_role", "raiser assignee mentioned watcher")
E("chat_kind", "direct group", "direct: exactly one for two people; group: has a name and an owner (Q-51).")
E("chat_role", "owner member", "The owner of a group renames it and adds and removes people.")
E("notif_priority", "low normal high critical")
E("alert_state", "open acknowledged snoozed resolved auto_resolved")
E("access_status", "pending approved declined expired revoked withdrawn")
E("scope_type", "unit department brand project")
E("provider", "meta google_ads ga4 search_console google_calendar google_drive google_sheets gmail whatsapp youtube linkedin kiganto_crm finance_invoice resend web_push brevo")
E("run_status", "running ok partial failed")
E("delivery_state", "waiting sending sent skipped failed provider_off",
  "One channel of one notification (dispatch, P1-T12). Empty until dispatch decides; waiting = a retry is due at *_next_at; provider_off = it was due while that channel had no live provider, so it was never sent and never will be.")
E("import_status", "validating ready applied failed cancelled")
E("issue_status", "open responded resolved cancelled")
E("joiner_setup_status", "draft submitted created cancelled",
  "submitted = sent to the Business Head or the Founder, for a role HR does not add alone (P1-T21 round 2).")
E("setup_request_kind", "department_lead unit_head scope_grant brand_account_manager brand_member project_member hr_role",
  "Reach beyond the role asked for in the New joiner panel; each goes to its approver.")
E("sheet_setup_by", "hr joiner none", "Who makes a person's Google Sheet: HR on Create, the joiner at first sign-in, or nobody. Unused since 2026-12-24 (P1-T25, panel only: daily work is entered in the panel); kept so the feature can come back.")
E("work_sheet_status", "pending created linked sync_error archived")
E("sheet_file_status", "looking connected failed off", "A connected Google Sheets file (Q-49): being looked at, read live, cannot be opened, taken off")
E("sheet_tab_status", "found checking ready first live stopped off", "One tab of it: found in the file, its first rows are being checked, waiting for a person to press Take over, first take-over running (quiet), read live, stopped with a reason, not used")
E("sheet_row_status", "saved incomplete waiting refused gone", "One row of it: saved, a required cell is still empty, refers to something that is not there yet, refused with a reason, no longer in the sheet (the record stays)")
E("sheet_column_type", "text number money date yes_no list")

# --------------------------------------------------------------------------------------
# Tables. Each column line:   name: type [flags] @by -- description
#   type   uuid text citext int bigint numeric numeric(p,s) date timestamptz boolean jsonb
#          text[] uuid[] money (= bigint paise) enum:<name>
#   flags  pk req uniq imp pii gen idx fk:<table> def:<sql default>
#          imp  = the column appears in the CSV import template for this sheet
#          pii  = restricted personal data; only the roles in the table's rls note read it
#          gen  = generated or computed by the system; never typed by a person
#   @by    who fills it: role codes (founder bh dmh ops sales_head sales sales_ops am tl emp
#          hr talent finance admin), sys, or integ.<source>. Several: am/sales_head
# Every table also gets id, created_at, created_by, updated_at, updated_by unless bare=True.
# --------------------------------------------------------------------------------------
TABLES = []
def T(name, module, purpose, cols, nk=None, when="", rls="", bare=False):
    TABLES.append({"name": name, "module": module, "purpose": purpose, "nk": nk,
                   "when": when, "rls": rls, "bare": bare, "raw": cols})

# ---------------- Organisation ----------------
T("business_units", "Organisation", "The four teams plus shared functions and management.", """
code: text req uniq imp @admin -- agency, studio, ai_studio, tech, shared, management
name: text req imp @admin -- Kiganto Agency, Kiganto Studio, Kiganto AI, Kiganto Tech, Shared functions, Management
tagline: text imp @admin -- e.g. Discover. Market. Grow.
head_person_id: uuid fk:people imp @founder/bh -- Business-unit head where one exists (Digital Marketing Head for Agency)
active: boolean def:true @admin -- Hidden from pickers when false
sort: int def:0 @admin -- Display order
""", nk="code", when="Once at setup", rls="Everyone signed in reads. Founder, Business Head and Portal Admin write.")

T("departments", "Organisation", "Departments inside each unit. The Team Lead is the head of the department.", """
unit_id: uuid req fk:business_units imp @admin -- Owning unit
code: text req uniq imp @admin -- social_media, performance_ads, seo, influencer, studio, ai, tech, sales, sales_ops, account_management, hr, talent, finance, management
name: text req imp @admin -- Display name
lead_person_id: uuid fk:people imp @founder/bh/hr -- The Team Lead who owns the department
daily_update_fields: jsonb @tl -- Department fields added to the daily update form (blueprint section 7): [{code, label, type, required}]
active: boolean def:true @admin -- Hidden when false
""", nk="code", when="Once at setup; when a Team Lead changes", rls="Everyone reads. Founder, Business Head, HR and Portal Admin write.")

T("people", "Organisation", "Employee master. One row per person; sign-in is matched to work_email.", """
auth_user_id: uuid uniq @sys -- Supabase auth.users id, linked at first sign-in
work_email: citext req uniq imp @hr -- Company Google Workspace address; the sign-in key
full_name: text req imp @hr -- Legal or preferred full name
display_name: text imp @hr -- Short name shown in the panel (e.g. Dev S.)
role: enum:app_role req imp @hr/admin -- Decides the default dashboard and reach
unit_id: uuid req fk:business_units imp @hr -- Home unit
department_id: uuid fk:departments imp @hr -- Home department
manager_id: uuid fk:people imp @hr -- Reporting manager (escalations go here)
designation: text imp @hr -- Job title
employee_code: text uniq imp @hr -- Company employee id (format in Q-41)
probation_ends_on: date imp @hr -- End of probation (first review reminder)
employment_status: enum:employment_status req def:'onboarding' imp @hr -- Exited removes access the same day
employment_type: enum:employment_type def:'full_time' imp @hr -- Full time, intern, contract
joined_on: date imp @hr -- Joining date
exit_on: date imp @hr -- Last working day
work_phone: text imp @hr -- Office number for WhatsApp alerts (opt-in)
location: text imp @hr -- Office or city
daily_update_required: boolean def:true imp @hr -- False for Founder and others exempt from daily updates
capacity_points_per_week: int def:20 imp @tl/hr -- Effort points a person can carry; used for load and hiring gaps
working_days: int[] def:'{1,2,3,4,5,6}' imp @hr -- ISO weekdays this person works (Mon=1)
avatar_url: text @emp -- From Google profile
first_sign_in_at: timestamptz @sys -- First successful sign-in (joiner_not_signed_in alert)
welcome_sent_at: timestamptz @sys -- Welcome email sent
setup_completed_at: timestamptz @sys -- All required get-started steps done
role_changed_at: timestamptz @sys -- Last role or department change (re-runs setup)
""", nk="work_email", when="When someone joins, moves or leaves", rls="Everyone reads name, role, unit, department, manager. HR, Founder and Business Head write. Nobody else sees exit reasons.")

T("people_private", "Organisation", "Restricted HR fields. Kept apart so a mistake in another table cannot expose them. No salary, bank or ID numbers are stored: those stay in payroll / HRMS.", """
person_id: uuid pk fk:people imp @hr -- One row per person
personal_email: citext pii imp @hr -- Personal address
personal_phone: text pii imp @hr -- Personal number
date_of_birth: date pii imp @hr -- For HR only
emergency_contact: text pii imp @hr -- Name and number
documents_complete: boolean def:false imp @hr -- Joining documents received (checked, not stored here)
documents_due_on: date @sys -- joined_on + 2 days; drives the joining-documents alert
""", bare=True, when="At joining; when details change", rls="HR only. Founder reads documents_complete only.")

T("people_costs", "Organisation", "Monthly cost per person for brand profitability. Optional; Phase 4.", """
person_id: uuid req fk:people imp @finance/hr -- Person
monthly_cost: money req pii imp @finance/hr -- Fully loaded monthly cost in paise
effective_from: date req imp @finance/hr -- Start of this cost
""", when="Monthly or on change", rls="Founder, Business Head, Finance and HR only.")

T("access_grants", "Organisation", "Extra reach beyond a role's default, e.g. an employee added to a brand. An Operations Head needs none for the units that work for clients.", """
person_id: uuid req fk:people @admin/tl/sys -- Who gets access
scope_type: enum:scope_type req @admin/tl/sys -- unit, department, brand or project
scope_id: uuid req @admin/tl/sys -- Id of the unit, department, brand or project
reason: text @admin/tl -- Why
expires_at: timestamptz @admin/tl -- Optional end
granted_by: uuid fk:people @sys -- Approver
request_id: uuid fk:access_requests @sys -- The approved access request it came from, if any (F17)
""", when="On an approved access request or a remit change", rls="Person reads own. Founder, Business Head, Portal Admin read all. Writes through approved access requests only.")

T("delegations", "Organisation", "Cover while someone is away: approvals, remark replies and alerts route to the delegate.", """
from_person_id: uuid req fk:people imp @tl/hr/founder/bh -- Person away
to_person_id: uuid req fk:people imp @tl/hr/founder/bh -- Delegate
starts_on: date req imp @tl/hr -- First day
ends_on: date req imp @tl/hr -- Last day
covers: text[] def:'{approvals,remarks,alerts}' imp @tl/hr -- What moves to the delegate
""", when="Before leave", rls="Both people, their managers, HR, Founder, Business Head.")

T("allowed_email_domains", "Organisation", "Google Workspace domains allowed to sign in.", """
domain: text req uniq imp @admin -- e.g. kigantoglobal.com
""", nk="domain", when="Once", rls="Portal Admin and Founder.")

T("holidays", "Organisation", "Company holidays; due dates and SLAs skip them.", """
day: date req uniq imp @hr -- Holiday date
name: text req imp @hr -- Holiday name
added_at: timestamptz req def:now() @sys -- When it was put on the list, or put back; one that has passed can be taken off for 7 days from then
removed_at: timestamptz @sys -- When it was taken off the list; it no longer counts and nobody reads it
""", nk="day", when="Yearly", rls="Everyone reads. HR writes.")

T("sectors", "Organisation", "The 28 sectors used by brands and the creator database (list to be confirmed).", """
code: text req uniq imp @admin -- e.g. fitness_sports
name: text req imp @admin -- e.g. Fitness and sports
""", nk="code", when="Once", rls="Everyone reads.")

T("studio_categories", "Organisation", "The 28 Studio production categories (list to be confirmed).", """
code: text req uniq imp @tl -- e.g. product_photography
name: text req imp @tl -- Display name
active: boolean req def:true @tl -- Offered on new items; false keeps the category on old items only (nothing is deleted)
""", nk="code", when="Once", rls="Everyone reads. Studio Team Lead writes.")

# ---------------- Clients ----------------
T("brands", "Clients", "Every client brand and Kiganto's own internal brands.", """
slug: text req uniq imp @am/sales_head -- URL key, e.g. urban-threads. Made from the name when left blank; a new name keeps it, so old links work
name: text req imp @am/sales_head -- Brand name
legal_name: text imp @am/finance -- For invoices
kind: enum:brand_kind req def:'client' imp @sales_head/bh -- client or internal
status: enum:brand_status req def:'onboarding' imp @am/sales_head -- Lifecycle state
health: enum:health def:'green' imp @am -- Account Manager's call, reviewed weekly
health_reason: text imp @am -- Required when amber or red
health_updated_at: timestamptz @sys -- Freshness of the health call
health_since: timestamptz @sys -- When the health last changed colour (brand_health_red counts 14 days of amber from here; a weekly review that keeps the colour does not move it)
sector_id: uuid fk:sectors imp @am -- One of the 28 sectors
industry: text imp @am -- Free text category, e.g. Skincare D2C
city: text imp @am -- Main city
website: text imp @am -- Website address
gstin: text imp @am/finance -- GST number (not secret)
account_manager_id: uuid req fk:people imp @sales_head/bh -- Relationship owner
client_since: date imp @am -- First contract start
drive_folder_url: text imp @am -- Google Drive folder for this brand
review_cadence_months: int def:3 imp @am -- How often a formal account review is due
next_review_on: date @sys -- Computed from the last review meeting
opportunity_id: uuid fk:opportunities @sys -- The deal it came from
crm_account_id: text @integ.crm -- Id in Kiganto CRM when linked
notes: text imp @am -- Background a new team member should read first
""", nk="slug", when="At win; health weekly", rls="Founder, Business Head, Head of Sales: all. Digital Marketing Head: brands their unit serves. Operations Head: brands that any unit working for clients serves. Account Manager: own brands. Team Lead: brands with a service of their department. Employee: brands they are a member of.")

T("brand_contacts", "Clients", "People at the client.", """
brand_id: uuid req fk:brands imp @am -- Brand
name: text req imp @am -- Contact name
designation: text imp @am -- Role at the client
email: citext pii imp @am -- Email
phone: text pii imp @am -- Phone / WhatsApp
is_primary: boolean def:false imp @am -- Day-to-day contact
is_decision_maker: boolean def:false imp @am -- Signs off scope and spend
is_billing: boolean def:false imp @am -- Receives invoices
is_approver: boolean def:false imp @am -- Approves creatives
receives_daily_report: boolean def:false imp @am -- Gets the 10:30 report
whatsapp_opt_in: boolean def:false imp @am -- Agreed to WhatsApp messages (record when)
whatsapp_opt_in_at: timestamptz @am -- When consent was given
archived_at: timestamptz @sys -- When the contact was archived (kept, never deleted). Archived contacts receive nothing: every reader leaves them out
archived_by: uuid fk:people @sys -- Who archived it
""", when="At onboarding; when people change", rls="Same as the brand. Phone and email hidden from employees who are only observers.")

T("whatsapp_stops", "Clients", "Phone numbers whose owner said STOP on WhatsApp. It belongs to the number, on every brand, also when a contact with it is added later.", """
number_key: text req uniq @sys -- SHA-256 of the number as WhatsApp writes it; the number itself is not kept here
stopped_at: timestamptz @sys -- Their last STOP
started_at: timestamptz @sys -- Their last START; later than the STOP, it takes it back
""", when="When a contact says STOP or START", rls="Nobody reads the table: the brand page shows the STOP on each contact with that number. Written only by the WhatsApp webhook.")

T("brand_members", "Clients", "Who works on which brand, with history kept (to_date set, never deleted).", """
brand_id: uuid req fk:brands imp @am/tl -- Brand
person_id: uuid req fk:people imp @am/tl -- Team member
role_on_brand: enum:member_role req imp @am/tl -- account_manager, team_lead, executor, reviewer, observer
department_id: uuid fk:departments imp @am/tl -- Which department they serve it for
from_date: date req def:current_date imp @am/tl -- Start
to_date: date imp @am/tl -- End (keeps history)
""", when="When staffing changes", rls="Same as the brand. Written by the brand's writers; the Operations Head also assigns people of every unit that works for clients (user decision 2026-12-28), the Digital Marketing Head people of a unit they head (or their home unit, never management), to brands with a live contract line of that same unit, the Team Lead people of its home or led department to brands with a live line of it; never themselves, the Founder or the Business Head, never through grants or delegations (user decision 2026-12-24, P1-T24).")

T("brand_links", "Clients", "Quick-access links on the brand page (Ads Manager, Drive, analytics). Never passwords.", """
brand_id: uuid req fk:brands imp @am/tl -- Brand
kind: enum:link_kind req imp @am/tl -- Which platform
label: text imp @am/tl -- Button text
url: text req imp @am/tl -- https address only
archived_at: timestamptz @sys -- When the link was archived (kept, never deleted)
archived_by: uuid fk:people @sys -- Who archived it
""", when="At onboarding", rls="Same as the brand.")

T("client_issues", "Clients", "Client queries and complaints, for response and resolution SLAs.", """
brand_id: uuid req fk:brands imp @am -- Brand
raised_on: timestamptz req imp @am -- When the client raised it
channel: enum:contact_channel imp @am -- How it came in
summary: text req imp @am -- What the client asked or complained about
severity: enum:severity def:'medium' imp @am -- Drives the SLA
owner_id: uuid fk:people imp @am -- Who answers
department_id: uuid fk:departments imp @am -- Department responsible
due_at: timestamptz @sys -- raised_on (or reopened_at) + SLA for the severity (settings)
responded_at: timestamptz @am/tl -- First answer to the client since it was raised or last reopened
resolved_at: timestamptz @am/tl -- Closed
status: enum:issue_status def:'open' @am/tl -- open, responded, resolved
reopened_at: timestamptz @sys -- When it was last reopened; the response time starts again from here
earlier_rounds: jsonb @sys -- One entry per reopening: opened_at, due_at, responded_at, resolved_at, status before it
""", when="As clients raise things", rls="Same as the brand.")

# ---------------- Catalogue and contracts ----------------
T("services", "Catalogue", "What Kiganto sells, per unit (from the company profile).", """
unit_id: uuid req fk:business_units imp @admin/bh -- Unit that sells it
department_id: uuid fk:departments imp @admin/bh -- Department that delivers it
code: text req uniq imp @admin/bh -- e.g. performance_marketing
name: text req imp @admin/bh -- e.g. Performance marketing
description: text imp @admin/bh -- One line
deliverable_unit: text imp @admin/bh -- posts, reels, creatives, campaigns, pages, keywords, creators, shoots, milestones, hours
min_monthly_fee: money imp @bh -- Floor per category (billing rule; default 35,000 rupees)
active: boolean def:true @admin -- Sold today
""", nk="code", when="When the catalogue changes", rls="Everyone reads.")

T("contracts", "Catalogue", "The commercial agreement: retainer, project, performance or hybrid.", """
brand_id: uuid req fk:brands imp @sales_head/am -- Brand
opportunity_id: uuid fk:opportunities @sys -- Deal it came from
number: text uniq imp @sales_head/finance -- Contract or deed number
pricing_model: enum:pricing_model req imp @sales_head -- retainer, project, performance, hybrid
status: enum:contract_status req def:'draft' imp @sales_head -- Lifecycle
start_on: date req imp @sales_head -- Start
end_on: date imp @sales_head -- End (null = rolling)
term_months: int imp @sales_head -- Committed months
monthly_fee: money imp @sales_head -- Retainer per month (paise)
one_time_fee: money imp @sales_head -- Project fee (paise)
performance_terms: jsonb imp @sales_head -- e.g. {"basis":"ad_spend_pct","rate":10,"cap_paise":...}
gst_rate: numeric(5,2) def:18 imp @finance -- GST percent
payment_terms_days: int def:7 imp @finance -- Days to pay after invoice
renewal_on: date @sys -- end_on, or start_on + term_months
signed_on: date imp @sales_head -- Deed signed
signed_deed_url: text imp @sales_head -- Link to the signed deed
approved_by: uuid fk:people @sys -- Not used (Q-15: deal amounts are informed, not approved)
below_billing_rule: boolean gen @sys -- True when under the per-category or per-deed minimum
imported_on: date @sys -- Loaded from a file on this day: the contract of a client from before the panel
status_on: date @sys -- The day the last end, pause, resuming or reopening counts from
status_reason: text @sys -- Why it was last ended, paused, resumed or reopened, as typed on the Billing tab
paused_on: date @sys -- Paused since; empty while it runs, and kept when it ends during the pause
end_decided_at: timestamptz @sys -- When somebody decided to end it; after end_on the status becomes ended by itself
end_reason: text @sys -- Why it is to end, kept through a pause until it has ended
ended_at: timestamptz @sys -- When the status became ended; it can be reopened for 7 days from then
""", nk="number", when="At closing; on renewal", rls="Founder, Business Head, Head of Sales, Finance, the brand's Account Manager.")

T("contract_services", "Catalogue", "Services inside a contract, with fee per service.", """
contract_id: uuid req fk:contracts imp @sales_head -- Contract
service_id: uuid req fk:services imp @sales_head -- Service
monthly_fee: money imp @sales_head -- Monthly fee for this service (paise)
one_time_fee: money imp @sales_head -- One-time fee (paise)
start_on: date imp @sales_head -- Start
end_on: date imp @sales_head -- End
""", when="At closing", rls="Same as contracts; delivery teams see service names without fees.")

T("sows", "Catalogue", "Scope of work. Written after the final invoice is paid; the Business Head or Founder approves it; the client signs it; it gates onboarding.", """
brand_id: uuid fk:brands @sys -- Set when the brand exists
opportunity_id: uuid fk:opportunities @am -- Deal
contract_id: uuid fk:contracts imp @am -- Contract it details
version: int req def:1 @sys -- New version supersedes the old
status: enum:sow_status req def:'draft' @am -- draft, in_review, approved, sent, signed, superseded
written_by: uuid fk:people @sys -- Account Manager
proposal_id: uuid fk:proposals @sys -- The deal's latest proposal: the price this SOW carries (read it there; SOW readers may not see prices)
start_on: date imp @am -- Work starts
end_on: date imp @am -- Work ends (empty = ongoing)
file_url: text @am -- The SOW file sent for approval, before signing
review_requested_at: timestamptz @sys -- When it was last sent for approval
approved_by: uuid fk:people @sys -- Business Head or Founder who approved it
approved_at: timestamptz @sys -- Approved; empties when the price, file, services or dates change
sent_on: date @am -- Sent to client
signed_on: date imp @am -- Client signed
signed_file_url: text imp @am -- Signed SOW file
client_signatory: text imp @am -- Who signed at the client
reporting_cadence: text imp @am -- e.g. daily 10:30 report, monthly review
imported_on: date @sys -- Loaded from a file on this day: the signed scope of a client from before the panel; its deliverables count from then
""", nk="contract_number", when="Within 3 days of payment", rls="Same as the brand; Team Leads of the services in it.")

T("sow_items", "Catalogue", "One line of deliverables per service per month.", """
sow_id: uuid req fk:sows imp @am/tl -- SOW
service_id: uuid req fk:services imp @am/tl -- Service
deliverable: text req imp @am/tl -- What is delivered
quantity_per_month: numeric imp @am/tl -- e.g. 12
unit: text imp @am/tl -- e.g. static creatives
owner_department_id: uuid fk:departments imp @am/tl -- Department that delivers
owner_person_id: uuid fk:people imp @tl -- Named owner
timeline: text imp @am/tl -- e.g. by the 25th each month
exclusions: text imp @am/tl -- What is not included
acceptance_criteria: text imp @am/tl -- How the client accepts it
goal_metric: text imp @am/tl -- Service goal, e.g. ROAS 2.5x or 40 qualified leads a month
archived_at: timestamptz @am/tl -- Taken off the SOW before signing; the line counts nowhere
""", when="With the SOW", rls="Same as sows.")

T("monthly_deliverables", "Catalogue", "Planned vs delivered per SOW line per month. delivered_qty is counted from linked work; the Team Lead's correction is a separate number.", """
brand_id: uuid req fk:brands @sys -- Brand
sow_item_id: uuid req fk:sow_items @sys -- SOW line
month: date req @sys -- First day of the month
planned_qty: numeric @sys -- From the SOW line; 0 when the line is not planned this month
delivered_qty: numeric @sys -- Counted from linked work: content published, studio items delivered, tasks closed
correction_qty: numeric @tl -- The Team Lead's correction, added to the count; can be negative
correction_note: text @tl -- Why the count is corrected; required with a correction
corrected_by: uuid fk:people @sys -- Who corrected it
corrected_at: timestamptz @sys -- When
note: text @tl -- Why it is behind
""", when="Created on the 1st; updated as work is delivered", rls="Same as the brand.")

# ---------------- Sales ----------------
T("service_pitches", "Sales", "Every time a service was offered to a brand that does not buy it yet, and what came of it (the pitch log under the cross-sell matrix).", """
brand_id: uuid req fk:brands @sales_head/am -- Brand it was offered to
department_id: uuid req fk:departments @sales_head/am -- Team that would do the work: one column of the matrix
service_id: uuid fk:services @sales_head/am -- The one service offered, of that team; empty = its work in general
pitched_by: uuid req fk:people @sys -- Who offered it: whoever logs it
pitched_on: date req def:current_date @sales_head/am -- Day it was offered; not after today
outcome: enum:pitch_outcome req def:'waiting' @sales_head/am -- waiting, accepted, declined, cancelled
outcome_by: uuid fk:people @sys -- Who set the outcome
outcome_at: timestamptz @sys -- When
note: text @sales_head/am -- What was offered or answered
""", when="When a service is offered", rls="Read by who reads the brand's fees: Founder, Business Head, Head of Sales, Finance, the brand's Account Manager. Logged by the same without Finance; changed by who logged it, the Founder or the Business Head.")

T("opportunities", "Sales", "Every lead from first contact to active client, lost or nurture.", """
code: text req uniq @sys -- OPP-0001
company_name: text req imp @sales/sales_ops -- Prospect name
contact_name: text imp @sales/sales_ops -- Main contact
contact_email: citext pii imp @sales/sales_ops -- Email
contact_phone: text pii imp @sales/sales_ops -- Phone
source: enum:lead_source req imp @sales/sales_ops -- Where it came from
source_detail: text imp @sales/sales_ops -- Campaign, referrer or event
sector_id: uuid fk:sectors imp @sales -- Sector
city: text imp @sales -- City
services_interested: text[] imp @sales/am -- Service codes
owner_id: uuid fk:people imp @sales_ops/sales_head -- Lead owner (sales)
owner_assigned_at: timestamptz @sys -- For routing SLA
account_manager_id: uuid fk:people imp @sales_head -- Account Manager (from C1 onwards)
stage: enum:opp_stage req def:'lead' @sales/am/sales_head -- Current stage (changes logged)
stage_entered_at: timestamptz @sys -- For days in stage
qualification: enum:qualification def:'unqualified' imp @sales -- Qualified per agreed criteria
expected_monthly_value: money imp @sales/am -- Expected monthly fee (paise)
expected_term_months: int imp @sales/am -- Expected term
next_action: text @sales/am -- Next step
next_action_due_on: date @sales/am -- When
follow_up_on: date @sales/am -- Next follow-up date
first_contacted_at: timestamptz @sales -- First response (SLA)
duplicate_of: uuid fk:opportunities @sales_ops -- Marked as duplicate
won_at: timestamptz @sys -- Reached payment
lost_at_stage: enum:opp_stage @sys -- Stage when lost
lost_reason: text @sales/am -- Why
competitor_context: text @sales/am -- Who won instead, if known
nurture_until: date @sales/am -- Follow-up date for nurture
brand_id: uuid fk:brands @sys -- Set at onboarding
crm_lead_id: text @integ.crm -- Id in Kiganto CRM
""", nk="code", when="As the deal moves", rls="Founder, Business Head, Head of Sales, Sales Operations: all. Sales executive: own. Account Manager: assigned. Team Leads: only the scope questions and briefs sent to them.")

T("opportunity_stage_history", "Sales", "Every stage change, for conversion and days-in-stage KPIs.", """
opportunity_id: uuid req fk:opportunities @sys -- Deal
from_stage: enum:opp_stage @sys -- Before
to_stage: enum:opp_stage req @sys -- After
changed_by: uuid fk:people @sys -- Who
changed_at: timestamptz req def:now() @sys -- When
note: text @sales/am -- Exit criteria recorded
""", when="Automatic on every stage change", rls="Same as opportunities.")

T("calls", "Sales", "Sales call, C1, C2, growth-plan presentation and account reviews.", """
opportunity_id: uuid fk:opportunities imp @sales/am -- Deal (or brand for reviews)
brand_id: uuid fk:brands imp @am -- Brand, for account reviews
kind: enum:call_kind req imp @sales/am -- sales_call, c1, c2, growth_plan, negotiation, account_review
meeting_id: uuid fk:meetings @sys -- Calendar event with the Meet link
scheduled_at: timestamptz req imp @sales/am -- Planned start
held_at: timestamptz @sales/am -- Actual start
owner_id: uuid fk:people @sales/am -- Who takes the call (null = unclaimed)
status: enum:call_status req def:'scheduled' @sales/am -- scheduled, completed, no_show, cancelled, rescheduled
notes: jsonb @sales/am -- Form fields for the kind (C1 and C2 forms in the blueprint 6.1, 6.2)
notes_complete: boolean gen @sys -- All required fields of the form filled
notes_submitted_at: timestamptz @sys -- For call logging compliance
decisions: text @sales/am -- What was agreed
next_action: text @sales/am -- Next step
next_follow_up_at: timestamptz @sales/am -- Next follow-up
""", when="Before and after every call", rls="Same as the opportunity or brand.")

T("growth_plans", "Sales", "The plan presented after C2: who prepared it, who presented it, what it proposes.", """
opportunity_id: uuid req fk:opportunities imp @am/sales -- Deal
version: int def:1 @sys -- Revisions
prepared_by: uuid fk:people imp @am/tl -- Author
presented_by: uuid fk:people imp @am/sales -- Presenter
presented_on: date imp @am -- Date presented
summary: text imp @am -- What was discussed
proposed_actions: text imp @am -- Actions proposed
file_url: text imp @am -- Plan file (Drive)
status: text def:'draft' @am -- draft, presented, accepted, revised
""", when="After C2", rls="Same as the opportunity. Founder and Business Head can list every plan.")

T("proposals", "Sales", "Proposal versions with their price and follow-up.", """
opportunity_id: uuid req fk:opportunities imp @am/sales -- Deal
version: int req def:1 @sys -- Version
status: enum:proposal_status req def:'drafting' @am/sales/bh -- Lifecycle
brief_sent_at: timestamptz @am -- Internal proposal brief sent to Team Leads (SLA)
prepared_by: uuid fk:people imp @am/sales -- Commercial owner
approver_id: uuid fk:people @sys -- Not used (Q-15: deal amounts are informed, not approved)
approved_at: timestamptz @sys -- Not used (Q-15: deal amounts are informed, not approved)
value: money imp @am/sales -- Total value (paise)
monthly_value: money imp @am/sales -- Monthly part (paise)
term_months: int imp @am/sales -- Term
services: text[] @am/sales -- Service codes this version prices (from the deal unless named)
below_billing_rule: boolean gen @sys -- True when under the per-category or per-deed minimum; empty while there is no price
file_url: text imp @am/sales -- Proposal file
sent_at: timestamptz @am/sales -- Sent to the client
valid_until: date imp @am/sales -- Validity
decision_due_on: date imp @am/sales -- Expected decision
follow_up_due_on: date @sys/am -- sent_at + 3 days, then moved by each follow-up
last_follow_up_at: timestamptz @sys -- From proposal_follow_ups
""", when="From growth plan to acceptance", rls="Same as the opportunity.")

T("proposal_follow_ups", "Sales", "Each chase of a sent proposal.", """
proposal_id: uuid req fk:proposals @am/sales -- Proposal
at: timestamptz req def:now() @am/sales -- When
channel: enum:contact_channel req @am/sales -- How
outcome: text req @am/sales -- What the client said
next_follow_up_on: date @am/sales -- Next chase
""", when="Every follow-up", rls="Same as the opportunity.")

T("onboarding_items", "Sales", "Client onboarding checklist (blueprint 6.3). Not applicable needs a reason.", """
brand_id: uuid req fk:brands @sys -- Brand
opportunity_id: uuid fk:opportunities @sys -- The deal this onboarding belongs to; a second deal of the brand has its own checklist
item_code: text req @sys -- signed_scope, commercials, contacts, goals, assets_access, owners_assigned, timeline, cadence, kickoff, final_review
label: text req @sys -- Checklist text
owner_id: uuid fk:people @am -- Who does it
due_on: date @am -- Due
status: enum:checklist_status req def:'pending' @am/tl -- pending, done, not_applicable
na_reason: text @am -- Required for not_applicable
done_by: uuid fk:people @sys -- Who closed it (done or not applicable); empty when the panel read it from the records
done_at: timestamptz @sys -- When
""", when="During onboarding", rls="Same as the brand.")

T("platform_access", "Sales", "Access to the client's accounts, one row per platform: partner or manager access only, never a password (G-07).", """
brand_id: uuid req fk:brands @sys/am -- Brand
platform: text req @sys/am -- meta_business, google_ads, google_analytics, search_console, youtube, linkedin
status: text req def:'not_requested' @am -- not_requested, request_sent, connected, not_needed
not_needed_reason: text @am -- Required for not_needed
requested_at: timestamptz @sys -- When the request was sent
requested_by: uuid fk:people @sys -- Who sent it
connected_at: timestamptz @sys -- When the access was confirmed
connected_by: uuid fk:people @sys -- Who confirmed it
""", when="During onboarding; when access is lost", rls="Same as the brand.")

# ---------------- Billing ----------------
T("invoices", "Billing", "Pro forma and monthly invoices. If Finance Invoice (in Kiganto CRM) issues them, this is a synced copy.", """
brand_id: uuid req fk:brands imp @finance/am -- Brand
contract_id: uuid fk:contracts imp @finance/am -- Contract
kind: enum:invoice_kind req imp @finance/am -- pro_forma, tax_invoice, credit_note
number: text uniq imp @finance/integ.crm -- Invoice number
period_month: date imp @finance/am -- Month billed (first day)
issued_on: date imp @finance/integ.crm -- Issue date
due_on: date imp @finance/integ.crm -- Due date
amount: money req imp @finance/integ.crm -- Before GST (paise)
gst: money imp @finance/integ.crm -- GST (paise)
total: money imp @finance/integ.crm -- With GST (paise)
status: enum:invoice_status req def:'not_sent' @am/finance/integ.crm -- not_sent, sent, paid...
sent_on: date @am/finance/integ.crm -- Sent to the client (alert if not by the 5th)
sent_by: uuid fk:people @sys -- Who marked it sent
paid_on: date @finance/integ.crm -- Fully paid
pdf_url: text @finance/integ.crm -- PDF
source: enum:invoice_source def:'panel' @sys -- panel or finance_invoice
external_id: text @integ.crm -- Id in Finance Invoice
""", nk="number", when="Monthly; at pro forma", rls="Founder, Business Head, Head of Sales, Finance, the brand's Account Manager.")

T("payments", "Billing", "Money received against an invoice. References only; never bank or card numbers.", """
invoice_id: uuid req fk:invoices imp @finance/integ.crm -- Invoice
amount: money req imp @finance/integ.crm -- Paise
received_on: date req imp @finance/integ.crm -- Date
method: enum:payment_method imp @finance -- How
reference: text imp @finance -- UTR or receipt number
tds: money imp @finance/integ.crm -- Tax the client withheld (TDS), in paise; counts towards settling the invoice, never as money received
cancelled_at: timestamptz @sys -- When it was cancelled; a cancelled payment counts nowhere
cancelled_by: uuid fk:people @sys -- Who cancelled it
cancel_reason: text @finance -- Why; writing it cancels the payment (payments are never deleted)
""", when="When money arrives", rls="Same as invoices.")

# ---------------- Work ----------------
T("projects", "Work", "Any piece of delivery larger than a task: a retainer, campaign, website, AI agent or shoot series.", """
code: text req uniq @sys -- PRJ-0001
brand_id: uuid fk:brands imp @tl/am -- Brand (null for internal work)
unit_id: uuid req fk:business_units imp @tl -- Unit
department_id: uuid fk:departments imp @tl -- Department
name: text req imp @tl -- Project name
kind: enum:project_kind req imp @tl -- What it is
owner_id: uuid req fk:people imp @tl -- Project owner
status: enum:project_status req def:'planning' @tl -- Lifecycle
health: enum:health def:'green' @tl -- Owner's call
health_reason: text @tl -- Required when amber or red
start_on: date imp @tl -- Start
target_end_on: date imp @tl -- Target end
next_milestone_id: uuid fk:milestones @sys -- Earliest open milestone
value: money imp @sales_head/am/bh/founder/finance -- Project value (paise)
approver_id: uuid fk:people @tl -- Internal approver of the proposal (AI and Tech)
waiting_since: timestamptz @sys -- Entered awaiting_approval; empty once approved or returned
approval_owner_ids: uuid[] @sys -- Everyone who has owned it since its approval was first asked for; they do not approve it (AI and Tech)
approval_asker_ids: uuid[] @sys -- Who asked for the running approval, or changed the owner or the approver while it waits; they do not approve it (AI and Tech)
approved_by: uuid fk:people @sys -- Who approved the proposal (AI and Tech)
approved_at: timestamptz @sys -- Approved; empties when the proposal changes or goes back to drafting (AI and Tech)
proposal_version: int req def:1 @sys -- Goes up when the name, kind, brand, value or scope changes: an approval is for the version the approver saw
needs_approval: boolean @sys -- True while its proposal has no approval, also after an earlier one was dropped, and through a hold or a cancellation; false once approved; empty when it never had a proposal (AI and Tech)
docs_complete: boolean def:false @tl -- Architecture, runbook, configuration, handover notes done (AI and Tech)
description: text imp @tl -- Scope summary
""", nk="code", when="When work is planned", rls="Brand visibility rules plus project_members; internal projects: unit and department.")

T("project_members", "Work", "People on a cross-department project.", """
project_id: uuid req fk:projects @tl -- Project
person_id: uuid req fk:people @tl -- Member
role: text @tl -- What they do
""", when="When staffing changes", rls="Same as the project.")

T("milestones", "Work", "Dated, accepted checkpoints of a project.", """
project_id: uuid req fk:projects imp @tl -- Project
name: text req imp @tl -- Milestone
due_on: date req imp @tl -- Due
status: enum:milestone_status req def:'planned' @tl/emp -- Lifecycle
acceptance_criteria: text imp @tl -- How it is accepted
accepted_by: uuid fk:people @tl/am -- Reviewer or client proxy
accepted_at: timestamptz @sys -- When accepted
accept_barred_ids: uuid[] @sys -- Who handed it in, or owned the project then or since; they do not accept it
""", when="At planning; on acceptance", rls="Same as the project.")

T("tasks", "Work", "The operating backbone (blueprint section 5). Every change is logged in task_events.", """
key: text req uniq @sys -- KG-1042
title: text req imp @tl/am/founder/bh/emp -- Clear action
description: text imp @tl/am -- Expected outcome
acceptance_criteria: text imp @tl -- How it will be checked
brand_id: uuid fk:brands imp @tl/am -- Brand
project_id: uuid fk:projects imp @tl -- Project
milestone_id: uuid fk:milestones @tl -- Milestone
sow_item_id: uuid fk:sow_items @tl/am -- SOW line it delivers
unit_id: uuid fk:business_units @sys -- From department
department_id: uuid req fk:departments imp @tl -- Where the work belongs
assigned_by: uuid req fk:people @sys -- Creator or delegator
assignee_id: uuid req fk:people imp @tl/am/founder/bh -- Owner of completion
reviewer_id: uuid fk:people imp @tl -- Who accepts or returns it
priority: enum:priority req def:'normal' imp @tl -- Urgency
effort: enum:effort req def:'s' imp @tl -- Weight for KPIs and load
status: enum:task_status req def:'assigned' @emp/tl -- Workflow state
due_at: timestamptz req imp @tl -- Agreed deadline
acknowledged_at: timestamptz @sys -- Owner accepted
started_at: timestamptz @sys -- Work started
submitted_at: timestamptz @sys -- Submitted for review
reviewed_at: timestamptz @sys -- First review decision
approved_at: timestamptz @sys -- Approved
closed_at: timestamptz @sys -- Closed
first_pass: boolean gen @sys -- Approved without changes requested
deliverable_url: text @emp -- Evidence link (http or https address only)
blocked_reason: text @emp -- Required when blocked
blocked_needed_from: uuid fk:people @emp -- Who can unblock
cancelled_reason: text @tl -- Required when cancelled
source: enum:task_source def:'manual' @sys -- Where it came from
source_ref: uuid @sys -- Thread, alert, decision or template id
meet_url: text imp @tl/emp -- Google Meet link when a call is part of it
template_id: uuid fk:task_templates @sys -- Template used
""", nk="key", when="As work changes", rls="Assignee, reviewer, assigner; department Team Lead; managers up the line; Founder and Business Head; brand members see brand tasks.")

T("task_events", "Work", "Task history: previous value, new value, who and when.", """
task_id: uuid req fk:tasks @sys -- Task
actor_id: uuid fk:people @sys -- Who
kind: text req @sys -- status, assignee, due_at, priority, reviewer, comment_link
from_value: text @sys -- Before
to_value: text @sys -- After
at: timestamptz req def:now() @sys -- When
note: text @emp/tl -- Reason when required (blocked, changes requested, cancelled)
""", when="Automatic", rls="Same as the task.")

T("task_templates", "Work", "Reusable checklists and recurring work (monthly SEO report, onboarding, campaign launch).", """
name: text req imp @tl -- Template name
department_id: uuid fk:departments imp @tl -- Department
service_id: uuid fk:services imp @tl -- Service
items: jsonb req imp @tl -- [{title, effort, offset_days, reviewer_role}]
recurrence: text imp @tl -- RRULE, e.g. FREQ=MONTHLY;BYMONTHDAY=25
gives_to: enum:recurring_receiver req def:'lead' imp @tl -- Who gets the tasks: lead, person, role or brand_managers
person_id: uuid fk:people imp @tl -- With person: who; somebody of the department when there is one
for_role: enum:app_role imp @tl -- With role: everybody who has it, in the department when there is one
brand_id: uuid fk:brands imp @tl -- Client the tasks are for; one the writer may use
instructions: text imp @tl -- What to do; every task it makes gets a copy
due_time: time imp @tl -- Time of day the tasks are due, in India; empty is the end of the working day
starts_on: date imp @tl -- First day; nothing is made for a day before it
active: boolean def:true @tl -- On or off
""", when="When a routine changes", rls="Department reads; Team Lead writes.")

T("blockers", "Work", "Blocker register: owner, impact, next action, review date.", """
task_id: uuid fk:tasks @emp/tl -- Task (optional)
project_id: uuid fk:projects @tl -- Project (optional)
brand_id: uuid fk:brands @emp/tl -- Brand
raised_by: uuid fk:people @sys -- Who raised it
owner_id: uuid fk:people @tl -- Who resolves it
impact: text @emp/tl -- What it stops
needed_from_id: uuid fk:people @emp -- Person or team needed
required_by: date @emp/tl -- Needed by
next_action: text @tl -- Next step
review_on: date @tl -- Next review
severity: enum:severity def:'medium' @tl -- Severity
status: enum:blocker_status def:'open' @tl -- open, resolved
resolved_at: timestamptz @sys -- When
""", when="When work stops", rls="Same as the task or project.")

T("handoffs", "Work", "Cross-department handoffs (e.g. Ads asks Studio for creatives).", """
from_department_id: uuid req fk:departments @tl/emp -- Asking department
to_department_id: uuid req fk:departments @tl/emp -- Receiving department
task_id: uuid fk:tasks @sys -- Task created for the receiver
brand_id: uuid fk:brands @tl/emp -- Brand
requested_by: uuid fk:people @sys -- Who asked
due_on: date req @tl/emp -- Agreed date
status: enum:handoff_status def:'requested' @tl -- requested, accepted, declined, done
accepted_by: uuid fk:people @tl -- Receiving Team Lead
accepted_at: timestamptz @sys -- When accepted
notes_complete: boolean def:false @emp -- Handed over with notes, links and next action
decline_reason: text @tl -- Why the receiving side declined; required when declined (docs/02 F9)
studio_item_id: uuid fk:studio_items @tl/emp -- Studio item handed over (from Studio only; same brand, delivered with its files; docs/02 F13)
ad_creative_id: uuid fk:ad_creatives @tl/emp -- Running ad that Studio is asked to replace (to Studio only; an ad of the same brand; docs/02 F9)
not_needed: boolean req def:false @sys -- Declined because nobody needs it any more, said by the side that asked; not counted as accepted or not (BH-03, DMH-03, OPS-02)
""", when="When work crosses departments", rls="Both departments, their managers, Operations Head, Founder, Business Head.")

T("reviews", "Work", "Every review decision on a task, content item, studio item, milestone or creator post. Feeds first-pass quality.", """
record_type: text req @sys -- task, content_item, studio_item, milestone, campaign_creator, ad_creative
record_id: uuid req @sys -- Id
round: int req def:1 @sys -- 1 = first review
reviewer_id: uuid req fk:people @tl/am -- Reviewer
decision: enum:review_decision req @tl/am -- approved, changes_requested, rejected
score: int @tl -- Optional 1-5 quality score
note: text @tl/am -- Required for changes_requested
decided_at: timestamptz req def:now() @sys -- When
submitted_at: timestamptz @sys -- When it was submitted (turnaround)
kind: text req def:'internal' @sys -- internal, or client (the client's answer to a studio item or a post, written down for them)
files_url: text @sys -- The final files link a studio approval was given for; it must be the item's link at that moment
content_version: int @sys -- The version of the post a content review was given for; it must be the post's version at that moment
""", when="Every review", rls="Same as the reviewed record.")

T("daily_updates", "Work", "Five-field end-of-day update (blueprint 5.4). Missing shows as missing, never as no work.", """
person_id: uuid req fk:people @emp -- Author
work_date: date req @emp -- The day (IST)
completed: text @emp -- Completed today, with links
in_progress: text @emp -- In progress and next milestone
pending: text @emp -- What remains
blocker: text @emp -- Issue, impact, who is needed, by when
no_blocker: boolean def:false @emp -- Ticked when there is none
next_step: text @emp -- Tomorrow
dept_fields: jsonb @emp -- Department fields (blueprint section 7)
submitted_at: timestamptz @sys -- When submitted
is_late: boolean gen @sys -- After the cut-off (settings: 18:30)
""", when="Daily before the cut-off", rls="Author, their Team Lead and managers up the line, Founder, Business Head. HR sees only submitted or missing.")

T("daily_update_items", "Work", "Optional links from a daily update to tasks and brands, with hours (feeds brand effort and profitability).", """
daily_update_id: uuid req fk:daily_updates @emp -- Update
task_id: uuid fk:tasks @emp -- Task
brand_id: uuid fk:brands @emp -- Brand
hours: numeric(4,2) @emp -- Hours on it (optional)
removed_at: timestamptz @sys -- When the author took the line off (kept, never deleted); it counts nowhere and no page shows it
""", when="Daily", rls="Same as the daily update. The brand's Account Manager, the Founder and the Business Head read the lines of a brand (task, hours, never the update's text) through public.brand_work_lines (P1-T26).")

T("department_summaries", "Work", "Team Lead's weekly summary (blueprint 5.5, 12).", """
department_id: uuid req fk:departments @tl -- Department
week_start: date req @tl -- Monday
submitted_by: uuid fk:people @sys -- Team Lead
milestones: text @tl -- Milestones done and due
deliverables: text @tl -- Delivered and pending
client_issues: text @tl -- Client risks
blockers: text @tl -- Open blockers
next_priorities: text @tl -- Next week
decisions_needed: text @tl -- For Business Head or Founder
submitted_at: timestamptz @sys -- When
is_late: boolean gen @sys -- After Monday 11:00 (settings)
""", when="Weekly", rls="Department, Operations Head, Digital Marketing Head (Agency), Business Head, Founder.")

T("meetings", "Work", "Every meeting with time, people and a Meet link; synced with Google Calendar.", """
kind: enum:meeting_kind req @sys/am/tl -- client_call, internal, shoot, interview, review
title: text req @am/tl/emp -- Title
starts_at: timestamptz req @am/tl/emp -- Start
ends_at: timestamptz req @am/tl/emp -- End
organizer_id: uuid fk:people @sys -- Organiser
brand_id: uuid fk:brands @am/tl -- Brand
opportunity_id: uuid fk:opportunities @am -- Deal
project_id: uuid fk:projects @tl -- Project
location: text @tl -- Room or shoot location
meet_url: text @sys/integ.calendar -- Google Meet link
gcal_event_id: text @integ.calendar -- Calendar event id
agenda: text @am/tl -- Agenda
outcome: text @am/tl -- Outcome
status: text def:'scheduled' @am/tl -- scheduled, done, cancelled
conflict_reason: text @am/tl/emp -- Why it was saved although a required person was busy
gcal_synced_at: timestamptz @integ.calendar -- When the calendar event last matched this meeting; empty while a change waits
gcal_error: text @integ.calendar -- Why Google Calendar refused it (a short code)
""", when="When booked", rls="Participants; organiser; Head of Sales for client calls; managers of participants; Founder, Business Head.")

T("meeting_participants", "Work", "Who is in a meeting (for conflicts).", """
meeting_id: uuid req fk:meetings @sys -- Meeting
person_id: uuid fk:people @am/tl/integ.calendar -- Internal person
external_email: citext pii @am/integ.calendar -- Client or candidate
response: enum:rsvp def:'needs_action' @integ.calendar -- RSVP
required: boolean def:true @am/tl -- Required attendee
removed_at: timestamptz @sys -- When they were taken off the meeting (kept, never deleted)
gcal_response: enum:rsvp @integ.calendar -- The last answer seen in Google Calendar; the newer of the two answers wins
""", when="When booked", rls="Same as the meeting.")

T("calendar_busy", "Work", "Busy times read from people's Google Calendars, for conflicts: the time only, never the title or the guests.", """
person_id: uuid req fk:people @integ.calendar -- Whose calendar
gcal_event_id: text req @integ.calendar -- Calendar event id
starts_at: timestamptz req @integ.calendar -- Busy from
ends_at: timestamptz req @integ.calendar -- Busy until
cleared_at: timestamptz @integ.calendar -- When it left their calendar (kept, never deleted)
""", when="Calendar sync, every 15 min", rls="The person. Others only learn that they are busy, through the conflict check. Only the sync writes.")

# ---------------- Agency: performance ads ----------------
T("ad_accounts", "Performance ads", "Each brand's Meta ad account and Google Ads customer, connected through partner or manager access.", """
brand_id: uuid req fk:brands imp @tl/dmh/emp -- Brand
platform: enum:ad_platform req imp @tl/dmh/emp -- meta or google
external_id: text req imp @tl/dmh/emp -- The account number, digits only: no act_, no dashes
name: text @integ.meta/integ.google_ads -- Account name
currency: text def:'INR' @tl/dmh/emp/integ.meta/integ.google_ads -- Account currency: entered with the account, then as the platform says
time_zone: text def:'Asia/Kolkata' @tl/dmh/emp/integ.meta/integ.google_ads -- The account's time zone at the platform: its days begin and end there. Entered with the account, then as the platform says
connection_status: enum:connection_status def:'request_sent' @sys/integ.meta/integ.google_ads -- Health of the link
objective: enum:ad_objective imp @tl/dmh -- Main objective
daily_cap: money imp @tl/dmh -- Daily spend cap (paise); alerts at 85% and 100%
monthly_budget: money imp @tl/dmh -- Approved monthly budget (paise); empty: the platform's share of the brand's approved budget plan, when the brand has one account there
roas_floor: numeric(6,2) imp @tl/dmh -- Alert when ROAS is under it (default 2.0)
cpl_target: money imp @tl/dmh -- Target cost per lead (paise)
cpa_target: money imp @tl/dmh -- Target cost per acquisition (paise)
owner_id: uuid fk:people imp @tl/dmh -- Ads executive on it
last_synced_at: timestamptz @sys -- Freshness
last_error: text @sys -- Last sync error
history_read_at: timestamptz @sys -- When the first nightly read, which goes back 35 days, was finished; empty: the next one goes back as far
archived_at: timestamptz @sys -- When the account was archived (kept, never deleted, with its figures). It is not read any more and raises no alerts
archived_by: uuid fk:people @sys -- Who archived it
""", when="At onboarding; caps when budgets change", rls="Brand visibility; Performance Ads department; Digital Marketing Head.")

T("ad_campaigns", "Performance ads", "Campaigns from the platforms plus planned launch dates.", """
ad_account_id: uuid req fk:ad_accounts @integ.meta/integ.google_ads -- Account
external_id: text req @integ.meta/integ.google_ads -- Campaign id
name: text @integ.meta/integ.google_ads -- Name
status: text @integ.meta/integ.google_ads -- Platform status
objective: text @integ.meta/integ.google_ads -- Platform objective
daily_budget: money @integ.meta/integ.google_ads -- Paise
planned_launch_on: date @tl/emp -- From the launch plan (launch adherence)
launched_on: date @integ.meta/integ.google_ads -- First delivery day
priority: boolean def:false @tl -- Priority campaign for tracking checks
""", when="Hourly sync; launch plan by hand", rls="Same as the ad account.")

T("ad_metrics_daily", "Performance ads", "Daily metrics per account and campaign. Ratios are always sum over sum.", """
id: bigint pk def:generated @sys -- Sequence
ad_account_id: uuid req fk:ad_accounts @integ.meta/integ.google_ads -- Account
campaign_id: uuid fk:ad_campaigns @integ.meta/integ.google_ads -- Campaign (null = account total)
date: date req @integ.meta/integ.google_ads -- Day in the account time zone
spend: money def:0 @integ.meta/integ.google_ads -- Paise
impressions: bigint def:0 @integ.meta/integ.google_ads -- Impressions
clicks: bigint def:0 @integ.meta/integ.google_ads -- Clicks
results: numeric def:0 @integ.meta/integ.google_ads -- Objective results
leads: numeric def:0 @integ.meta/integ.google_ads -- Platform leads
qualified_leads: numeric @integ.crm -- Leads marked qualified in the client's CRM, when available
purchases: numeric def:0 @integ.meta/integ.google_ads -- Purchases
revenue: money def:0 @integ.meta/integ.google_ads -- Attributed revenue (paise)
frequency: numeric(6,2) @integ.meta -- Meta frequency
search_impression_share: numeric(5,4) @integ.google_ads -- Google Search: share of the possible impressions, 0 to 1 (0.0999: under 10%). Shown per day, never averaged
synced_at: timestamptz @sys -- When pulled
""", bare=True, when="Hourly for today; every night the last 7 days again (Meta) or 31 (Google)", rls="Same as the ad account.")

T("ad_spend_intraday", "Performance ads", "Today's spend snapshots for cap alerts.", """
ad_account_id: uuid req fk:ad_accounts @integ.meta/integ.google_ads -- Account
captured_at: timestamptz req @sys -- Snapshot time
spend_today: money req @integ.meta/integ.google_ads -- Spend so far today (paise)
""", bare=True, when="Hourly", rls="Same as the ad account.")

T("ad_creatives", "Performance ads", "Running ads with format and results, linked to the Studio asset that made them.", """
ad_account_id: uuid req fk:ad_accounts @integ.meta/integ.google_ads -- Account
external_ad_id: text req @integ.meta/integ.google_ads -- Ad id
name: text @integ.meta/integ.google_ads -- Ad name
format: enum:creative_format @integ.meta/integ.google_ads -- Format
thumbnail_url: text @integ.meta -- Preview
studio_item_id: uuid fk:studio_items @emp/tl -- Studio asset that produced it
status: text @integ.meta/integ.google_ads -- active, paused
spend_28d: money @sys -- Last 28 days (paise)
results_28d: numeric @sys -- Last 28 days
ctr_28d: numeric(6,3) @sys -- Last 28 days
frequency_7d: numeric(6,2) @sys -- Last 7 days
ctr_change_pct: numeric(6,2) @sys -- This week vs last
fatigued: boolean gen @sys -- frequency_7d > 3.5 and ctr_change_pct < -30 (settings)
""", when="Daily", rls="Same as the ad account; Studio sees creatives of brands it serves.")

T("ad_change_log", "Performance ads", "Optimisation evidence: what was changed, why, and what happened.", """
ad_account_id: uuid req fk:ad_accounts @emp/tl -- Account
campaign_id: uuid fk:ad_campaigns @emp/tl -- Campaign
changed_by: uuid fk:people @sys -- Who
change: text req @emp/tl -- What changed
reason: text req @emp/tl -- Why
expected_effect: text @emp/tl -- What it should do, and by when
result: text @emp/tl -- Result after 3-7 days
at: timestamptz req def:now() @sys -- When
""", when="Every optimisation", rls="Same as the ad account.")

T("tracking_checks", "Performance ads", "Weekly tracking QA for priority campaigns.", """
ad_account_id: uuid req fk:ad_accounts @emp/tl -- Account
checked_on: date req @emp/tl -- Date
checked_by: uuid fk:people @sys -- Who
pixel_ok: boolean @emp/tl -- Pixel or tag firing
capi_ok: boolean @emp/tl -- Conversions API / enhanced conversions working
events_ok: boolean @emp/tl -- Priority events verified
notes: text @emp/tl -- What was fixed
""", when="Weekly", rls="Same as the ad account.")

# ---------------- Agency: social ----------------
T("social_accounts", "Social media", "Each brand's social profiles.", """
brand_id: uuid req fk:brands imp @tl/admin -- Brand
platform: enum:social_platform req imp @tl/admin -- Platform
handle: text req imp @tl/admin -- @handle or channel
external_id: text @integ.meta/integ.youtube/integ.linkedin -- Platform id, found by the sync from the handle
connection_status: enum:connection_status def:'request_sent' @sys -- Link health
posts_per_month_target: int imp @tl -- Planned posts a month (from SOW)
owner_id: uuid fk:people imp @tl -- Social executive
last_synced_at: timestamptz @sys -- Freshness
last_error: text @sys -- Last sync error
""", when="At onboarding", rls="Brand visibility; Social Media department.")

T("social_metrics_daily", "Social media", "Daily profile metrics; baselines are trailing 90-day medians.", """
social_account_id: uuid req fk:social_accounts @integ.meta/integ.youtube/integ.linkedin -- Account
date: date req @integ.meta/integ.youtube/integ.linkedin -- Day, as the platform counts days (Meta and YouTube: Pacific time; LinkedIn: UTC)
followers: bigint @integ.meta/integ.youtube/integ.linkedin -- Followers
reach: bigint @integ.meta/integ.youtube/integ.linkedin -- Accounts reached
impressions: bigint @integ.meta/integ.youtube/integ.linkedin -- Impressions or views
engagements: bigint @integ.meta/integ.youtube/integ.linkedin -- Likes, comments, shares, saves
saves: bigint @integ.meta -- Saves
shares: bigint @integ.meta/integ.linkedin -- Shares
link_clicks: bigint @integ.meta/integ.linkedin -- Clicks
""", bare=True, when="Daily 02:00", rls="Same as the social account.")

T("content_items", "Social media", "Content calendar: every post, reel, story, blog page; QC before publishing.", """
brand_id: uuid req fk:brands imp @emp/tl -- Brand
social_account_id: uuid fk:social_accounts imp @emp/tl -- Where it goes
format: enum:content_format req imp @emp/tl -- Format
title: text req imp @emp/tl -- Working title
caption: text imp @emp -- Copy
planned_publish_at: timestamptz req imp @emp/tl -- Planned date and time
status: enum:content_status req def:'idea' @emp/tl/am -- Lifecycle
owner_id: uuid req fk:people imp @tl -- Social executive
designer_id: uuid fk:people imp @tl -- Designer or editor
studio_item_id: uuid fk:studio_items @emp -- Studio asset used
sow_item_id: uuid fk:sow_items @emp/tl -- SOW line it delivers
qc_checklist: jsonb @tl -- The answered QC checklist, stored with the pass: {template_id, name, version, items: [{code, question, required, answer}]}
qc_passed_by: uuid fk:people @tl -- QC reviewer (never someone who worked on the post)
qc_passed_at: timestamptz @sys -- When QC passed (required before scheduling; empty again when the post changes)
client_approved_at: timestamptz @am -- Client approval
published_at: timestamptz @integ.meta/emp -- Actually published
published_url: text @integ.meta/emp -- Live link
publish_correct: boolean def:true @tl -- False if wrong copy, asset, tag or time went out
reach: bigint @integ.meta/integ.linkedin -- Post reach
engagements: bigint @integ.meta/integ.youtube/integ.linkedin -- Post engagements
asset_url: text @emp/tl -- Final creative (https link), when it is not a Studio item
content_version: int req def:1 @sys -- Goes up when what goes out changes (format, caption, account, creative); QC and reviews are for one version
worker_ids: uuid[] @sys -- Everyone who owned or designed it in production or changed what goes out; they do not pass its QC
qc_late_reason: text @tl -- Why QC was recorded after the post was scheduled or went out
views: bigint @integ.meta/integ.youtube/integ.linkedin -- Post views
external_post_id: text @integ.meta/integ.youtube/integ.linkedin -- The platform's id of the post, found by the sync from its link
""", when="Planning weekly; status daily", rls="Brand visibility; Social Media department; Studio for linked items.")

T("qc_templates", "Social media", "The Kiganto QC checklist and editing SOP as checklists.", """
name: text req imp @tl -- Checklist name
applies_to: text req imp @tl -- content_item, ad_creative, studio_item
items: jsonb req imp @tl -- [{code, question, required}]
active: boolean def:true @tl -- In use
""", when="When the SOP changes", rls="Everyone reads; Team Leads write.")

# ---------------- Agency: SEO ----------------
T("seo_sites", "SEO", "Client websites tracked by SEO.", """
brand_id: uuid req fk:brands imp @tl -- Brand
domain: text req imp @tl -- example.com; its Google properties are on one site only
gsc_property: text imp @tl/admin -- Search Console property of this website: sc-domain:example.com or https://www.example.com/
ga4_property_id: text imp @tl/admin -- GA4 property id, the number
owner_id: uuid fk:people imp @tl -- SEO executive
connection_status: enum:connection_status def:'request_sent' @sys -- Both sources together: connected once each entered one was read, access_removed when one no longer lets us in
gsc_synced_at: timestamptz @sys -- Search Console was read up to this time; empty until the first read of this property
gsc_error: text @sys -- Last Search Console error, a short code
ga4_synced_at: timestamptz @sys -- Google Analytics was read up to this time; empty until the first read of this property
ga4_error: text @sys -- Last Google Analytics error, a short code
""", when="At onboarding", rls="Brand visibility; SEO department.")

T("seo_metrics_daily", "SEO", "Organic clicks, impressions, position, sessions and conversions.", """
site_id: uuid req fk:seo_sites @integ.gsc/integ.ga4 -- Site
date: date req @integ.gsc/integ.ga4 -- Day
clicks: bigint @integ.gsc -- Organic clicks
impressions: bigint @integ.gsc -- Impressions
avg_position: numeric(6,2) @integ.gsc -- Average position
organic_sessions: bigint @integ.ga4 -- Organic sessions
organic_conversions: numeric @integ.ga4 -- Organic key events
""", bare=True, when="Daily 02:00 (Search Console lags about 2 days)", rls="Same as the site.")

T("seo_keywords", "SEO", "Target keywords and positions.", """
site_id: uuid req fk:seo_sites imp @emp/tl -- Site
keyword: text req imp @emp/tl -- Keyword
target_position: int req def:10 imp @tl -- Visible when at or above this
current_position: numeric(6,2) @integ.gsc/emp -- Latest position (1 is the best): the average of 7 days from Search Console; empty when it was not found lately; typed only on a site without it
url: text imp @emp -- Target page
priority: boolean def:false imp @tl -- Priority keyword
active: boolean req def:true @tl -- Tracked; a keyword is taken off the list, never deleted
last_checked_on: date @sys -- The last day the position is for, or was for when it is empty now
""", when="Monthly list; positions daily", rls="Same as the site.")

T("seo_issues", "SEO", "Technical issues agreed and fixed.", """
site_id: uuid req fk:seo_sites @emp/tl -- Site
title: text req @emp/tl -- Issue
severity: enum:severity def:'medium' @tl -- Severity
priority: boolean def:false @tl -- Agreed priority for the month
agreed_for_month: date @tl -- Month it was agreed (first day)
status: enum:seo_issue_status def:'open' @emp/tl -- Lifecycle
owner_id: uuid fk:people @tl -- Who fixes it
due_on: date @tl -- Fix by
found_on: date @emp -- Found
fixed_on: date @emp -- Fixed; only while the status is fixed
""", when="Audit monthly; fixes as done", rls="Same as the site.")

# ---------------- Agency: influencer ----------------
T("creators", "Influencers", "Creator database across 28 sectors.", """
name: text req imp @emp/tl -- Creator name
handle: text req imp @emp/tl -- @handle
platform: enum:social_platform req imp @emp/tl -- Main platform
profile_url: text imp @emp/tl -- Profile link (https)
sector_id: uuid req fk:sectors imp @emp/tl -- One of the 28 sectors
categories: text[] imp @emp/tl -- Niche tags
city: text imp @emp/tl -- City
followers: bigint imp @emp/tl -- Followers
avg_views: bigint imp @emp/tl -- Average views
engagement_rate: numeric(5,2) imp @emp/tl -- Percent
rate_card: jsonb imp @emp/tl -- {"reel": paise, "story": paise}
contact_email: citext pii imp @emp/tl -- Contact
contact_phone: text pii imp @emp/tl -- Contact
manager_name: text imp @emp/tl -- Agent or manager
internal_score: numeric(3,1) @tl -- 1-5 after each campaign
status: text def:'active' @tl -- active, do_not_use
last_outreach_at: timestamptz @sys -- Latest outreach
""", when="Continuously", rls="Influencer department, Digital Marketing Head, Founder, Business Head. Contact fields: Influencer department only.")

T("creator_outreach", "Influencers", "Outreach log for the response-rate KPI.", """
creator_id: uuid req fk:creators @emp -- Creator
brand_id: uuid fk:brands @emp -- Brand
campaign_id: uuid fk:influencer_campaigns @emp -- Campaign
by_id: uuid fk:people @sys -- Who contacted
at: timestamptz req def:now() @sys -- When it was logged
channel: enum:contact_channel @emp -- How
responded: boolean def:false @emp -- Replied
responded_at: timestamptz @emp -- When
outcome: text @emp -- Result; closes the contact
follow_up_on: date @emp -- When to contact again; empty once there is an outcome
""", when="Every outreach", rls="Influencer department.")

T("influencer_campaigns", "Influencers", "A brand's creator campaign.", """
brand_id: uuid req fk:brands @tl -- Brand
name: text req @tl -- Campaign
objective: text @tl -- Reach, sales, leads, event
budget: money @tl -- Paise
start_on: date @tl -- Start
end_on: date @tl -- End
owner_id: uuid fk:people @tl -- Owner
status: text def:'planning' @tl -- planning, live, done, cancelled
""", when="Per campaign", rls="Brand visibility; Influencer department.")

T("campaign_creators", "Influencers", "Creators in a campaign, from shortlist to paid, with rights.", """
campaign_id: uuid req fk:influencer_campaigns @emp/tl -- Campaign
creator_id: uuid req fk:creators @emp/tl -- Creator
status: enum:creator_status req def:'shortlisted' @emp/tl/am -- Pipeline
fee: money @tl -- Agreed fee (paise)
deliverables: text @emp/tl -- What they post
due_on: date @emp/tl -- Content due
received_on: date @emp -- Content received
live_url: text @emp -- Live post (https link)
disclosure_ok: boolean @tl -- Ad disclosure present
approved: boolean @tl -- Approved against brief
usage_rights_until: date @emp/tl -- Rights expiry
rights_doc_url: text @emp/tl -- Signed agreement (https link)
reach: bigint @emp/integ.meta -- Reach
engagements: bigint @emp/integ.meta -- Engagements
clicks: bigint @emp -- Clicks
leads: numeric @emp -- Leads or sales
""", when="Per campaign", rls="Same as the campaign.")

# ---------------- Studio ----------------
T("studio_items", "Studio", "Every production item: shoot, photo, video, edit, design, UGC, AI creative.", """
brand_id: uuid req fk:brands imp @tl/emp -- Brand
category_id: uuid fk:studio_categories imp @tl -- One of the Studio categories
type: enum:studio_type req imp @tl -- What it is
title: text req imp @tl/emp -- Item
stage: enum:studio_stage req def:'brief' @emp/tl -- Production stage
owner_id: uuid req fk:people imp @tl -- Owner
sow_item_id: uuid fk:sow_items @tl -- SOW line it delivers
brief_ready: boolean def:false @emp/tl -- Brief, shot list, product and resources ready
brief_ready_at: timestamptz @sys -- When
shot_list_url: text @emp -- Brief or shot list (https link)
shoot_date: date imp @tl -- Shoot date
location: text @tl -- Location
due_on: date req imp @tl -- Delivery due
delivered_on: date @emp -- Delivered
asset_url: text @emp -- Final files (Drive, https link)
handover_ok: boolean @tl -- Files named, organised and shared
rework: boolean def:false @tl -- Needed rework from internal error
rework_reason: text @tl -- Why
updated_by_name: text gen @sys -- Last person who updated (shown on the board)
worker_ids: uuid[] @sys -- Everyone who owned it since production first started or put in final files; they do not review it or check its handover
handover_files_url: text @sys -- The files link the Team Lead saw when they checked it; it must be the item's link at that moment
approved_by_id: uuid fk:people @sys -- Who approved the current work in internal review; empty again when it goes back or its files change
client_approved_at: timestamptz @sys -- When the client's approval of the current work was recorded; empty again when it goes back or its files change
""", when="Daily as production moves", rls="Brand visibility; Studio department; Operations Head.")

# ---------------- AI and Tech ----------------
T("defects", "AI and Tech", "Bugs and defects with severity and age.", """
project_id: uuid req fk:projects @emp/tl -- Project
title: text req @emp/tl -- Defect
severity: enum:severity req @tl -- Severity
status: text def:'open' @emp/tl -- open, fixed, closed
owner_id: uuid fk:people @tl -- Fixer
reported_on: date req @emp/tl/am -- Reported
due_on: date @sys -- reported_on + SLA by severity (settings.defect_sla_hours, working hours)
resolved_on: date @emp -- Fixed
""", when="As found", rls="Same as the project.")

T("releases", "AI and Tech", "Deployments, for release success and change failure rate.", """
project_id: uuid req fk:projects @emp/tl -- Project
version: text req @emp/tl -- Version
released_at: timestamptz req @emp/tl -- When
rolled_back: boolean def:false @tl -- Rolled back
caused_incident: boolean def:false @sys -- Caused a production incident: true while an incident names this release
notes: text @emp -- What shipped
""", when="Every release", rls="Same as the project.")

T("incidents", "AI and Tech", "Production incidents with time to restore.", """
project_id: uuid req fk:projects @emp/tl -- Project
severity: enum:severity req @tl -- Severity
started_at: timestamptz req @emp/tl -- Started
restored_at: timestamptz @emp/tl -- Restored
cause: text @tl -- Root cause
release_id: uuid fk:releases @tl -- Release that caused it
""", when="When it happens", rls="Same as the project.")

T("evaluations", "AI and Tech", "AI evaluation runs against a defined test set.", """
project_id: uuid req fk:projects @emp/tl -- Project
release_id: uuid fk:releases @emp -- Release
metric: text req @tl -- accuracy, groundedness, task_success...
value: numeric req @emp -- Result
target: numeric @tl -- Target
run_at: timestamptz req def:now() @emp -- When
""", when="Per release", rls="Same as the project.")

# ---------------- Insight and planning ----------------
T("competitors", "Insight", "A brand's competitors.", """
brand_id: uuid req fk:brands imp @am/tl -- Brand
name: text req imp @am/tl -- Competitor. A brand has each one once while it is not archived, compared as brand names are
website: text imp @am/tl -- Website
meta_page_id: text imp @am/tl -- For Meta Ad Library
google_advertiser_id: text imp @am/tl -- For Google Ads Transparency Center
notes: text imp @am/tl -- Notes
archived_at: timestamptz @sys -- When the competitor was archived (kept, never deleted, with its snapshots). It gets no new snapshots
archived_by: uuid fk:people @sys -- Who archived it
""", when="At onboarding; quarterly", rls="Brand visibility.")

T("competitor_snapshots", "Insight", "Weekly snapshot of what each competitor runs.", """
competitor_id: uuid req fk:competitors @integ.adlibrary/emp -- Competitor
captured_on: date req @sys -- Monday of the week counted, one row per competitor and week
active_ads_meta: int @integ.adlibrary/emp -- Active Meta ads; empty means not counted, 0 means none
active_ads_google: int @integ.adlibrary/emp -- Active Google ads; empty means not counted, 0 means none
main_formats: text[] @emp -- Formats seen
channels: text[] @emp -- Channels used
posts_per_week: numeric @emp -- Organic cadence
differentiators: text @emp/tl -- What they do differently
""", when="Weekly (Monday 06:00) or on demand", rls="Brand visibility.")

T("recommendations", "Insight", "Recommendations to the brand, tracked to done.", """
brand_id: uuid req fk:brands @am/tl -- Brand
text: text req @am/tl -- Recommendation
source: text @am/tl -- competitor, performance, client, other
status: text def:'open' @am/tl -- open, accepted, done, rejected
""", when="As found", rls="Brand visibility.")

T("budget_plans", "Insight", "Channel split of a client's ad budget, each share with a reason.", """
brand_id: uuid req fk:brands @am/tl -- Brand
month: date req @am/tl -- Month (first day)
total: money req @am/tl -- Paise
splits: jsonb req @am/tl -- [{channel, share_pct, amount_paise, reason}] summing to 100; the database works out amount_paise
status: text def:'draft' @am/tl/dmh -- draft, approved. A change of the plan makes it a draft again
approved_by: uuid fk:people @dmh/am -- Approver
approved_at: timestamptz @sys -- When it was approved
""", when="Monthly or on budget change", rls="Brand visibility.")

T("client_reports", "Insight", "Every report due to a client and when it was sent.", """
brand_id: uuid req fk:brands @sys -- Brand
kind: enum:report_kind req @sys -- daily, weekly, monthly
service_code: text @sys -- ads, social, seo or all
period_start: date req @sys -- From
period_end: date req @sys -- To
due_at: timestamptz req @sys -- Due (daily: 10:30 IST)
sent_at: timestamptz @sys/am -- Sent
channel: text @sys -- email, whatsapp: how it reached the client
file_url: text @sys -- Report file. Not used: the whole report is in the email
summary: text @am/tl -- Interpretation and actions (monthly). Written while the report is a draft
status: text req def:'draft' @sys/am/dmh -- Daily: waiting (for the numbers), sending, sent or not_sent. Monthly: draft, approved (numbers and text fixed), sending, sent or not_sent. Only functions change it
status_note: text @sys -- Why it waits or was not sent, a short code (meta_late, meta_lost, zone_unknown, build_failed, no_contact, sending_off, no_answer, failed)
data: jsonb @sys -- The numbers as the client reads them. Fixed when the report is approved (monthly) or goes out (daily)
data_at: timestamptz @sys -- When the numbers were put together
approved_by: uuid fk:people @sys -- Who approved the monthly report
approved_at: timestamptz @sys -- When it was approved
revision: int req def:1 @sys -- Goes up when a sent report is corrected
""", when="Daily job; monthly by the Account Manager", rls="Brand visibility.")

T("client_report_deliveries", "Insight", "Each contact a client report goes to, per channel, and what became of it. No address, number, message or message id is kept here.", """
report_id: uuid req fk:client_reports @sys -- Report
brand_id: uuid req fk:brands @sys -- Brand
contact_id: uuid req fk:brand_contacts @sys -- Contact
channel: text req @sys -- email or whatsapp
revision: int req def:1 @sys -- The report's revision it carries
state: enum:delivery_state req def:'waiting' @sys -- waiting, sending, sent, skipped, failed or provider_off (sending was switched off; the row says what would have been sent)
attempts: int req def:0 @sys -- Tries so far
next_at: timestamptz @sys -- Earliest next look, or until when the run that is sending holds it
address_key: text @sys -- SHA-256 of the address or number it goes to, so that one address gets a report once
detail: text @sys -- Why it was skipped or failed; a short code, never personal data
provider: text @sys -- The service that took it: brevo, gmail, resend or whatsapp_cloud
message_key: text @sys -- SHA-256 of WhatsApp's message id (the id itself holds the number), to match its delivery status
sent_at: timestamptz @sys -- Handed to the service
delivered_at: timestamptz @sys -- WhatsApp says it arrived
read_at: timestamptz @sys -- WhatsApp says it was read
""", when="With each client report", rls="Brand visibility. Written only by the sending functions.")

# ---------------- Management ----------------
T("decisions", "Management", "Decision register: what is waiting for the Founder or Business Head.", """
title: text req @tl/bh/ops/dmh/am -- Decision needed
context: text @tl/bh/ops/dmh/am -- Background
options: text @tl/bh/ops/dmh/am -- Options considered
recommendation: text @tl/bh/ops/dmh -- Recommended option
owner_id: uuid fk:people @sys -- Who raised it
decider_id: uuid req fk:people @tl/bh -- Founder or Business Head
required_by: date req @tl/bh/ops/dmh/am -- Needed by
impact_if_delayed: text @tl/bh/ops/dmh/am -- Impact
brand_id: uuid fk:brands @am -- Brand, if any
status: enum:decision_status def:'open' @founder/bh -- Lifecycle
decision: text @founder/bh -- What was decided
decided_at: timestamptz @sys -- When
""", when="As needed", rls="Founder, Business Head, the raiser and the people named.")

T("kpi_definitions", "Management", "KPI catalogue (generated from spec/kpis.json; changes are audited).", """
code: text pk @sys -- e.g. AM-01
name: text req @sys -- Name
role: enum:app_role @sys -- Role measured
department_code: text @sys -- Department, when specific
formula: text req @sys -- Plain-language formula
unit: enum:kpi_unit req @sys -- pct, count, inr, days
direction: text req @sys -- up or down is better
cadence: enum:period_type req @sys -- Review cadence
weight: numeric(5,2) @founder/bh -- Weight in the role scorecard (to confirm)
active: boolean def:false @founder/bh -- Activated after target and baseline are set
evidence: text @sys -- Where the evidence comes from, in plain words
cadence_text: text @sys -- How often it is looked at, in words (Weekly / monthly, Per campaign); cadence is the period it is counted in
sort: int @sys -- Place on the scorecard
retired: boolean req def:false @sys -- On no scorecard any more; its old numbers stay
""", bare=True, when="Monthly review in rollout, then quarterly", rls="Everyone reads definitions. Founder and Business Head activate and weigh.")

T("kpi_targets", "Management", "Targets per person, department, unit, role or company.", """
kpi_code: text req fk:kpi_definitions imp @founder/bh/tl -- KPI
scope_type: text req imp @founder/bh/tl -- person, department, unit, role, company
scope_id: uuid imp @founder/bh/tl -- Id, or null for company
period_type: enum:period_type req imp @founder/bh/tl -- Period
target_value: numeric req imp @founder/bh/tl -- Target
baseline_value: numeric imp @founder/bh/tl -- Baseline
effective_from: date req imp @founder/bh/tl -- From
""", when="Quarterly", rls="Person reads own; managers read their teams; Founder, Business Head, HR read all, HR none made of money (unit inr, ADS-02, ADS-05).")

T("kpi_measurements", "Management", "Computed KPI values with the source record ids, so every number can be traced.", """
kpi_code: text req fk:kpi_definitions @sys -- KPI
subject_type: text req @sys -- person, department, unit, company
subject_id: uuid @sys -- Id
period_start: date req @sys -- From
period_end: date req @sys -- To
numerator: numeric @sys -- Numerator
denominator: numeric @sys -- Denominator
actual_value: numeric @sys -- Value
target_value: numeric @sys -- Target in force
source_record_ids: uuid[] @sys -- Records counted
data_complete: boolean @sys -- False when inputs were missing or stale
breakdown: jsonb @sys -- The number split up: [{"by", "key", "num", "den", "unit"}], fixed keys only, no names; {"by": "status", "key": "not_calculated"} when the last run failed
computed_at: timestamptz req def:now() @sys -- When
""", when="Nightly 01:00 IST; weekly and monthly roll-ups", rls="Same as kpi_targets. source_record_ids is read only through kpi_measurement_records().")

T("performance_reviews", "Management", "One review of a person for a period, with the KPI numbers as they were when it was shared. A correction is a new row, never an overwrite.", """
person_id: uuid req fk:people @hr -- Employee
cycle: text req @hr -- The period: a quarter such as 2027-Q1 (a half year, 2027-H1, is read too)
version: int req def:1 @sys -- 1, and one more for each correction
replaces_id: uuid fk:performance_reviews @sys -- The shared version this one corrects
correction_reason: text @tl -- Why a shared review is corrected; the person reads it
reviewer_id: uuid req fk:people @hr -- Manager
due_on: date req @hr -- Due
kpi_snapshot: jsonb @sys -- Values, targets, weights and completeness, taken when the review is shared and never changed; read through performance_review_kpis()
score: numeric(3,1) @tl -- Overall, 1 to 5 in halves
strengths: text @tl -- What went well
improvements: text @tl -- What to improve
goals: jsonb @tl -- Goals for the next period: [{"goal", "due_on"}]
status: enum:perf_review_status def:'draft' @tl/emp/hr -- draft, submitted (shared with the person), acknowledged, cancelled (a draft that is not needed)
completed_at: timestamptz @sys -- When submitted
person_comment: text @emp -- The person's own words, given when they acknowledge
acknowledged_at: timestamptz @sys -- When the person acknowledged it
""", when="Per cycle", rls="Employee (after submit), reviewer, managers up the line, HR, Founder, Business Head. kpi_snapshot is read only through performance_review_kpis(): HR sees no KPI made of money.")

# ---------------- People processes (light; HRMS later) ----------------
T("requisitions", "Hiring", "Hiring requests, including those raised from capacity gaps.", """
department_id: uuid req fk:departments imp @tl/talent -- Department
role_title: text req imp @tl/talent -- Role
skills: text imp @tl -- Skills
urgency: enum:priority def:'normal' imp @tl -- Urgency
reason: text imp @tl -- e.g. load 140% of capacity for 4 weeks
requested_by: uuid fk:people @sys -- Requester
approved_by: uuid fk:people @founder/bh -- Approver
approved_at: timestamptz @sys -- When approved
status: enum:requisition_status def:'draft' @talent/bh -- Lifecycle; draft waits for approval
first_shortlist_on: date @sys -- Time to shortlist
decision_note: text @founder/bh/talent -- Why it was declined, put on hold or cancelled
closed_at: timestamptz @sys -- When it was filled or cancelled; candidates not hired are cleared 12 months later (Q-30)
""", when="When a role is needed", rls="Talent, HR, the department's Team Lead, Founder, Business Head.")

T("requisition_events", "Hiring", "What happened to a requisition: who raised it, changed it, approved it and moved it.", """
requisition_id: uuid req fk:requisitions @sys -- Requisition
kind: text req @sys -- raised, changed (role, department or reason), adjusted (skills or urgency), moved
at: timestamptz req def:now() @sys -- When
person_id: uuid fk:people @sys -- Who; empty for the system
to_status: enum:requisition_status @sys -- The status it moved to
details: text @sys -- What it said before and after, or the reason given
""", when="Automatic", rls="As the requisition. Written by a trigger only.")

T("candidates", "Hiring", "Candidate pipeline.", """
requisition_id: uuid req fk:requisitions @talent -- Requisition
name: text req @talent -- Candidate
email: citext pii @talent -- Email
source: text @talent -- Source
stage: enum:candidate_stage def:'sourced' @talent/tl -- Stage
stage_at: timestamptz @sys -- Stage date
owner_id: uuid fk:people @talent -- Recruiter
offer_issued_on: date @talent/hr -- Offer issued
offer_accepted: boolean @talent/hr -- Offer accepted
joining_on: date @talent/hr -- Joining date
joined: boolean @hr -- Joined
consent_on: date @talent/tl -- When the candidate agreed that we keep their details (Q-30)
cleared_at: timestamptz @sys -- When the personal details were cleared (Q-30)
""", when="As candidates move", rls="Talent, HR, hiring Team Lead, Founder, Business Head.")

T("candidate_stages", "Hiring", "Every stage a candidate moved to, forward and back.", """
candidate_id: uuid req fk:candidates @sys -- Candidate
from_stage: enum:candidate_stage @sys -- Before; empty when they were added
to_stage: enum:candidate_stage req @sys -- After
moved_at: timestamptz req def:now() @sys -- When
moved_by: uuid fk:people @sys -- Who
note: text pii @talent/tl/hr -- Why (needed to reject, for a withdrawal and to move back)
""", when="Automatic, as candidates move", rls="As the candidate. Written by the panel's functions only.")

T("interviews", "Hiring", "An interview asked for, then booked as a meeting that never names the candidate.", """
candidate_id: uuid req fk:candidates @sys -- Candidate
wanted_by: date @talent/tl -- The agreed date to hold it by
meeting_id: uuid fk:meetings @sys -- The meeting; empty while it waits to be booked
cancelled_at: timestamptz @sys -- No longer needed before it was booked
""", when="When a candidate is accepted for interview", rls="As the candidate. Written by the panel's functions only.")

T("interview_feedback", "Hiring", "The interviewers of an interview and what each of them said.", """
interview_id: uuid req fk:interviews @sys -- Interview
person_id: uuid req fk:people @sys -- Interviewer
recommendation: text pii @founder/bh/hr/talent/tl -- strong_yes, yes, no, strong_no; empty until sent
notes: text pii @founder/bh/hr/talent/tl -- What they saw
sent_at: timestamptz @sys -- When it was sent; it does not change afterwards
removed_at: timestamptz @sys -- When they were taken off as an interviewer (kept, never deleted)
""", when="After the interview", rls="As the candidate; an interviewer reads the others' only after sending their own. Written by the panel's functions only.")

T("leave_requests", "People", "Leave requests and decisions (until HRMS takes over).", """
person_id: uuid req fk:people @emp -- Employee
from_date: date req @emp -- From
to_date: date req @emp -- To
kind: text req @emp -- casual, sick, earned, unpaid
reason: text pii @emp -- Reason
status: enum:leave_status def:'pending' @tl/hr -- Decision
decided_by: uuid fk:people @sys -- Who decided
decided_at: timestamptz @sys -- When (SLA)
""", when="As requested", rls="Employee, manager, HR. Others see only who is away.")

T("hr_requests", "People", "Employee queries to HR, for the HR query SLA.", """
person_id: uuid req fk:people @emp -- Employee
summary: text req pii @emp -- Request
status: enum:request_status def:'open' @hr -- Lifecycle
due_at: timestamptz @sys -- SLA
resolved_at: timestamptz @hr -- Resolved
founder_only: boolean req def:false @emp -- About the Business Head: only the Founder and the person who wrote it read it
given_to_hr_at: timestamptz @sys -- When the Founder gave it to HR, who read it from then on
""", when="As raised", rls="Employee and HR; the Founder and the Business Head (docs/04 §3 note 15); one about the Business Head: the employee and the Founder.")

T("employee_onboarding_items", "People", "New joiner checklist (laptop, access, documents, induction).", """
person_id: uuid req fk:people @hr -- New joiner
item: text req @hr -- Checklist item
category: text def:'hr' @sys -- hr, it, manager or role (from the role profile)
owner_id: uuid fk:people @hr -- Who does it
due_on: date @hr -- Due
done_at: timestamptz @hr/admin -- Done
""", when="At joining", rls="HR, the joiner, their manager, Portal Admin for access items.")

T("policy_acknowledgements", "People", "Policies and trainings each person must acknowledge.", """
person_id: uuid req fk:people @hr -- Employee
policy: text req @hr -- Policy or training
assigned_on: date req @hr -- Assigned
acknowledged_at: timestamptz @emp -- Acknowledged
""", when="On assignment", rls="Employee and HR.")

T("role_profiles", "People", "What happens automatically when someone is added with this role: defaults, KPIs, joiner checklist and get-started steps. Edited in Admin, Role profiles.", """
role: enum:app_role pk @sys -- Role
home_page: text req @admin -- Home layout for the role
daily_update_required: boolean def:true @founder/bh/hr -- Default for new people in this role
capacity_points_per_week: int def:20 @founder/bh/hr -- Default capacity
default_kpi_codes: text[] @founder/bh -- KPIs on this role's scorecard (department scorecards are added by department)
get_started_steps: jsonb req @founder/bh/hr -- [{code, label, link_path, required, due_working_days}] shown to the person at first sign-in
joiner_items: jsonb req @founder/bh/hr -- [{item, category, owner, due_working_days}] for HR, IT and the manager
""", bare=True, when="Rarely; seeded from spec", rls="Everyone reads. Founder, Business Head and HR write.")

T("joiner_setups", "People", "The new joiner sheet. HR fills it in the New joiner side panel (docs/09 §8); it is a draft until HR clicks Create, which creates the person and starts everything in F27. For a role HR does not add alone (anything but employee, sales executive and talent) Create sends it to the Business Head, or the Founder, who approves it and so creates the person.", """
work_email: citext req @hr -- Company Google address of the new joiner
full_name: text req @hr -- Name
role: enum:app_role @hr -- Planned role
department_id: uuid fk:departments @hr -- Planned department
manager_id: uuid fk:people @hr -- Planned manager
joining_on: date @hr -- Joining date
status: enum:joiner_setup_status req def:'draft' @hr/sys -- draft, submitted (waiting for the approver), created, cancelled
step: int def:1 @sys -- Step HR was last on; the panel reopens there
draft: jsonb @hr -- Every panel field while a draft. Private fields move to people_private on Create and are removed from here
checks: jsonb @sys -- Live checks: domain allowed, email not used, Google account found, manager set, department set, joining date set
tools: text[] @hr -- Tools and access needed (codes from settings.joiner_tools; never passwords)
policies: text[] @hr -- Policies to acknowledge
intro_meeting_at: timestamptz @hr -- Intro meeting on day one (creates a meeting with a Meet link)
buddy_id: uuid fk:people @hr -- First-week buddy (optional)
welcome_note: text @hr -- Short note shown on the person's first sign-in
sheet_setup_by: enum:sheet_setup_by def:'none' @hr -- Who makes their Google Sheet: HR on Create, the joiner at first sign-in, or none. Not asked since P1-T25 (panel only); always none
sheet_template_id: uuid fk:sheet_templates @hr -- Template for their sheet's columns (picked from role and department)
sheet_link: text @hr -- An existing Google Sheet to link instead of making a new one
sheet_columns: jsonb @hr -- Optional template columns turned off and columns HR added; applied on Create
person_id: uuid fk:people @sys -- Set on Create
created_person_at: timestamptz @sys -- When Create was clicked
cancelled_reason: text @hr -- Why it was cancelled
approver_id: uuid fk:people @sys -- Who approves the sheet when HR does not add the role alone: the Business Head, or the Founder (no Business Head, or a unit head post)
submitted_at: timestamptz @sys -- When HR sent it for approval
submitted_by: uuid fk:people @sys -- Which HR person sent it (never its decider, nor who started it)
decided_at: timestamptz @sys -- When the approver approved or declined it
decision_note: text @bh/founder -- The approver's note; required to decline
""", when="When someone is hired", rls="HR, Founder, Business Head. The planned manager reads it after Create.")

T("setup_requests", "People", "Reach beyond the role that HR asks for in the setup panel (department lead, unit head, units to oversee, brands, projects). Each goes to the person allowed to approve it; approval applies it.", """
joiner_setup_id: uuid fk:joiner_setups @sys -- Setup it came from (null when it comes from a role change)
person_id: uuid req fk:people @sys -- The new joiner
kind: enum:setup_request_kind req @hr -- What is asked
scope_id: uuid req @hr -- Department, unit, brand or project id
role_on_brand: enum:member_role @hr -- For brand_member
handover_from_id: uuid fk:people @hr -- Current owner when brands move to a new Account Manager
note: text @hr -- Context for the approver
approver_id: uuid req fk:people @sys -- Who decides (docs/04 §7)
status: enum:access_status req def:'pending' @bh/founder/sales_head/tl/am -- Decision
decided_at: timestamptz @sys -- When
decision_note: text @bh/founder/sales_head/tl/am -- Note, required when declined
""", when="On Create in the setup panel; on role change", rls="HR, the approver, the new joiner's manager, Founder, Business Head.")

T("sheet_templates", "People", "Column templates for the per-person Google Sheet, one per role and department (docs/09 §8, F28). Each person's sheet is built from the template that matches them.", """
role: enum:app_role req @founder/bh/hr -- Role it applies to
department_id: uuid fk:departments @founder/bh/hr -- Department it applies to (null = every department of the role)
name: text req @founder/bh/hr -- e.g. Employee · Performance ads
row_grain: text req def:'working_day' @founder/bh/hr -- One row per working_day (default), task or post
default_setup_by: enum:sheet_setup_by req def:'none' @founder/bh/hr -- Who makes the sheet by default for this role. none since P1-T25 (panel only)
active: boolean req def:true @founder/bh/hr -- Offered in the New joiner panel
""", when="Rarely; seeded from spec", rls="Everyone reads. Founder, Business Head and HR write.")

T("sheet_template_columns", "People", "The columns of a sheet template, in order. Required columns feed the daily update and KPIs and cannot be turned off for a person.", """
template_id: uuid req fk:sheet_templates @founder/bh/hr -- Template
col_key: text req @founder/bh/hr -- Stable key, e.g. spend
label: text req @founder/bh/hr -- Header text in the sheet, e.g. Spend
col_type: enum:sheet_column_type req @founder/bh/hr -- text, number, money (rupees in the sheet, paise in the database), date, yes_no, list
required: boolean req def:false @founder/bh/hr -- Must be filled on every row
options: text[] @founder/bh/hr -- Choices for list columns; the Brand or project list comes from the person's brands and projects
maps_to: text @founder/bh/hr -- Where the value goes after a read, e.g. daily_updates.completed (null = kept on the row only)
col_order: int req @founder/bh/hr -- Column order (A = 1)
""", when="Rarely; seeded from spec", rls="Everyone reads. Founder, Business Head and HR write.")

T("work_sheets", "People", "One Google Sheet per person for their daily work, in the company shared drive. Made by HR on Create or by the person at first sign-in, then read every 15 minutes (F28). The database stays the source of truth: rows are copied in, checked, then used.", """
person_id: uuid req fk:people @sys -- Whose sheet
template_id: uuid fk:sheet_templates @hr -- Template it was built from
setup_by: enum:sheet_setup_by req @hr -- hr, joiner or none
status: enum:work_sheet_status req def:'pending' @sys -- pending, created, linked, sync_error, archived
google_file_id: text @sys -- Drive file id (never a password or token)
url: text @sys -- Link behind Open in Google Sheets
linked_existing: boolean req def:false @hr -- HR linked a sheet the person already had
made_by: uuid fk:people @sys -- HR or the person
made_at: timestamptz @sys -- When the sheet was made or linked
header_locked: boolean req def:true @sys -- Header row is a protected range
last_synced_at: timestamptz @sys -- Last good read
last_sync_error: text @sys -- Last failure, shown to Portal Admin
rows_synced: int req def:0 @sys -- Rows read so far
rows_invalid: int req def:0 @sys -- Rows that failed checks at the last read
""", when="On Create in the joiner panel, at first sign-in, or when HR adds a sheet later", rls="The person, their manager, HR, Founder, Business Head. Portal Admin reads the status fields.")

T("work_sheet_columns", "People", "The columns of one person's sheet: the template columns they keep plus any HR adds. A new column here is added to the Google Sheet at the next read; turning one off archives it and never deletes data.", """
work_sheet_id: uuid req fk:work_sheets @sys -- Sheet
col_key: text req @hr -- Stable key
label: text req @hr -- Header text
col_type: enum:sheet_column_type req @hr -- Type
required: boolean req def:false @hr -- Must be filled
options: text[] @hr -- Choices for list columns
maps_to: text @hr -- Where the value goes after a read
source: text req def:'template' @sys -- template or custom (added by HR)
col_order: int req @sys -- Column order
added_by: uuid fk:people @sys -- Who added a custom column
archived_at: timestamptz @hr -- Turned off; old rows keep the value
""", when="When a sheet is made; when HR adds or turns off a column", rls="As work_sheets. HR writes.")

T("work_sheet_rows", "People", "Each row read from a person's sheet. A hidden row id column keeps later edits in the sheet matched to the same row here.", """
work_sheet_id: uuid req fk:work_sheets @sys -- Sheet
person_id: uuid req fk:people @sys -- Whose row
row_key: text req @sys -- Hidden id written into the sheet on first read
sheet_row: int @sys -- Row number in the sheet at the last read
row_date: date @sys -- Value of the Date column
brand_id: uuid fk:brands @sys -- From the Brand or project column when it names a brand
cells: jsonb req @sys -- {column key: value} as read; money converted to paise
status: text req def:'ok' @sys -- ok or invalid
errors: jsonb @sys -- [{column key, message}] shown as red cells to the person and HR
daily_update_id: uuid fk:daily_updates @sys -- The daily update this row filled, if any (Q-42)
read_at: timestamptz req @sys -- When it was read
""", when="Every read", rls="As work_sheets. Only the sync job writes.")

T("person_setup_steps", "People", "A person's get-started checklist, created from their role profile when they are added or change role. Some steps tick themselves (first daily update, push turned on).", """
person_id: uuid req fk:people @sys -- Person
step_code: text req @sys -- e.g. profile, notifications, first_update
label: text req @sys -- What to do
link_path: text req @sys -- Where the step opens in the panel
required: boolean def:true @sys -- Counts toward setup complete
due_on: date @sys -- From the role profile, in working days from first sign-in
done_at: timestamptz @emp/sys -- Done (by the person or ticked automatically)
skipped_reason: text @emp -- Reason when an optional step is skipped
""", when="Created on add or role change; ticked as done", rls="The person, their managers up the line, HR.")

T("handovers", "People", "Who took over what from whom (docs/02 F24): one row per kind of record and receiver in one hand-over. Each record keeps its own history as well.", """
person_id: uuid req fk:people @sys -- Whose work it was
to_person_id: uuid fk:people @sys -- Who took it over; empty when a cover was only ended
kind: text req @sys -- The kind of record: task, brand, report, deal and so on
record_ids: uuid[] req @sys -- The records that moved
""", when="Written with each hand-over on the Handover page", rls="Whoever may hand over the person's work: their managers up the line, HR, Founder, Business Head. Nobody writes it by hand.")

# ---------------- Collaboration: remarks, notifications, alerts ----------------
T("threads", "Collaboration", "A remark thread on any record, page element or page. Slack-style; never deleted.", """
record_type: text req @sys -- brand, task, opportunity, invoice, ad_account, content_item, studio_item, project, meeting, person, kpi, alert, page
record_id: uuid @sys -- Record id; for kpi the scorecard owner (person, department or unit); null for a whole page
page_key: text req @sys -- Page the thread opens on, e.g. brand:urban-threads, ads, sales
anchor: text @sys -- Element on the page, e.g. row:<id>, kpi:roas, invoice:2026-12; Go to scrolls to it and outlines it
record_label: text req @sys -- What people see, e.g. Urban Threads, KG-1091
brand_id: uuid fk:brands @sys -- For visibility rules
department_id: uuid fk:departments @sys -- For visibility rules
type: enum:thread_type req def:'note' @founder/bh/dmh/ops/sales_head/tl/am/hr/emp -- Instruction, question, feedback, decision, escalation, note
assignee_id: uuid fk:people @founder/bh/dmh/ops/sales_head/tl/am/hr -- Responsible person (default: record owner)
due_at: timestamptz @founder/bh/dmh/ops/sales_head/tl/am/hr -- Reply by (default: end of next working day)
priority: enum:priority def:'normal' @founder/bh/dmh/ops/sales_head/tl/am/hr -- Normal or high
status: enum:thread_status req def:'open' @sys -- Lifecycle
resolved_by: uuid fk:people @sys -- Who resolved
resolved_at: timestamptz @sys -- When
last_message_at: timestamptz @sys -- Sorting
message_count: int def:0 @sys -- Badge count
escalated_at: timestamptz @sys -- When the manager was pulled in
""", when="Any time", rls="Raiser, assignee, mentioned people and watchers, plus anyone who can see the record. Restricted records (person, HR) never widen visibility.")

T("thread_messages", "Collaboration", "Messages in a thread. Edits keep the original; removal leaves a marker.", """
thread_id: uuid req fk:threads @sys -- Thread
author_id: uuid req fk:people @sys -- Author
body: text req @founder/bh/dmh/ops/sales_head/tl/am/hr/emp/sales/sales_ops/talent/finance -- Text (plain text with @mentions and links)
mentions: uuid[] @sys -- Mentioned people
attachments: jsonb @emp -- [{name, url}] links or storage paths
kind: enum:message_kind def:'message' @sys -- message or system (status changes)
system_event: text @sys -- assigned, done_check, resolved, reopened, escalated
edited_at: timestamptz @sys -- Last edit
original_body: text @sys -- Body before the first edit; everyone in the chat can look at it
removed_at: timestamptz @sys -- Soft removal
""", when="Any time", rls="Same as the thread.")

T("thread_participants", "Collaboration", "Who is in a thread and what they have read.", """
thread_id: uuid req fk:threads @sys -- Thread
person_id: uuid req fk:people @sys -- Person
role: enum:participant_role req @sys -- raiser, assignee, mentioned, watcher
last_read_at: timestamptz @sys -- Unread counts
muted: boolean def:false @emp -- Mute non-critical updates
""", bare=True, when="Automatic", rls="Same as the thread.")

T("message_reactions", "Collaboration", "Quick reactions: acknowledged, thumbs up, looking. One for each person on a message.", """
message_id: uuid req fk:thread_messages @emp -- Message
person_id: uuid req fk:people @sys -- Who
emoji: text req @emp -- One of: ack, thumbs_up, eyes; none when it was taken back
thread_id: uuid fk:threads @sys -- The remark of the message: an open chat listens by it
""", bare=True, when="Any time", rls="Same as the thread.")

T("chats", "Collaboration", "A chat between people: two of them (direct) or a named group (Q-51). Not a remark: it is on no record, has no owner of an answer and no reply-by, and only the people in it read it.", """
kind: enum:chat_kind req @emp -- direct or group
name: text @emp -- Name of a group, 1 to 80 characters; empty for a direct chat
direct_key: text uniq @sys -- The two people of a direct chat, smaller id first, so there is one chat for each pair; empty for a group
last_message_at: timestamptz @sys -- Sorting
""", when="Any time", rls="Only the people who are in it now. Not the Founder, not HR, not the Portal Admin; not in the audit log, the search, an export or the digest.")

T("chat_members", "Collaboration", "Who is in a chat and up to when they have read it. Who leaves or is removed stays in the list with the time.", """
chat_id: uuid req fk:chats @sys -- Chat
person_id: uuid req fk:people @emp -- Person
role: enum:chat_role req def:'member' @sys -- owner or member
joined_at: timestamptz req def:now() @sys -- When they came in, the last time; the longest in the group follows an owner who leaves
left_at: timestamptz @sys -- When they left or were removed; from then on they read nothing of it
last_read_at: timestamptz @sys -- Unread counts
muted: boolean req def:false @emp -- Told only when somebody mentions them
""", bare=True, when="Automatic", rls="Only the people who are in the chat now.")

T("chat_messages", "Collaboration", "Messages in a chat. Edits keep the original; removal leaves a marker.", """
chat_id: uuid req fk:chats @sys -- Chat
author_id: uuid req fk:people @sys -- Author
body: text req @emp -- Text (plain text with @mentions and links)
mentions: uuid[] @sys -- Mentioned people, all of them in the chat
attachments: jsonb @emp -- [{name, url}] links or storage paths
reply_to_id: uuid fk:chat_messages @emp -- The message it answers, in the same chat
kind: enum:message_kind req def:'message' @sys -- message or system (who came, left, renamed)
system_event: text @sys -- created, renamed, added, removed, left, owner
edited_at: timestamptz @sys -- Last edit
original_body: text @sys -- Body before the first edit; everyone in the chat can look at it
removed_at: timestamptz @sys -- Soft removal
removed_content: jsonb @sys -- What a removed message said: {body, original_body, attachments}. Nobody signed in reads it
""", when="Any time", rls="Only the people who are in the chat now.")

T("notifications", "Collaboration", "One row per person per event. The in-app inbox, bell and toasts read this; email, push and WhatsApp are sent from it.", """
recipient_id: uuid req fk:people @sys -- Who gets it
kind: text req @sys -- See spec/notification_kinds.json
reason: text req @sys -- Why you got it: assigned, mentioned, reply, owner, watching, escalated, review, access, digest
title: text req @sys -- One line
body: text @sys -- Short preview
link_path: text req @sys -- Page path, e.g. /brands/urban-threads
link_query: text @sys -- e.g. thread=<id> or alert=<id>; opens the thread or alert in place
record_type: text @sys -- Record
record_id: uuid @sys -- Record id
thread_id: uuid fk:threads @sys -- Thread, if any
alert_id: uuid fk:alerts @sys -- Alert, if any
actor_id: uuid fk:people @sys -- Who caused it
priority: enum:notif_priority def:'normal' @sys -- Drives channels
group_key: text @sys -- Collapses repeats (e.g. 5 replies on one thread)
seen_at: timestamptz @sys -- Shown in the bell
read_at: timestamptz @sys -- Opened
done_at: timestamptz @emp -- Marked done in the inbox
snoozed_until: timestamptz @emp -- Snoozed
push_sent_at: timestamptz @sys -- Web push sent
email_sent_at: timestamptz @sys -- Email sent
whatsapp_sent_at: timestamptz @sys -- WhatsApp sent
on_behalf_of: uuid fk:people @sys -- The person away, when a delegate gets it in their place (F17)
push_state: enum:delivery_state @sys -- Web push delivery: waiting, sending, sent, skipped, failed or provider_off (empty until dispatch decides)
push_attempts: int req def:0 @sys -- Web push tries so far (at most 4: one try and 3 retries)
push_next_at: timestamptz @sys -- Web push: earliest next look (held for quiet hours or a delay, retry backoff, or the lease of the run that is sending)
push_detail: text @sys -- Web push: why it was skipped or failed, or the provider that sent it; a short code, never personal data
email_state: enum:delivery_state @sys -- Email delivery: waiting, sending, sent, skipped, failed or provider_off (empty until dispatch decides)
email_attempts: int req def:0 @sys -- Email tries so far (at most 4: one try and 3 retries)
email_next_at: timestamptz @sys -- Email: earliest next look (held for quiet hours or a delay, retry backoff, or the lease of the run that is sending)
email_detail: text @sys -- Email: why it was skipped or failed, or the provider that sent it; a short code, never personal data
whatsapp_state: enum:delivery_state @sys -- WhatsApp delivery: waiting, sending, sent, skipped, failed or provider_off (empty until dispatch decides)
whatsapp_attempts: int req def:0 @sys -- WhatsApp tries so far (at most 4: one try and 3 retries)
whatsapp_next_at: timestamptz @sys -- WhatsApp: earliest next look (held for quiet hours or a delay, retry backoff, or the lease of the run that is sending)
whatsapp_detail: text @sys -- WhatsApp: why it was skipped or failed, or the provider that sent it; a short code, never personal data
held_back_digest_id: uuid fk:notifications @sys -- A send cap held it back: the digest that listed it; listed again until a digest with it is sent
""", when="Automatic", rls="Recipient only.")

T("notification_preferences", "Collaboration", "Per person and kind: which channels. Critical items cannot be switched off.", """
person_id: uuid req fk:people @emp -- Person
kind: text req @emp -- Notification kind
in_app: boolean def:true @emp -- Always on
push: boolean def:true @emp -- Web push
email: boolean @emp -- Email (default from the kind)
whatsapp: boolean def:false @emp -- WhatsApp (opt-in)
""", bare=True, when="When a person changes settings", rls="Owner only.")

T("person_settings", "Collaboration", "Quiet hours, digest time and other personal settings.", """
person_id: uuid pk fk:people @emp -- Person
quiet_start: time def:'21:00' @emp -- Quiet hours start (IST)
quiet_end: time def:'08:00' @emp -- Quiet hours end
digest_time: time def:'09:00' @emp -- Morning digest
email_unread_delay_min: int def:30 @emp -- Email only if still unread after this
theme: text def:'system' @emp -- light, dark, system
""", bare=True, when="Any time", rls="Owner only.")

T("push_subscriptions", "Collaboration", "Browser push endpoints (PWA).", """
person_id: uuid req fk:people @sys -- Person
endpoint: text req uniq @sys -- Push endpoint: https on a push service host in PUSH_HOSTS (checked by the database)
p256dh: text req @sys -- Key
auth: text req @sys -- Key
user_agent: text @sys -- Device
expired_at: timestamptz @sys -- The push service answered 404 or 410: never used again
""", when="When a person enables push", rls="Owner only.")

# Push service hosts (and their subdomains) a push_subscriptions endpoint may point at. One list for the
# three places that check it: the CHECK push_subscriptions_endpoint_allowed (spec/push_endpoint.sql, which
# a migration copies; schema/02_push_endpoint.test.sql pins it), /api/push/subscribe (web) and dispatch
# (supabase/functions/_shared/webpush.ts PUSH_HOSTS). spec/push_hosts.json is what the web unit test
# compares both copies with. Expired rows are exempt, so dispatch can always expire an old row.
PUSH_HOSTS = ["fcm.googleapis.com", "android.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"]
PUSH_ENDPOINT_MAX = 1000

T("alert_rules", "Collaboration", "Alert rule settings (seeded from spec/alert_rules.json). Thresholds are editable.", """
code: text pk @sys -- e.g. task_overdue
name: text req @sys -- Name
enabled: boolean def:true @founder/bh -- On or off
severity: enum:severity req @founder/bh -- Default severity
params: jsonb @founder/bh -- Thresholds, e.g. {"days": 3}
escalation: jsonb @founder/bh -- [{"after_hours": 72, "to": "team_lead"}]
manual_resolve: boolean def:false @founder/bh -- Needs a person to resolve (cannot clear itself)
schedule: text req @sys -- every_15_min, hourly, daily_0800, on_change...
""", bare=True, when="When thresholds change", rls="Everyone reads. Founder and Business Head write.")

T("alerts", "Collaboration", "One row per alert episode. Raised by rules, never by people; clears itself when the cause is gone.", """
rule_code: text req fk:alert_rules @sys -- Rule
dedupe_key: text req @sys -- rule + record (+ period); one open episode per key
record_type: text req @sys -- Record
record_id: uuid @sys -- Record id
brand_id: uuid fk:brands @sys -- For visibility
department_id: uuid fk:departments @sys -- For visibility
owner_id: uuid req fk:people @sys -- First responsible person
rule_owner_id: uuid fk:people @sys -- The owner the rule names; escalation targets follow it even after a hand-over
severity: enum:severity req @sys -- Current severity
title: text req @sys -- e.g. Urban Threads
detail: text req @sys -- e.g. Over daily cap: 1.09L spent of 1L
link_path: text req @sys -- Where it opens
link_query: text @sys -- Opens the record panel
state: enum:alert_state req def:'open' @sys/emp -- Lifecycle
first_seen_at: timestamptz req def:now() @sys -- Raised
last_seen_at: timestamptz req def:now() @sys -- Still true at
acknowledged_by: uuid fk:people @sys -- I'm on it (set by the database from the caller)
acknowledged_at: timestamptz @sys -- First I'm on it of the episode (the 24 hours run from it)
ack_note: text @emp -- What they are doing
snoozed_until: timestamptz @emp -- Snooze (high and critical: max 24 hours)
snooze_seconds: int req def:0 @sys -- Snooze time granted in this episode, against its cap (24 hours high and critical, 7 days otherwise)
escalation_level: int def:0 @sys -- 0 owner, 1 manager, 2 head, 3 Business Head and Founder
escalated_at: timestamptz @sys -- Last escalation
resolved_at: timestamptz @sys -- Cleared
resolved_by: uuid fk:people @sys -- Null when auto-resolved
resolution_note: text @emp -- How it was fixed
task_id: uuid fk:tasks @sys -- Task created from it
""", when="Rule engine every 15 minutes; hourly for ads", rls="Owner, people up the owner's line, anyone who can see the record, Founder, Business Head.")

T("alert_events", "Collaboration", "History of each alert.", """
alert_id: uuid req fk:alerts @sys -- Alert
kind: text req @sys -- raised, escalated, acknowledged, snoozed, resolved, auto_resolved, reopened
actor_id: uuid fk:people @sys -- Who
at: timestamptz req def:now() @sys -- When
note: text @sys -- Note
""", when="Automatic", rls="Same as the alert.")

T("access_requests", "Collaboration", "Employee asks for a brand or project; the Team Lead decides.", """
person_id: uuid req fk:people @emp -- Requester
scope_type: enum:scope_type req @emp -- brand or project
scope_id: uuid req @emp -- Which
reason: text req @emp -- Why
status: enum:access_status def:'pending' @tl/founder/bh -- Decision
decider_id: uuid fk:people @sys -- Who decided
decided_at: timestamptz @sys -- When
decision_note: text @tl -- Note
grant_until: timestamptz @tl -- When the access ends if approved: 30 days by default, at most 90 (F17)
""", when="As requested", rls="Requester, their Team Lead and delegates, Founder, Business Head, Portal Admin.")

# ---------------- Platform ----------------
T("attachments", "Platform", "Files uploaded to Supabase Storage (growth plans, SOWs, proposals). Drive links stay as URLs.", """
record_type: text req @sys -- Record
record_id: uuid req @sys -- Record id
storage_path: text req @sys -- Private bucket path
name: text req @emp -- File name
mime: text @sys -- Type
size_bytes: bigint @sys -- Size (max 25 MB)
checked_mime: text @sys -- Type read from the file's first bytes by the attachment-check function (P1-T07); null until checked
removed_at: timestamptz @sys -- When the message that carried the file was removed: nobody opens it any more
""", when="On upload", rls="Same as the record.")

T("integration_connections", "Platform", "Company-level connections. Secrets live in Supabase Vault; only the reference is here.", """
provider: enum:provider req @admin -- Which system
account_ref: text @admin -- Business Manager id, MCC id, sender address
status: enum:connection_status def:'request_sent' @sys -- Health
scopes: text[] @sys -- Granted scopes
secret_ref: text @admin -- Vault secret name, integ_<provider> or integ_<provider>_... (never the secret)
token_expires_at: timestamptz @admin -- When the token stops working, if it does
connected_by: uuid fk:people @sys -- Who
connected_at: timestamptz @sys -- When this secret name was set; lateness counts from here
last_ok_at: timestamptz @sys -- Last success
last_error: text @sys -- Last error
""", when="Once per provider", rls="Portal Admin; Founder and Business Head read.")

T("sync_runs", "Platform", "Every sync job run.", """
provider: enum:provider req @sys -- Source
job: text req @sys -- Job name
started_at: timestamptz req def:now() @sys -- Start
finished_at: timestamptz @sys -- End
status: enum:run_status req def:'running' @sys -- Result
rows_in: int @sys -- Read
rows_upserted: int @sys -- Written
rows_failed: int @sys -- Read but not usable
targets_total: int @sys -- Accounts, pages or sites to read
targets_failed: int @sys -- Of those, how many failed
operations: int @sys -- Requests that count against the provider's daily limit (Google Ads)
error: text @sys -- First error, a short code (never a provider's text)
connection_id: uuid fk:integration_connections @sys -- The connection it ran for; one running run each
lease_until: timestamptz @sys -- A running run past this has died
resume: jsonb @sys -- Where the next run goes on (accounts, windows, pages); empty when complete. Nobody signed in reads it
has_more: boolean gen @sys -- Something is left for the next run
up_to_date: boolean @sys -- False while an account is unread since the last good sync
complete_at: timestamptz @sys -- Every account was read up to this time
secret_ref: text @sys -- The Vault name the run started with. Nobody signed in reads it
""", when="Automatic", rls="Portal Admin, Founder, Business Head.")

T("imports", "Platform", "CSV imports from the templates in templates/import.", """
sheet: text req @admin/hr/am/tl/sales_ops -- Template name (table)
file_name: text req @sys -- Uploaded file
status: enum:import_status def:'validating' @sys -- Lifecycle
rows_total: int @sys -- Rows
rows_ok: int @sys -- Valid rows
rows_error: int @sys -- Rows with errors
errors: jsonb @sys -- [{row, column, message}]
applied_at: timestamptz @sys -- Applied
file_sha256: text @sys -- SHA-256 of the checked file (apply must send the same file)
""", when="When migrating sheets", rls="Uploader, Portal Admin, Founder.")

T("sheet_files", "Platform", "Google Sheets files that are connected live (Q-49, F28). One row per file, whatever number of tabs it has. The panel stays the source of truth.", """
file_id: text req uniq @sys -- Google's id of the file, from its link
title: text @sys -- Its name in Google Drive
status: enum:sheet_file_status req def:'looking' @sys -- Lifecycle
connected_by: uuid req fk:people @sys -- Who pasted the link
error: text @sys -- Why it cannot be read, a short code (never a provider's text)
fails: int req def:0 @sys -- Failed reads in a row
last_ok_at: timestamptz @sys -- Last good look
last_change_at: timestamptz @sys -- Last look that found something new; it is looked at more often for a while after
next_look_at: timestamptz req def:now() @sys -- When it is read again at the latest
touched_at: timestamptz @sys -- When Google last said that it changed
busy_until: timestamptz @sys -- A run is reading it, until then at the latest
run_id: uuid @sys -- That run; one that lost its turn writes nothing
share_note: text @sys -- Who can write in it, in words, as Google says it
share_warning: text @sys -- Whoever can open it reads more there than in the panel: which tabs, and who
prepare: text[] @sys -- Kinds whose tabs are still to be made in it
shared: jsonb @sys -- Who can open it in Google: {people: [{email, role}], domain: role, anyone: role}; empty when Google does not say. Nobody signed in reads it
channel_id: uuid @sys -- Google's notice channel for it
channel_until: timestamptz @sys -- When that channel ends; a new one is made before
""", when="When a sheet is connected; then live", rls="Founder, Business Head, Portal Admin; the person a tab acts for. Written by the system only.")

T("sheet_tabs", "Platform", "One tab of a connected Google Sheets file: one kind of record, with the columns of its import template (Q-49). It acts for one person and may write no more than that person.", """
file_id: uuid req fk:sheet_files @sys -- File
gid: bigint req @sys -- Google's number of the tab; it stays when the tab is renamed or moved
title: text req @sys -- Its name
kind: text @founder/bh/admin -- What its rows are: a kind of private.sheet_kinds()
department_id: uuid fk:departments @founder/bh/admin -- Team; used when a new row leaves department_code empty
person_id: uuid fk:people @founder/bh/admin -- Whose rights it has
person_role: enum:app_role @sys -- Their role when they pressed Take over; another role stops the tab
status: enum:sheet_tab_status req def:'found' @sys -- Lifecycle
stopped_for: text @sys -- Why it stopped, in plain words
header: text[] @sys -- Its first row as last read
notes: jsonb @sys -- What was recognised in the header: {used, unused, missing, problem}
preview: jsonb @sys -- The first rows as checked before the take-over: {rows, ok, problems}
rows_total: int req def:0 @sys -- Rows with something in them at the last read
content_hash: text @sys -- SHA-256 of the last content read; the same content is not looked at again. Nobody signed in reads it
started_at: timestamptz @sys -- When Take over was pressed
leaders: jsonb @sys -- The people with a leading role that were named and confirmed with it: [{row, email, name, role}]
tried_at: timestamptz @sys -- When the waiting and refused rows were last tried
saved_at: timestamptz @sys -- Last time a row of it was saved
laid_out: boolean req def:false @sys -- The state and id columns are in the sheet
lists_hash: text @sys -- Hash of the lists last written on its columns; they are written again when a brand, a person or a code was added
""", when="When a sheet is connected; then live", rls="Founder, Business Head, Portal Admin; the person it acts for. Written by the system only.")

T("sheet_rows", "Platform", "Each row of a connected tab and the record it stands for (Q-49). A hidden id column in the sheet keeps a row and its record together when rows are sorted or moved.", """
tab_id: uuid req fk:sheet_tabs @sys -- Tab
row_key: text req @sys -- The id in the hidden column. Nobody signed in reads it
row_no: int @sys -- Row number at the last read
record_id: uuid @sys -- The record
status: enum:sheet_row_status req def:'incomplete' @sys -- Lifecycle
message: text @sys -- What is wrong, or what was kept, in plain words; the same as in the sheet
since: timestamptz @sys -- When it was first refused or began to wait
saved_at: timestamptz @sys -- Last saved
cells: jsonb @sys -- The cells as sheet and panel last agreed, by heading. Nobody signed in reads it
seen: jsonb @sys -- The cells as last read. Nobody signed in reads it
seen_hash: text @sys -- Hash of the row as last read. Nobody signed in reads it
panel: jsonb @sys -- The record's values as they last agreed, by column. Nobody signed in reads it
panel_at: timestamptz @sys -- Up to when the panel's own changes were compared
owed: jsonb @sys -- Cells still to be written into the sheet: {heading: {v: text, panel: changed there}}. Nobody signed in reads it
gone_at: timestamptz @sys -- When the row was no longer in the sheet; the record stays (G-02)
held: boolean req def:false @sys -- Its cells belong to another row (moved without the hidden id): nothing is written either way until that is put right
same_as: uuid @sys -- A record that looks the same, or whose row is gone from the sheet: somebody says whether it is the one
answer: text @sys -- What they said: same or other
not_same: uuid[] @sys -- Records of which somebody said that this row is not one
held_text: jsonb @sys -- What stands in a line that is held, as last read; it belongs to no record. Nobody signed in reads it
choices: jsonb @sys -- The records it may be, the likeliest first: [{record, row, gone}]. Nobody signed in reads it here; sheet_questions() shows them to whoever may answer
from_start: boolean req def:false @sys -- It was in the sheet when it was taken over, was not changed since and is not saved yet: saved quietly when what it waits for arrives
""", when="Live", rls="As the tab, without the cells. Written by the system only.")

T("settings", "Platform", "Company settings: thresholds, cut-offs, billing rules, report time.", """
key: text pk @sys -- e.g. daily_update_cutoff
value: jsonb req @founder/bh/admin -- Value
description: text @sys -- What it does
""", bare=True, when="Rarely", rls="Everyone reads. Founder, Business Head and Portal Admin write (audited).")

T("saved_views", "Platform", "Saved filters per page (my brands, red alerts, this week's calls).", """
person_id: uuid req fk:people @emp -- Owner
page_key: text req @emp -- Page
name: text req @emp -- View name
filters: jsonb req @emp -- Filter state
shared: boolean def:false @tl -- Shared with the department
removed_at: timestamptz @emp -- When its owner took the view away (kept, never deleted); it shows to nobody after that
""", when="Any time", rls="Owner; department when shared.")

T("audit_log", "Platform", "Every change: who, what, before and after. Append-only.", """
id: bigint pk def:generated @sys -- Sequence
at: timestamptz req def:now() @sys -- When
actor_id: uuid fk:people @sys -- Who
actor_role: enum:app_role @sys -- Role at the time
action: text req @sys -- insert, update, delete, sign_in, export, impersonate_view
table_name: text @sys -- Table
record_id: uuid @sys -- Record
before: jsonb @sys -- Before (restricted fields masked)
after: jsonb @sys -- After (restricted fields masked)
ip: inet @sys -- Address
source: text @sys -- Where it was changed when not in the panel: the Google Sheet and its tab (Q-49)
""", bare=True, when="Automatic (triggers)", rls="Founder and Portal Admin. Nobody can update or delete.")

# --------------------------------------------------------------------------------------
# Composite keys. "pk" = primary key for tables without an id; "where" = partial unique index.
# --------------------------------------------------------------------------------------
UNIQUES = {
    "thread_participants": [("pk", "thread_id person_id")],
    "chat_members": [("pk", "chat_id person_id")],
    "message_reactions": [("pk", "message_id person_id emoji"), ("unique", "message_id person_id")],
    "notification_preferences": [("pk", "person_id kind")],
    "notifications": [("where kind = 'digest'", "recipient_id group_key")],
    "ad_metrics_daily": [("unique", "ad_account_id date campaign_id")],
    "ad_spend_intraday": [("pk", "ad_account_id captured_at")],
    "social_metrics_daily": [("pk", "social_account_id date")],
    "seo_metrics_daily": [("pk", "site_id date")],
    "daily_updates": [("unique", "person_id work_date")],
    "daily_update_items": [("where removed_at is null", "daily_update_id task_id"),
                           ("where removed_at is null and task_id is null", "daily_update_id brand_id")],
    "department_summaries": [("unique", "department_id week_start")],
    "monthly_deliverables": [("unique", "sow_item_id month")],
    "kpi_measurements": [("unique", "kpi_code subject_type subject_id period_start period_end")],
    "kpi_targets": [("unique", "kpi_code scope_type scope_id period_type effective_from")],
    "alerts": [("where state in ('open','acknowledged','snoozed')", "dedupe_key")],
    "onboarding_items": [("unique", "brand_id opportunity_id item_code")],
    "platform_access": [("unique", "brand_id platform")],
    "invoices": [("where kind = 'tax_invoice' and status <> 'void'", "brand_id contract_id period_month")],
    "competitor_snapshots": [("unique", "competitor_id captured_on")],
    "budget_plans": [("unique", "brand_id month")],
    "client_reports": [("unique", "brand_id kind service_code period_start")],
    "client_report_deliveries": [("unique", "report_id revision contact_id channel"), ("where message_key is not null", "message_key")],
    "service_pitches": [("where outcome = 'waiting' and service_id is not null", "brand_id service_id"),
                        ("where outcome = 'waiting' and service_id is null", "brand_id department_id")],
    "handoffs": [("where status in ('requested', 'accepted')", "ad_creative_id")],
    "sows": [("unique", "opportunity_id version")],
    "proposals": [("unique", "opportunity_id version")],
    "growth_plans": [("unique", "opportunity_id version")],
    "people_costs": [("unique", "person_id effective_from")],
    "performance_reviews": [("where status <> 'cancelled'", "person_id cycle version")],
    "seo_sites": [("unique", "brand_id domain"),
                  ("where gsc_property is not null or ga4_property_id is not null", "domain"), ("where gsc_property is not null", "gsc_property"),
                  ("where ga4_property_id is not null", "ga4_property_id")],
    "seo_keywords": [("unique", "site_id keyword")],
    "creators": [("unique", "platform handle")],
    "campaign_creators": [("unique", "campaign_id creator_id")],
    "ad_accounts": [("unique", "platform external_id")],
    "ad_campaigns": [("unique", "ad_account_id external_id")],
    "ad_creatives": [("unique", "ad_account_id external_ad_id")],
    "social_accounts": [("unique", "platform handle")],
    "brand_members": [("where to_date is null", "brand_id person_id department_id")],
    "contract_services": [("unique", "contract_id service_id")],
    "meeting_participants": [("unique", "meeting_id person_id external_email")],
    "calendar_busy": [("unique", "person_id gcal_event_id")],
    "calls": [("where meeting_id is not null", "meeting_id")],
    "interviews": [("where meeting_id is not null", "meeting_id")],
    "interview_feedback": [("unique", "interview_id person_id")],
    "access_requests": [("where status = 'pending'", "person_id scope_type scope_id")],
    "saved_views": [("where removed_at is null", "person_id page_key name")],
    "person_setup_steps": [("unique", "person_id step_code")],
    "joiner_setups": [("where status = 'draft'", "work_email")],
    "setup_requests": [("where status = 'pending'", "person_id kind scope_id")],
    "sheet_template_columns": [("unique", "template_id col_key")],
    "work_sheets": [("where status <> 'archived'", "person_id")],
    "work_sheet_columns": [("unique", "work_sheet_id col_key")],
    "work_sheet_rows": [("unique", "work_sheet_id row_key")],
    "sheet_tabs": [("unique", "file_id gid")],
    "sheet_rows": [("unique", "tab_id row_key")],
}

# --------------------------------------------------------------------------------------
# KPIs. inputs = the columns the formula reads (checked against the schema).
# --------------------------------------------------------------------------------------
KPIS = []
def K(code, role, name, formula, inputs, cadence, unit="pct", direction="up", dept=None, note=""):
    KPIS.append({"code": code, "role": role, "department": dept, "name": name, "formula": formula,
                 "inputs": inputs.split(), "cadence": cadence, "unit": unit, "direction": direction, "note": note})
# The KPIs, their names and their order are the prototype's (user decision, 28 Dec 2026). The order below is the order on
# every scorecard. What only the panel has stands after the prototype's own; its note says why it is kept.

# Founder (blueprint 4.1)
K("FND-01","founder","Company project health","Active projects by health (green / amber / red), count and percent.","projects.health projects.status","week","count")
K("FND-02","founder","On-time milestone rate","Milestones accepted on or before due_on / milestones due in the period x 100.","milestones.due_on milestones.status milestones.accepted_at","week")
K("FND-03","founder","Client health and risk","Active client brands by health; open escalation threads on brands; client issues past due.","brands.health brands.kind brands.status threads.type threads.status client_issues.due_at client_issues.resolved_at","week","count")
K("FND-04","founder","Commercial pipeline","Open opportunities by stage with expected monthly value; proposals sent and pending; wins and losses in the period.","opportunities.stage opportunities.expected_monthly_value proposals.status opportunities.won_at opportunities.lost_at_stage","week","inr")
K("FND-05","founder","Quality / acceptance trend","First-round reviews approved / first-round reviews x 100, by unit.","reviews.round reviews.decision reviews.record_type","month")
K("FND-06","founder","Management decisions closed","Decisions decided on or before required_by / decisions due in the period x 100.","decisions.required_by decisions.decided_at decisions.status","week")
K("FND-07","founder","Reporting completeness","Departments whose weekly summary was on time / departments due x 100.","department_summaries.week_start department_summaries.is_late","week")
# Business Head (4.2)
K("BH-01","business_head","Business-unit delivery","On-time accepted milestones across units / milestones due x 100, per unit.","milestones.due_on milestones.accepted_at projects.unit_id","week")
K("BH-02","business_head","Department update compliance","Complete weekly summaries on time / departments due x 100.","department_summaries.submitted_at department_summaries.is_late","week")
K("BH-03","business_head","Cross-team dependency closure","Handoffs accepted by due_on / handoffs due x 100.","handoffs.due_on handoffs.accepted_at handoffs.status","week")
K("BH-04","business_head","Escalation closure","Escalation threads resolved within the escalation SLA / escalations due x 100.","threads.type threads.created_at threads.resolved_at","week")
K("BH-05","business_head","Client delivery health","Active brands by health with their overdue tasks.","brands.health tasks.due_at tasks.status tasks.brand_id","week","count")
K("BH-06","business_head","Decision follow-through","Tasks created from decisions closed by due_at / such tasks due x 100.","tasks.source tasks.due_at tasks.closed_at","week")
# Digital Marketing Head (4.2A)
K("DMH-01","digital_marketing_head","Agency delivery health","Agency client brands by health and overdue commitments.","brands.health contract_services.service_id services.unit_id tasks.due_at","week","count")
K("DMH-02","digital_marketing_head","Agency milestone delivery","Agency milestones accepted on time / due x 100.","milestones.due_on milestones.accepted_at projects.unit_id","week")
K("DMH-03","digital_marketing_head","Integrated campaign handoffs","Handoffs between Agency departments accepted by due_on / due x 100.","handoffs.from_department_id handoffs.to_department_id handoffs.accepted_at handoffs.due_on","week")
K("DMH-04","digital_marketing_head","Client reporting completion","Agency client reports sent by due_at / reports due x 100.","client_reports.due_at client_reports.sent_at client_reports.service_code","month")
K("DMH-05","digital_marketing_head","Agency quality trend","First-pass approval across Agency departments, by department.","reviews.round reviews.decision tasks.department_id","month")
K("DMH-06","digital_marketing_head","Client issue resolution","Agency client issues resolved by due_at / due x 100.","client_issues.due_at client_issues.resolved_at client_issues.department_id","week")
K("DMH-07","digital_marketing_head","Service performance visibility","Active Agency SOW lines with a goal_metric and a monthly report showing the outcome / active lines x 100. Unlike metrics are never combined.","sow_items.goal_metric client_reports.summary","month")
# Operations Head (4.3)
K("OPS-01","operations_head","Delivery visibility","Active projects with owner, status, next milestone and target end / active projects x 100.","projects.owner_id projects.status projects.next_milestone_id projects.target_end_on","week")
K("OPS-02","operations_head","Cross-department handoffs","Handoffs accepted within SLA / handoffs due x 100.","handoffs.accepted_at handoffs.due_on","week")
K("OPS-03","operations_head","Blocker ageing","Open blockers by age band (0-2, 3-7, 8+ days) and severity.","blockers.status blockers.created_at blockers.severity","day","count","down")
K("OPS-04","operations_head","Overdue work trend","Tasks past due by department and reason, vs previous period.","tasks.due_at tasks.status tasks.department_id tasks.blocked_reason","week","count","down")
K("OPS-05","operations_head","Update discipline","Team Leads with weekly summaries on time / Team Leads due x 100.","department_summaries.is_late department_summaries.submitted_by","week")
K("OPS-06","operations_head","Process improvement closure","Improvement tasks closed by due_at / due x 100.","tasks.source tasks.closed_at tasks.due_at","month")
# HR (4.4)
K("HR-01","hr","Employee record completeness","Active people with all required fields / active people x 100.","people.employment_status people.manager_id people.department_id people.designation people.joined_on","month")
K("HR-02","hr","Onboarding checklist completion","Joiner checklist items done by due_on / items due x 100.","employee_onboarding_items.due_on employee_onboarding_items.done_at","month")
K("HR-03","hr","Leave processing SLA","Leave requests decided within the SLA / requests due x 100.","leave_requests.created_at leave_requests.decided_at","month")
K("HR-04","hr","Appraisal completion","Reviews completed by due_on / reviews scheduled x 100.","performance_reviews.due_on performance_reviews.completed_at","cycle")
K("HR-05","hr","Employee query resolution","HR requests resolved by due_at / due x 100.","hr_requests.due_at hr_requests.resolved_at","month")
K("HR-06","hr","Training / policy acknowledgement","Acknowledged / assigned x 100.","policy_acknowledgements.assigned_on policy_acknowledgements.acknowledged_at","month")
# Sales (4.5)
K("SAL-01","sales_head","Qualified leads","Opportunities qualified in the period.","opportunities.qualification opportunities.created_at","week","count")
K("SAL-02","sales_head","First-response SLA","New leads with first_contacted_at within the SLA (settings, 4 working hours) / new leads x 100.","opportunities.created_at opportunities.first_contacted_at","week")
K("SAL-03","sales_head","C1 to C2 progression","Opportunities with a completed C2 / opportunities with a completed C1 x 100 (same cohort).","calls.kind calls.status calls.opportunity_id","month")
K("SAL-04","sales_head","C2 to proposal rate","Proposals sent / opportunities with a completed C2 x 100.","proposals.sent_at calls.kind calls.status","month")
K("SAL-05","sales_head","Proposal win rate","Opportunities reaching payment / proposals sent, same cohort x 100.","opportunities.won_at proposals.sent_at","month")
K("SAL-06","sales_head","Revenue booked","Sum of signed contract value in the period (monthly fee x term + one-time fee).","contracts.signed_on contracts.monthly_fee contracts.term_months contracts.one_time_fee","month","inr")
K("SAL-07","sales_head","CRM completeness","Open opportunities with owner, next_action, expected value and follow_up_on / open x 100.","opportunities.owner_id opportunities.next_action opportunities.expected_monthly_value opportunities.follow_up_on","week")
K("SAL-08","sales_exec","Own pipeline movement","Own opportunities that moved stage in the week / own open opportunities x 100.","opportunity_stage_history.changed_at opportunities.owner_id","week", note="Only in the panel: the prototype has no Sales executive, who would have no scorecard without it.")
# Sales Operations (4.5A)
K("SOP-01","sales_ops","Lead assignment accuracy","Leads assigned within the routing SLA (settings, 2 working hours) and not reassigned for wrong owner / leads due x 100.","opportunities.created_at opportunities.owner_assigned_at","week")
K("SOP-02","sales_ops","CRM completeness","Open leads with contact, source, owner, stage and next action / open leads x 100.","opportunities.contact_email opportunities.source opportunities.owner_id opportunities.next_action","week")
K("SOP-03","sales_ops","Duplicate lead rate","Leads marked duplicate / new leads x 100.","opportunities.duplicate_of opportunities.created_at","month","pct","down")
K("SOP-04","sales_ops","Follow-up queue accuracy","Due follow-ups with an owner and date / follow-ups due x 100.","opportunities.follow_up_on opportunities.owner_id","week")
K("SOP-05","sales_ops","Sales reporting timeliness","Sales Operations weekly summary on time / weeks x 100.","department_summaries.is_late","week", note="Off the scorecards since 28 Dec 2026: Sales Operations writes no weekly summary (user decision).")
# Account Manager (4.6) + v1 additions
K("AM-01","account_manager","Call logging compliance","Calls with notes submitted by end of the call day / calls held x 100.","calls.held_at calls.notes_submitted_at","week")
K("AM-02","account_manager","C1 discovery completeness","Completed C1 calls with every required form field / C1 calls held x 100.","calls.kind calls.notes_complete","week")
K("AM-03","account_manager","C1 to C2 progression","Own opportunities with C2 scheduled or completed / own completed C1 x 100.","calls.kind calls.status opportunities.account_manager_id","month")
K("AM-04","account_manager","Proposal coordination SLA","Proposal briefs sent to Team Leads within 2 working days of C2 / briefs due x 100.","proposals.brief_sent_at calls.held_at","week")
K("AM-05","account_manager","Proposal follow-up discipline","Open proposals with a future follow_up_due_on and a logged latest outcome / open proposals x 100.","proposals.follow_up_due_on proposals.last_follow_up_at proposals.status","week")
K("AM-06","account_manager","Onboarding completeness","Onboarding items done or not applicable (with reason) / required items x 100.","onboarding_items.status onboarding_items.na_reason","cycle")
K("AM-07","account_manager","Client query response SLA","Client issues responded by due_at / due x 100.","client_issues.responded_at client_issues.due_at","month")
K("AM-08","account_manager","Client review completion","Account reviews held by next_review_on / reviews due x 100.","brands.next_review_on calls.kind calls.held_at","month")
K("AM-09","account_manager","Invoices sent on time","Monthly invoices sent by the 5th / invoices due x 100.","invoices.period_month invoices.sent_on invoices.kind","month", note="Only in the panel: the Account Manager sends the monthly invoices, by the 5th.")
K("AM-10","account_manager","SOW signed on time","SOWs signed within 3 days of payment / SOWs due x 100.","sows.signed_on opportunities.won_at","month", note="Only in the panel: the Account Manager gets the SOW signed after payment.")
# Talent (4.7)
K("TAL-01","talent","Requisition intake completeness","Open requisitions with role, skills, urgency, owner and approval / open x 100.","requisitions.role_title requisitions.skills requisitions.urgency requisitions.approved_by","week")
K("TAL-02","talent","Time to shortlist","Days from approval to first shortlist (median).","requisitions.approved_at requisitions.first_shortlist_on","cycle","days","down")
K("TAL-03","talent","Shortlist quality","Candidates accepted for interview / candidates submitted x 100.","candidates.stage candidate_stages.to_stage","month")
K("TAL-04","talent","Interview coordination","Interviews scheduled by the agreed date / requested x 100.","interviews.wanted_by meetings.kind meetings.starts_at","week")
K("TAL-05","talent","Offer acceptance","Offers accepted / offers issued x 100.","candidates.offer_issued_on candidates.offer_accepted","month")
K("TAL-06","talent","Joining completion","Joined / accepted offers x 100.","candidates.offer_accepted candidates.joined","month")
# Team Lead common (4.8)
K("TL-01","team_lead","Department milestone delivery","Department milestones accepted on time / due x 100.","milestones.due_on milestones.accepted_at projects.department_id","week")
K("TL-02","team_lead","Department task closure","Department tasks approved or closed by due_at / due x 100, effort-weighted.","tasks.department_id tasks.due_at tasks.approved_at tasks.closed_at tasks.effort","week")
K("TL-03","team_lead","First-pass quality","First-round reviews approved / first-round reviews x 100.","reviews.round reviews.decision","month")
K("TL-04","team_lead","Department update completeness","Team daily updates on time / updates due (working days of people with daily_update_required) x 100.","daily_updates.work_date daily_updates.is_late people.daily_update_required people.working_days holidays.day","week")
K("TL-05","team_lead","Blocker ownership","Open blockers with owner, impact, next action and review date / open blockers x 100.","blockers.owner_id blockers.impact blockers.next_action blockers.review_on","day")
K("TL-06","team_lead","Review turnaround","Submissions reviewed within the review SLA (settings, 1 working day) / submissions due x 100.","reviews.submitted_at reviews.decided_at","week")
K("TL-07","team_lead","Client / stakeholder feedback","Feedback threads and client issues for the department, open and closed (trend; not scored).","threads.type threads.department_id client_issues.department_id","month","count")
# Social (4.9)
K("SOC-01","team_lead","Content calendar adherence","Approved items published on the planned date / approved items due x 100.","content_items.planned_publish_at content_items.published_at content_items.status","week","pct","up","social_media")
K("SOC-02","team_lead","Content delivery","Items approved by their deadline (planned_publish_at minus 1 day) / items due x 100.","content_items.status content_items.planned_publish_at","week","pct","up","social_media")
K("SOC-03","team_lead","First-pass creative approval","First-round content reviews approved / first-round reviews x 100.","reviews.record_type reviews.round reviews.decision","month","pct","up","social_media")
K("SOC-04","team_lead","Platform performance","Reach, engagement rate, saves, shares and clicks vs the brand's trailing 90-day baseline, per platform (never combined).","social_metrics_daily.reach social_metrics_daily.engagements social_metrics_daily.saves social_metrics_daily.shares social_metrics_daily.link_clicks","month","ratio","up","social_media")
K("SOC-05","team_lead","Account reporting","Social client reports sent on time / due x 100.","client_reports.sent_at client_reports.due_at","month","pct","up","social_media")
K("SOC-06","team_lead","Publishing accuracy","Published items without a wrong copy, asset, tag or time / published x 100.","content_items.publish_correct content_items.published_at","month","pct","up","social_media")
# Performance ads (4.10)
K("ADS-01","team_lead","Campaign launch adherence","Campaigns launched by planned_launch_on / campaigns scheduled x 100.","ad_campaigns.planned_launch_on ad_campaigns.launched_on","week","pct","up","performance_ads")
K("ADS-02","team_lead","Budget pacing","Month-to-date spend / (monthly_budget x days elapsed / days in month). Beside it the last whole day against the approved daily caps. Shown with reason when outside 80-110%.","ad_metrics_daily.spend ad_accounts.monthly_budget ad_accounts.daily_cap","week","ratio","up","performance_ads")
K("ADS-03","team_lead","CPL / CPR","Spend / qualified leads for accounts that want leads (platform leads when the client CRM is not connected; marked as such); spend / purchases or defined results for the others. Each platform and kind of result apart, never added.","ad_metrics_daily.spend ad_metrics_daily.qualified_leads ad_metrics_daily.leads ad_metrics_daily.purchases ad_metrics_daily.results","week","inr","down","performance_ads")
K("ADS-04","team_lead","CPA","Spend / purchases or defined results.","ad_metrics_daily.spend ad_metrics_daily.purchases ad_metrics_daily.results","week","inr","down","performance_ads", note="Off the scorecards since 28 Dec 2026: it is one half of CPL / CPR (ADS-03), as in the prototype.")
K("ADS-05","team_lead","ROAS","Sum of attributed revenue / sum of spend, for sales-objective accounts with reliable revenue.","ad_metrics_daily.revenue ad_metrics_daily.spend ad_accounts.objective","month","ratio","up","performance_ads")
K("ADS-06","team_lead","Tracking health","Priority campaigns whose latest check has pixel, CAPI and events ok / priority campaigns checked x 100.","tracking_checks.pixel_ok tracking_checks.capi_ok tracking_checks.events_ok ad_campaigns.priority","week","pct","up","performance_ads")
K("ADS-07","team_lead","Optimization evidence","Change-log entries with reason and result per active account per week.","ad_change_log.reason ad_change_log.result ad_change_log.at","week","count","up","performance_ads")
# SEO (4.11)
K("SEO-01","team_lead","Technical issue closure","Priority issues agreed for the month and fixed / agreed x 100.","seo_issues.priority seo_issues.agreed_for_month seo_issues.status seo_issues.fixed_on","month","pct","up","seo")
K("SEO-02","team_lead","Organic clicks / sessions","Organic clicks and sessions vs baseline (same month last year where available, else trailing 3 months).","seo_metrics_daily.clicks seo_metrics_daily.organic_sessions","month","ratio","up","seo")
K("SEO-03","team_lead","Organic conversions","Organic key events in the period.","seo_metrics_daily.organic_conversions","month","count","up","seo")
K("SEO-04","team_lead","Keyword visibility","Tracked keywords at or above target_position / tracked keywords x 100.","seo_keywords.current_position seo_keywords.target_position","month","pct","up","seo")
K("SEO-05","team_lead","Content delivery","SEO department content tasks closed by due_at / due x 100.","tasks.department_id tasks.due_at tasks.closed_at","week","pct","up","seo")
K("SEO-06","team_lead","SEO reporting","SEO client reports sent on time with summary / due x 100.","client_reports.service_code client_reports.sent_at client_reports.summary","month","pct","up","seo")
# Influencer (4.12)
K("INF-01","team_lead","Creator shortlist acceptance","Creators accepted by the client / creators submitted x 100.","campaign_creators.status","cycle","pct","up","influencer")
K("INF-02","team_lead","Outreach response rate","Creators who responded / creators contacted x 100.","creator_outreach.responded","week","pct","up","influencer")
K("INF-03","team_lead","Deliverable on-time rate","Content received by due_on / due x 100.","campaign_creators.due_on campaign_creators.received_on","cycle","pct","up","influencer")
K("INF-04","team_lead","Content compliance","Live content with disclosure and approval / content reviewed x 100.","campaign_creators.disclosure_ok campaign_creators.approved","cycle","pct","up","influencer")
K("INF-05","team_lead","Campaign outcome","Reach, engagements, clicks and leads vs the campaign objective.","campaign_creators.reach campaign_creators.engagements campaign_creators.clicks campaign_creators.leads influencer_campaigns.objective","cycle","count","up","influencer")
K("INF-06","team_lead","Rights and usage completeness","Assets with usage_rights_until and rights_doc_url / assets needing rights x 100.","campaign_creators.usage_rights_until campaign_creators.rights_doc_url","cycle","pct","up","influencer")
# Studio (4.13)
K("STU-07","team_lead","Package delivery this month","Studio deliverables delivered this month / deliverables committed for the month in the SOWs x 100. More than was agreed on one line never makes up for another.","monthly_deliverables.month monthly_deliverables.planned_qty monthly_deliverables.delivered_qty monthly_deliverables.correction_qty sow_items.service_id services.unit_id","month","pct","up","studio")
K("STU-02","team_lead","Production brief readiness","Shoots with brief_ready_at before shoot_date / shoots due x 100.","studio_items.brief_ready_at studio_items.shoot_date","cycle","pct","up","studio")
K("STU-03","team_lead","Asset delivery turnaround","Median days from shoot_date to delivered_on.","studio_items.shoot_date studio_items.delivered_on","cycle","days","down","studio")
K("STU-08","team_lead","Creative replacement turnaround","Tired ads paused or replaced within the agreed days (settings, 5 working days) / tired ads whose days are over x 100.","ad_creatives.fatigued ad_creatives.status alerts.first_seen_at alerts.resolved_at","week","pct","up","studio")
K("STU-05","team_lead","Re-shoot / rework rate","Items with rework from internal error / items delivered x 100.","studio_items.rework studio_items.delivered_on","month","pct","down","studio")
K("STU-06","team_lead","File handover completeness","Delivered items with handover_ok and asset_url / delivered x 100.","studio_items.handover_ok studio_items.asset_url","cycle","pct","up","studio")
K("STU-01","team_lead","Shoot schedule adherence","Shoots delivered past the shoot stage on shoot_date / shoots scheduled x 100.","studio_items.type studio_items.shoot_date studio_items.stage","week","pct","up","studio", note="Only in the panel: shows shoots that slip before the delivery does.")
K("STU-04","team_lead","First-pass asset approval","First-round studio reviews approved / first-round reviews x 100.","reviews.record_type reviews.round reviews.decision","month","pct","up","studio", note="Only in the panel: first internal review of Studio work; TL-03 counts all reviews of the department.")
# AI (4.14)
K("AI-01","team_lead","Milestone acceptance","AI milestones accepted / due x 100.","milestones.status milestones.due_on projects.department_id","week","pct","up","ai")
K("AI-07","team_lead","Proposal approval time","Longest wait, in days, of the department's proposals that wait for internal approval, and how many wait.","projects.waiting_since projects.status projects.department_id","week","days","down","ai")
K("AI-03","team_lead","Evaluation quality","Latest evaluation value vs target per metric.","evaluations.metric evaluations.value evaluations.target","month","ratio","up","ai")
K("AI-04","team_lead","Critical defect trend","Open critical and high defects by age.","defects.severity defects.status defects.reported_on","week","count","down","ai")
K("AI-05","team_lead","Deployment reliability","Releases without rollback or incident / releases x 100.","releases.rolled_back releases.caused_incident","month","pct","up","ai")
K("AI-06","team_lead","Documentation completeness","Projects with docs_complete at milestone / projects due x 100.","projects.docs_complete","cycle","pct","up","ai")
K("AI-02","team_lead","Feature acceptance rate","AI department tasks approved first time / submitted for review x 100.","tasks.first_pass tasks.department_id","cycle","pct","up","ai", note="Only in the panel: AI work that needs no second round, from the same reviews.")
# Tech (4.15)
K("TEC-01","team_lead","Sprint / milestone completion","Accepted planned work items / planned items due x 100.","milestones.status tasks.status tasks.department_id","cycle","pct","up","tech")
K("TEC-02","team_lead","Defect resolution SLA","Priority defects resolved by due_on / due x 100.","defects.due_on defects.resolved_on defects.severity","week","pct","up","tech")
K("TEC-03","team_lead","Release success","Releases without rollback or critical incident / releases x 100.","releases.rolled_back releases.caused_incident","month","pct","up","tech")
K("TEC-07","team_lead","SaaS accounts live","Client brands with a running contract line for the SaaS product (Kiganto CRM).","contract_services.service_id contract_services.start_on contract_services.end_on contracts.status contracts.brand_id","month","count","up","tech")
K("TEC-05","team_lead","Change failure rate","Releases causing rollback or incident / releases x 100.","releases.rolled_back releases.caused_incident","month","pct","down","tech")
K("TEC-06","team_lead","Technical documentation","Projects with docs_complete / projects requiring docs x 100.","projects.docs_complete","cycle","pct","up","tech")
K("TEC-04","team_lead","Production incidents","Incidents by severity with median time to restore.","incidents.severity incidents.started_at incidents.restored_at","month","count","down","tech", note="Only in the panel: incidents in production and the time to restore, which no other KPI counts.")
# Every employee (4.16) + what they need for their own work
K("EMP-01","employee","Assigned work closure","Own tasks approved or closed by due_at / own tasks due x 100, effort-weighted.","tasks.assignee_id tasks.due_at tasks.closed_at tasks.approved_at tasks.effort","week")
K("EMP-02","employee","Delivery timeliness","Own tasks submitted by due_at / due x 100.","tasks.submitted_at tasks.due_at","month")
K("EMP-03","employee","Work quality","First-pass rate on own reviewed work, plus average reviewer score where given.","tasks.first_pass reviews.score","month")
K("EMP-04","employee","Update completeness","Daily updates submitted by the cut-off / working days due x 100.","daily_updates.work_date daily_updates.is_late people.working_days holidays.day","week")
K("EMP-05","employee","Ownership and handoff","Handoffs and closed tasks with notes, links and next action / due x 100.","handoffs.notes_complete tasks.deliverable_url","month")
K("EMP-07","employee","Late work","Own tasks past due and not finished.","tasks.assignee_id tasks.due_at tasks.status tasks.approved_at tasks.closed_at","week","count","down",note="Only in the panel. User decision, 28 Dec 2026: an employee sees what helps them in their own work.")
K("EMP-08","employee","Open issues and blockers","Open blockers on own work or to resolve, own open defects and own open client issues, each by kind.","blockers.status blockers.owner_id blockers.raised_by blockers.task_id defects.owner_id defects.status client_issues.owner_id client_issues.status","week","count","down",note="Only in the panel. User decision, 28 Dec 2026: an employee sees what helps them in their own work.")
K("EMP-09","employee","Health of my projects","Running projects the person owns, is a member of or has open tasks in: green / all of them, by health.","projects.health projects.status projects.owner_id project_members.person_id tasks.project_id tasks.assignee_id","week","count",note="Only in the panel. User decision, 28 Dec 2026: an employee sees what helps them in their own work.")
K("EMP-06","employee","Remark response","Remarks assigned to the person answered or done before due_at / remarks assigned x 100.","threads.assignee_id threads.due_at threads.status thread_messages.created_at","week", note="Only in the panel: remarks that wait for this person.")
# Portal Admin
K("ADM-01","portal_admin","Login mapping coverage","Active people whose company account is linked to exactly one record and role (they signed in) / active people x 100.","people.auth_user_id people.role people.employment_status","week")
K("ADM-02","portal_admin","Pending access requests","Requests for access that wait for a decision. A sign-in of an unknown account is refused and not kept.","access_requests.status access_requests.created_at","day","count","down")
K("ADM-03","portal_admin","Platform connections healthy","Ad and social accounts with a working connection / accounts in use x 100.","ad_accounts.connection_status ad_accounts.archived_at social_accounts.connection_status","day")
K("ADM-04","portal_admin","Access review completion","Role assignments reviewed this quarter / active assignments x 100. The panel has no register of access reviews yet, so there is no number.","people.role","quarter")
K("ADM-05","portal_admin","Leaver access removal","People whose exit was recorded by the end of their last day, when the panel closes their access / people who left x 100.","people.exit_on people.employment_status","month")

# Where the evidence comes from, and how often it is looked at, in the prototype's words (the tile shows the first of two
# cadences; the numbers are worked out every night). Budget pacing is "Hourly / weekly" there: the panel counts whole days.
KPI_WORDS = {
    "FND-01": ("Project and milestone records", "Weekly"),
    "FND-02": ("Project and deliverable records", "Weekly / monthly"),
    "FND-03": ("Account Manager updates and issue records", "Weekly"),
    "FND-04": ("Sales and Account Management CRM", "Weekly"),
    "FND-05": ("Review and approval records", "Monthly"),
    "FND-06": ("Decision and action register", "Weekly"),
    "FND-07": ("Department update register", "Daily / weekly"),
    "BH-01": ("Project milestones", "Weekly"),
    "BH-02": ("Department summaries", "Weekly"),
    "BH-03": ("Dependency and blocker register", "Weekly"),
    "BH-04": ("Escalation records", "Weekly"),
    "BH-05": ("Account Manager and project data", "Weekly"),
    "BH-06": ("Management action register", "Weekly"),
    "DMH-01": ("Agency project and client records", "Weekly"),
    "DMH-02": ("Social, Ads, SEO and Influencer milestones", "Weekly"),
    "DMH-03": ("Campaign and dependency records", "Weekly"),
    "DMH-04": ("Account and reporting register", "Monthly"),
    "DMH-05": ("Approval records", "Monthly"),
    "DMH-06": ("Client issue and escalation log", "Weekly"),
    "DMH-07": ("Platform insights, SEO reports, client records", "Monthly"),
    "OPS-01": ("Project records", "Weekly"),
    "OPS-02": ("Task dependency and handoff records", "Weekly"),
    "OPS-03": ("Blocker register", "Daily"),
    "OPS-04": ("Task records", "Daily / weekly"),
    "OPS-05": ("Department update records", "Weekly"),
    "OPS-06": ("Improvement register", "Monthly"),
    "HR-01": ("Employee master", "Monthly"),
    "HR-02": ("Employee onboarding records", "Per joining / monthly"),
    "HR-03": ("Leave register", "Monthly"),
    "HR-04": ("Performance review module", "Quarterly"),
    "HR-05": ("HR request register", "Monthly"),
    "HR-06": ("Training and policy records", "Monthly"),
    "SAL-01": ("Lead and opportunity records", "Weekly"),
    "SAL-02": ("Lead activity timestamps", "Daily / weekly"),
    "SAL-03": ("Call and opportunity stages", "Monthly"),
    "SAL-04": ("Opportunity stage history", "Monthly"),
    "SAL-05": ("Proposal and contract records", "Monthly / quarterly"),
    "SAL-06": ("Approved commercial records", "Monthly"),
    "SAL-07": ("Opportunity records", "Weekly"),
    "SAL-08": ("Opportunity stage history", "Weekly"),
    "SOP-01": ("Lead assignment history", "Weekly"),
    "SOP-02": ("CRM records", "Weekly"),
    "SOP-03": ("CRM duplicate checks", "Monthly"),
    "SOP-04": ("Follow-up scheduler", "Daily / weekly"),
    "SOP-05": ("Sales reporting register", "Weekly"),
    "AM-01": ("Call log and meeting records", "Weekly"),
    "AM-02": ("C1 call form", "Weekly"),
    "AM-03": ("Opportunity stage history", "Monthly"),
    "AM-04": ("Proposal workflow", "Weekly"),
    "AM-05": ("Proposal records", "Weekly"),
    "AM-06": ("Client onboarding checklist", "Per new client"),
    "AM-07": ("Client communication log", "Monthly"),
    "AM-08": ("Client review records", "Monthly / quarterly"),
    "AM-09": ("Invoices", "Monthly"),
    "AM-10": ("SOW and payment records", "Monthly"),
    "TAL-01": ("Hiring request records", "Weekly"),
    "TAL-02": ("Recruitment pipeline", "Per requisition"),
    "TAL-03": ("Candidate stage history", "Monthly"),
    "TAL-04": ("Interview calendar", "Weekly"),
    "TAL-05": ("Offer records", "Monthly"),
    "TAL-06": ("Joining and onboarding records", "Monthly"),
    "TL-01": ("Department projects and milestones", "Weekly"),
    "TL-02": ("Department task board", "Weekly"),
    "TL-03": ("Review and approval records", "Monthly"),
    "TL-04": ("Daily and weekly updates", "Daily / weekly"),
    "TL-05": ("Blocker register", "Daily"),
    "TL-06": ("Deliverable review records", "Weekly"),
    "TL-07": ("Client and internal feedback", "Monthly"),
    "SOC-01": ("Content calendar and publishing status", "Weekly"),
    "SOC-02": ("Task and deliverable records", "Weekly"),
    "SOC-03": ("Approval history", "Monthly"),
    "SOC-04": ("Platform insights import", "Monthly"),
    "SOC-05": ("Client report register", "Monthly"),
    "SOC-06": ("Publishing QA checklist", "Monthly"),
    "ADS-01": ("Campaign launch checklist", "Weekly"),
    "ADS-02": ("Meta and Google Ads APIs", "Daily / weekly"),
    "ADS-03": ("Meta and Google Ads APIs, CRM", "Daily / weekly"),
    "ADS-04": ("Meta and Google Ads APIs", "Weekly"),
    "ADS-05": ("Ad platforms and store revenue", "Daily / monthly"),
    "ADS-06": ("Tracking QA checklist", "Weekly"),
    "ADS-07": ("Campaign change log", "Weekly"),
    "SEO-01": ("SEO audit and issue tracker", "Monthly"),
    "SEO-02": ("Search Console / Analytics", "Monthly"),
    "SEO-03": ("Analytics and CRM", "Monthly"),
    "SEO-04": ("Rank tracking report", "Monthly"),
    "SEO-05": ("Content task board", "Weekly"),
    "SEO-06": ("SEO report register", "Monthly"),
    "INF-01": ("Creator pipeline", "Per campaign"),
    "INF-02": ("Outreach log", "Weekly"),
    "INF-03": ("Campaign deliverable tracker", "Per campaign"),
    "INF-04": ("Content approval checklist", "Per campaign"),
    "INF-05": ("Platform and campaign reports", "Per campaign"),
    "INF-06": ("Creator agreements and asset records", "Per campaign"),
    "STU-07": ("Studio package tracker", "Weekly"),
    "STU-02": ("Production brief checklist", "Per shoot"),
    "STU-03": ("Shoot and deliverable timestamps", "Per shoot"),
    "STU-08": ("Ads creative flags and studio tasks", "Weekly"),
    "STU-05": ("QA and issue records", "Monthly"),
    "STU-06": ("File checklist and Drive links", "Per project"),
    "STU-01": ("Shoot plan and stages", "Weekly"),
    "STU-04": ("Approval history", "Monthly"),
    "AI-01": ("Milestone and acceptance records", "Weekly"),
    "AI-07": ("AI & Tech project log", "Weekly"),
    "AI-03": ("Evaluation runs and test datasets", "Per release / monthly"),
    "AI-04": ("Bug tracker", "Weekly"),
    "AI-05": ("Deployment and incident logs", "Monthly"),
    "AI-06": ("Documentation checklist", "Per milestone"),
    "AI-02": ("Task reviews", "Per sprint"),
    "TEC-01": ("Sprint and project tracker", "Per sprint"),
    "TEC-02": ("Issue tracker", "Weekly"),
    "TEC-03": ("Deployment records", "Monthly"),
    "TEC-07": ("CRM subscription records", "Monthly"),
    "TEC-05": ("Deployment log", "Monthly"),
    "TEC-06": ("Repository documentation checklist", "Per release"),
    "TEC-04": ("Incident log", "Monthly"),
    "EMP-01": ("Task records", "Weekly / monthly"),
    "EMP-02": ("Task and deliverable timestamps", "Monthly"),
    "EMP-03": ("Review records", "Monthly"),
    "EMP-04": ("Daily updates and task notes", "Weekly"),
    "EMP-05": ("Task handoff checklist", "Monthly"),
    "EMP-07": ("Task records", "Daily / weekly"),
    "EMP-08": ("Blockers, defects and client issues", "Daily / weekly"),
    "EMP-09": ("Project records", "Daily / weekly"),
    "EMP-06": ("Remarks", "Weekly"),
    "ADM-01": ("Identity provider and employee master", "Weekly"),
    "ADM-02": ("Access requests in the panel", "Daily"),
    "ADM-03": ("Connections of ad and social accounts", "Daily"),
    "ADM-04": ("No register yet", "Quarterly"),
    "ADM-05": ("Exit records", "Monthly"),
}
# On no scorecard any more. The definition and its old numbers stay (nothing is deleted).
KPI_RETIRED = ("SOP-05", "ADS-04")
for _n, _k in enumerate(KPIS, 1):
    _k["evidence"], _k["cadence_text"] = KPI_WORDS[_k["code"]]
    _k["sort"], _k["retired"] = _n * 10, _k["code"] in KPI_RETIRED
KPIS_LIVE = [k for k in KPIS if not k["retired"]]

# --------------------------------------------------------------------------------------
# Alert rules. inputs are checked against the schema.
# --------------------------------------------------------------------------------------
ALERTS = []
def A(code, module, name, condition, first_to, escalation, severity, schedule, clears, inputs, params=None):
    ALERTS.append({"code": code, "module": module, "name": name, "condition": condition, "first_to": first_to,
                   "escalation": escalation, "severity": severity, "schedule": schedule, "clears_when": clears,
                   "inputs": inputs.split(), "params": params or {}})

A("task_overdue","Work","Task overdue","due_at passed and status not in approved, closed, cancelled.","Assignee","Team Lead after 3 days; Business Head and Founder after 7.","medium; high after 3 days","Every 15 min","Task approved, closed or cancelled, or due date moved (audited).","tasks.due_at tasks.status tasks.assignee_id",{"tl_after_days":3,"top_after_days":7})
A("task_blocked","Work","Task blocked too long","status = blocked for more than 3 days.","Assignee and Team Lead","Business Head","high","Every 15 min","Status leaves blocked.","tasks.status task_events.at",{"days":3})
A("task_review_waiting","Work","Review waiting","Submitted and not reviewed within the review SLA.","Reviewer","Team Lead after 2 working days.","medium","Every 15 min","A review decision is recorded.","tasks.submitted_at tasks.reviewed_at tasks.reviewer_id",{"working_days":1})
A("daily_update_missing","Work","Daily update missing","No daily update by the cut-off on a working day for someone who must submit.","Person (reminder 12:30)","Team Lead next morning 09:30.","low","12:30 reminder, 18:30 mark","Update submitted.","daily_updates.work_date people.daily_update_required people.working_days holidays.day")  # cut-off and reminder: settings.daily_update_cutoff and daily_update_reminder (P1-T15 round 2, one source)
A("weekly_summary_missing","Work","Weekly summary missing","Team Lead has not submitted the weekly department summary by Monday 11:00.","Team Lead","Operations Head or Digital Marketing Head, then Business Head.","medium","Monday 11:00","Summary submitted.","department_summaries.week_start department_summaries.submitted_at")  # due: settings.weekly_summary_due (P1-T15 round 2, one source)
A("blocker_unowned","Work","Blocker without owner or review date","Open blocker missing owner, next action or review date for 24 hours.","Team Lead","Operations Head","medium","Hourly","Fields filled or blocker resolved.","blockers.owner_id blockers.next_action blockers.review_on blockers.status",{"hours":24})
A("handoff_not_accepted","Work","Handoff not accepted","Handoff requested and not accepted within 1 working day, or past due_on.","Receiving Team Lead; for Sales and Sales Operations the Head of Sales","Operations Head","medium","Hourly","Accepted, declined or done.","handoffs.status handoffs.due_on handoffs.created_at",{"working_days":1})
A("remark_overdue","Collaboration","Remark not answered","Thread with an assignee past due_at with status open or reopened.","Assignee","Their manager after 24 hours; the raiser sees it as overdue.","medium; high for escalation type","Every 15 min","Assignee replies, marks done, or the raiser resolves.","threads.due_at threads.status threads.assignee_id",{"manager_after_hours":24})
A("decision_overdue","Management","Decision overdue","Open decision past required_by, or a deferred one past its new day.","Decider","Founder (if the decider is the Business Head).","high","Daily 09:00","Decided, deferred with a new date, or cancelled.","decisions.required_by decisions.status decisions.decider_id")
A("call_unclaimed","Sales","Call with no owner","C1, C2 or growth-plan call within 24 hours with no owner.","Head of Sales","Business Head after 4 hours.","high","Hourly","Someone claims it.","calls.scheduled_at calls.owner_id calls.kind",{"hours":24})
A("call_notes_missing","Sales","Call notes missing","Call held and notes not complete by the end of that day.","Call owner","Head of Sales next morning.","medium","20:00 daily","notes_complete true.","calls.held_at calls.notes_complete calls.owner_id")
A("deal_stuck","Sales","Deal stuck in a stage","More than 7 days in the same stage (stages lead to sow).","Lead owner or Account Manager","Head of Sales","medium","Daily 09:00","Stage changes.","opportunities.stage opportunities.stage_entered_at",{"days":7})
A("growth_plan_missing","Sales","Growth plan not recorded","In growth_plan stage for 3 days without a growth plan record.","Account Manager","Head of Sales","medium","Daily 09:00","Growth plan recorded.","opportunities.stage growth_plans.opportunity_id",{"days":3})
A("proposal_followup_due","Sales","Proposal not followed up","Proposal sent and follow_up_due_on passed with no follow-up logged.","Proposal owner (daily)","Head of Sales after 7 days.","medium","Daily 09:00","A follow-up is logged or the proposal is decided.","proposals.sent_at proposals.follow_up_due_on proposals.last_follow_up_at",{"head_after_days":7})
A("proposal_approval_waiting","Sales","Project waiting for approval","AI/Tech project waiting more than 3 days for internal approval.","Approver","Business Head","medium","Daily 09:00","Approved or returned.","projects.status projects.waiting_since projects.approver_id",{"days":3})
A("sow_approval_waiting","Sales","SOW waiting for approval","SOW sent for approval more than 3 days ago and not approved.","Business Head","Founder","medium","Daily 09:00","Approved, changed or withdrawn.","sows.status sows.review_requested_at sows.approved_at",{"days":3})
A("sow_not_signed","Sales","SOW not signed","Payment received and SOW not written or not signed within 3 days.","Account Manager","Head of Sales","medium; high after 3 days","Daily 09:00","The latest SOW version is approved and signed.","sows.status sows.signed_on sows.approved_at opportunities.won_at",{"days":3})
A("onboarding_incomplete","Sales","Onboarding incomplete","Onboarding open more than 7 days, or kickoff within 2 days with items pending.","Account Manager","Head of Sales and the delivery Team Lead.","medium","Daily 09:00","All items done or not applicable.","onboarding_items.status onboarding_items.due_on",{"days":7})
A("invoice_not_sent","Billing","Invoice not sent","This month's invoice not sent by the 5th for an active client.","Account Manager","Head of Sales, Business Head","high","5th 10:00, then daily","Marked sent or synced as sent.","invoices.period_month invoices.sent_on brands.status brands.kind",{"day":5})
A("invoice_unpaid","Billing","Invoice unpaid","Sent invoice past due_on and not paid.","Account Manager","Business Head after 7 days; Founder after 30.","high","Daily 10:00","Paid or voided.","invoices.due_on invoices.status invoices.paid_on")
A("renewal_due","Billing","Renewal due","Contract renewal within 30 days and no account review held in the last 60 days.","Account Manager","Head of Sales","medium","Daily 09:00","Review held or contract renewed.","contracts.renewal_on calls.kind calls.held_at",{"days":30})
A("client_issue_raised","Clients","New client issue","A client issue is written down, or opened again, and nobody has answered it.","Issue owner, Business Head and Founder","None: when the answer is late, client_issue_sla takes its place.","medium","At once; every 15 min","The client is answered, the issue is cancelled, or the answer is late.","client_issues.status client_issues.severity client_issues.due_at client_issues.responded_at")
A("client_issue_sla","Clients","Client issue past SLA","Client issue not responded by due_at.","Issue owner","Account Manager, then Digital Marketing Head or Operations Head.","high","Every 15 min","Responded.","client_issues.due_at client_issues.responded_at")
A("brand_health_red","Clients","Brand turned red","Brand health set to red, or amber for 14 days.","Account Manager","Business Head and Founder","high","On change; daily","Health back to green or amber within 14 days.","brands.health brands.health_since")
A("ad_spend_cap","Performance ads","Ad spend near or over cap","Today's spend at 85% (medium) or 100% (high) of daily_cap.","Ads owner","Digital Marketing Head at 100%.","medium; high at 100%","Hourly","Next day, or cap raised.","ad_spend_intraday.spend_today ad_accounts.daily_cap",{"warn_pct":85,"over_pct":100})
A("roas_below_floor","Performance ads","ROAS below floor","Yesterday's ROAS under roas_floor on a sales-objective account with spend over 2,000 rupees.","Ads owner","Digital Marketing Head after 2 days in a row.","medium","Daily 08:00","ROAS back above the floor.","ad_metrics_daily.revenue ad_metrics_daily.spend ad_accounts.roas_floor ad_accounts.objective",{"min_spend_rupees":2000})
A("budget_pacing_off","Performance ads","Budget pacing off","Month-to-date spend outside 80-110% of pace after day 5.","Ads owner","Digital Marketing Head","medium","Daily 08:00","Back inside the band.","ad_metrics_daily.spend ad_accounts.monthly_budget",{"low_pct":80,"high_pct":110})
A("ad_account_disconnected","Performance ads","Ad account disconnected","connection_status is token_expired, access_removed, payment_issue or disconnected.","Ads owner and Portal Admin","Digital Marketing Head","high","On sync","Status back to connected.","ad_accounts.connection_status")
A("creative_fatigue","Performance ads","Creative fatigued","Frequency above 3.5 in 7 days and CTR down more than 30% week on week.","Ads owner","Performance Ads Team Lead. Studio gets the replacement brief as a handoff.","low","Daily 08:00","Ad paused or replaced.","ad_creatives.fatigued ad_creatives.status")
A("tracking_check_due","Performance ads","Tracking check due","An account with a priority campaign that is running has had no tracking check for 7 days.","Ads owner","Performance Ads Team Lead","medium","Daily 08:00","A tracking check is recorded, or no priority campaign is running.","tracking_checks.checked_on ad_campaigns.priority ad_campaigns.status",{"days":7})
A("integration_stale","Platform","Data out of date","Hourly sources older than 3 hours, daily sources older than 30 hours. Also when email stops: its service refuses us, the plan's daily limit is used up, or a colleague's address does not take email.","Portal Admin","Digital Marketing Head for ads data.","high","Every 15 min","A successful sync.","sync_runs.finished_at sync_runs.status ad_accounts.last_synced_at")
A("posts_behind_plan","Social media","Posts behind plan","Per account and month: posts that went out below those planned until yesterday by 2 or more. Planned: the calendar, or the monthly plan since the account was entered if that is higher. The month before counts for 7 more days.","Social owner","Social Team Lead after 1 day; Digital Marketing Head after 3.","medium","Daily 10:00","Back on plan.","content_items.status content_items.planned_publish_at content_items.published_at social_accounts.posts_per_month_target",{"gap":2})
A("qc_skipped","Social media","Published without QC","A post is live, scheduled or published without a passed QC.","Social Team Lead","Digital Marketing Head after 1 day","high","On change","QC recorded after the fact with a reason.","content_items.qc_passed_at content_items.status content_items.published_at")
A("client_report_not_sent","Insight","Client report not sent","Daily report not sent 15 minutes after due_at, or monthly report past due.","Account Manager","Digital Marketing Head","high","Every 15 min","Sent.","client_reports.due_at client_reports.sent_at")
A("studio_item_late","Studio","Studio item late","Past due_on and not delivered.","Studio owner","Studio Team Lead after 1 day; Operations Head after 3.","medium","Daily 09:00","Delivered or date moved.","studio_items.due_on studio_items.delivered_on studio_items.stage")
A("deliverables_behind","Catalogue","SOW deliverables behind","delivered_qty below the month's pro-rated planned_qty by more than 20% after the 15th.","Owning Team Lead","Account Manager, then Digital Marketing Head or Operations Head.","medium","Daily 10:00","Back within 20%.","monthly_deliverables.planned_qty monthly_deliverables.delivered_qty monthly_deliverables.correction_qty",{"pct":20})
A("meeting_conflict","Work","Meeting conflict","A person is a required participant in two overlapping meetings.","The person and both organisers","Head of Sales for client calls.","high","On create or change","One meeting moves or the person declines.","meetings.starts_at meetings.ends_at meeting_participants.person_id meeting_participants.required")
A("access_request_pending","Collaboration","Access request waiting","Access request pending more than 24 hours.","Team Lead (or delegate); the Business Head and HR while the Team Lead is away and nobody stands in","Business Head","low","Hourly","Decided.","access_requests.status access_requests.created_at",{"hours":24})
A("joining_documents_due","People","Joining documents due","New joiner's documents not complete 48 hours after joining.","HR","Business Head","medium","Daily 10:00","documents_complete true.","people_private.documents_complete people_private.documents_due_on")
A("joiner_not_signed_in","People","New joiner has not signed in","2 working days after joined_on, an onboarding or active person has never signed in (often a missing Google account).","HR","The person's manager","medium","Daily 10:00","The person signs in.","people.joined_on people.first_sign_in_at people.employment_status",{"working_days":2})
A("setup_incomplete","People","Get-started steps not done","Required get-started steps still open 3 working days after first sign-in or role change.","The person","Their manager after 2 more working days.","low","Daily 10:00","Every required step done.","person_setup_steps.required person_setup_steps.done_at people.first_sign_in_at people.role_changed_at",{"working_days":3})
A("setup_request_pending","People","Setup approval waiting","A setup request from the New joiner panel pending more than 1 working day.","Approver","Business Head","medium","Hourly","Approved or declined.","setup_requests.status setup_requests.created_at setup_requests.approver_id",{"working_days":1})
A("joiner_setup_stale","People","Joiner sheet still a draft","A joiner sheet is still a draft 2 working days before its joining date.","HR","Business Head","medium","Daily 10:00","Created or cancelled.","joiner_setups.status joiner_setups.joining_on",{"working_days":2})
A("work_sheet_not_made","People","Google Sheet not made yet","The person was asked to make their Google Sheet and has not, 1 working day after first sign-in.","The person","HR","low","Daily 10:00","Sheet made, or HR sets it to none.","work_sheets.status work_sheets.setup_by people.first_sign_in_at",{"working_days":1})
A("work_sheet_sync_failed","People","Google Sheet cannot be read","A connected Google Sheet failed 3 times in a row (unshared, deleted, the key withdrawn), or one of its tabs stopped (heading gone, the person left or has another role).","Portal Admin","Business Head","medium","Every 15 min, and at once when it happens","Next good read, or the sheet is taken off.","sheet_files.status sheet_files.fails sheet_files.error sheet_tabs.status sheet_tabs.stopped_for",{"runs":3})
A("work_sheet_rows_invalid","People","Rows in a Google Sheet could not be read","Rows of a connected Google Sheet are refused or wait for more than 15 minutes: a value is wrong, or what they refer to is not there.","The person the sheet acts for","Their manager after 1 working day","low","Every 15 min","All rows are saved.","sheet_rows.status sheet_rows.since sheet_rows.message sheet_tabs.person_id",{"working_days":1})
A("capacity_overload","People","Person overloaded","Open effort points above 120% of capacity for 2 weeks.","Team Lead","Operations Head; feeds hiring requests.","low","Monday 09:00","Back under 120%.","tasks.effort tasks.status people.capacity_points_per_week",{"pct":120})

# --------------------------------------------------------------------------------------
# Notification kinds and default channels. in_app is always on.
# --------------------------------------------------------------------------------------
NOTIFS = [
    # kind,                 priority,  push, email,     whatsapp, can_mute, text
    ("remark_assigned",     "high",    1, "if_unread", 0, 0, "A remark was assigned to you"),
    ("remark_escalation",   "critical",1, "now",       1, 0, "An escalation was raised to you or your report"),
    ("remark_reply",        "normal",  1, "digest",    0, 1, "Someone replied on a thread you are in"),
    ("remark_mention",      "high",    1, "if_unread", 0, 0, "You were @mentioned"),
    ("chat_message",        "normal",  1, "none",      0, 1, "Someone wrote to you, or in a group you are in"),
    ("chat_mention",        "high",    1, "none",      0, 0, "You were @mentioned in a chat"),
    ("remark_done_check",   "high",    1, "if_unread", 0, 0, "The owner marked your remark done; please check"),
    ("remark_resolved",     "low",     0, "none",      0, 1, "Your remark was resolved"),
    ("remark_reopened",     "high",    1, "if_unread", 0, 0, "A remark you own was reopened"),
    ("remark_overdue",      "high",    1, "now",       0, 0, "A remark is past its reply-by time"),
    ("alert_raised",        "by_severity",1,"by_severity",1, 0, "A rule raised an alert you own"),
    ("alert_escalated",     "high",    1, "now",       1, 0, "An alert was escalated to you"),
    ("alert_auto_resolved", "normal",  1, "if_unread", 0, 1, "A high or critical alert you own cleared itself"),
    ("task_assigned",       "normal",  1, "if_unread", 0, 1, "A task was assigned to you"),
    ("task_due_soon",       "normal",  1, "none",      0, 1, "A task is due in 24 hours"),
    ("task_submitted",      "normal",  1, "if_unread", 0, 1, "Work is waiting for your review"),
    ("task_returned",       "high",    1, "if_unread", 0, 0, "Your work came back with changes"),
    ("task_approved",       "low",     0, "none",      0, 1, "Your work was approved"),
    ("issue_assigned",      "high",    1, "if_unread", 0, 0, "A client issue was assigned to you"),
    ("access_requested",    "normal",  1, "if_unread", 0, 1, "Someone asked for access"),
    ("access_decided",      "normal",  1, "if_unread", 0, 1, "Your access request was decided"),
    ("meeting_invite",      "normal",  1, "none",      0, 1, "You were added to a meeting"),
    ("meeting_conflict",    "high",    1, "now",       0, 0, "You are double-booked"),
    ("call_claim_needed",   "high",    1, "now",       0, 0, "A call has no owner"),
    ("daily_update_reminder","low",    1, "none",      0, 1, "Your daily update is due"),
    ("decision_needed",     "high",    1, "now",       0, 0, "A decision is waiting for you"),
    ("welcome",             "normal",  0, "now",       0, 0, "Welcome email: sign-in link and first steps"),
    ("new_joiner",          "normal",  1, "if_unread", 0, 1, "Someone joins your team; set their first tasks"),
    ("role_changed",        "high",    1, "now",       0, 0, "Your role or department changed; new steps are waiting"),
    ("deal_amount",         "normal",  1, "if_unread", 0, 0, "A deal has an amount, or its amount changed"),
    ("setup_request",       "high",    1, "if_unread", 0, 0, "HR asked you to approve access or a role for a new joiner"),
    # sheet_ready ("Your Google Sheet is ready") was removed by P1-T25 (panel only, 2026-12-24); no code sent it.
    ("digest",              "low",     0, "now",       0, 1, "Morning digest of open items"),
]

# --------------------------------------------------------------------------------------
# Parsing and checks
# --------------------------------------------------------------------------------------
LINE = re.compile(r"^(?P<name>[a-z0-9_]+):\s*(?P<type>\S+)(?P<flags>[^@]*)@(?P<by>\S+)\s*--\s*(?P<desc>.*)$")
SQL_TYPES = {"uuid","text","citext","int","bigint","numeric","date","timestamptz","boolean","jsonb","text[]","uuid[]","int[]","time","inet"}
problems = []

def parse():
    for t in TABLES:
        cols = []
        if not t["bare"]:
            cols.append(dict(name="id", type="uuid", sql="uuid", flags=["pk"], fk=None, default="gen_random_uuid()", by=["sys"], desc="Primary key", imp=False, pii=False))
        for raw in [l.strip() for l in t["raw"].strip().splitlines() if l.strip()]:
            m = LINE.match(raw)
            if not m:
                problems.append(f"{t['name']}: cannot parse line: {raw}")
                continue
            typ = m["type"]; flags = m["flags"].split(); by = m["by"].split("/")
            fk = next((f[3:] for f in flags if f.startswith("fk:")), None)
            default = next((f[4:] for f in flags if f.startswith("def:")), None)
            if typ == "money": sql = "bigint"
            elif typ.startswith("enum:"): sql = typ[5:]
            else: sql = typ
            base = re.sub(r"\(.*\)", "", sql)
            if not (base in SQL_TYPES or base in ENUMS):
                problems.append(f"{t['name']}.{m['name']}: unknown type {typ}")
            if typ.startswith("enum:") and typ[5:] not in ENUMS:
                problems.append(f"{t['name']}.{m['name']}: unknown enum {typ[5:]}")
            for b in by:
                if not (b in ROLE_CODES or b in SYSTEM_FILLERS or b in INTEGRATIONS):
                    problems.append(f"{t['name']}.{m['name']}: unknown filler {b}")
            cols.append(dict(name=m["name"], type=typ, sql=sql, flags=[f for f in flags if not f.startswith(("fk:","def:"))],
                             fk=fk, default=default, by=by, desc=m["desc"].strip(), imp="imp" in flags, pii="pii" in flags))
        if not t["bare"]:
            cols += [dict(name="created_at", type="timestamptz", sql="timestamptz", flags=["req"], fk=None, default="now()", by=["sys"], desc="Created", imp=False, pii=False),
                     dict(name="created_by", type="uuid", sql="uuid", flags=[], fk="people", default="current_person_id()", by=["sys"], desc="Creator", imp=False, pii=False),
                     dict(name="updated_at", type="timestamptz", sql="timestamptz", flags=["req"], fk=None, default="now()", by=["sys"], desc="Last change", imp=False, pii=False),
                     dict(name="updated_by", type="uuid", sql="uuid", flags=[], fk="people", default="current_person_id()", by=["sys"], desc="Last changed by", imp=False, pii=False)]
        names = [c["name"] for c in cols]
        dup = {n for n in names if names.count(n) > 1}
        if dup: problems.append(f"{t['name']}: duplicate columns {dup}")
        t["columns"] = cols
    tnames = {t["name"] for t in TABLES}
    for t in TABLES:
        for c in t["columns"]:
            if c["fk"] and c["fk"] not in tnames:
                problems.append(f"{t['name']}.{c['name']}: fk to unknown table {c['fk']}")
    colset = {f"{t['name']}.{c['name']}" for t in TABLES for c in t["columns"]}
    for tn, keys in UNIQUES.items():
        if tn not in tnames: problems.append(f"UNIQUES: unknown table {tn}"); continue
        for kind, cols in keys:
            for c in cols.split():
                if f"{tn}.{c}" not in colset: problems.append(f"UNIQUES {tn}: unknown column {c}")
    for t in TABLES:
        t["keys"] = [{"kind": k, "columns": c.split()} for k, c in UNIQUES.get(t["name"], [])]
        if t["bare"] and not any(c["name"] in ("id",) or "pk" in c["flags"] for c in t["columns"]) and not any(k == "pk" for k, _ in UNIQUES.get(t["name"], [])):
            problems.append(f"{t['name']}: bare table without a primary key")
    for k in KPIS:
        for i in k["inputs"]:
            if i not in colset: problems.append(f"KPI {k['code']}: unknown input {i}")
        if k["role"] not in {r[1] for r in ROLES}: problems.append(f"KPI {k['code']}: unknown role {k['role']}")
    for a in ALERTS:
        for i in a["inputs"]:
            if i not in colset: problems.append(f"Alert {a['code']}: unknown input {i}")
    codes = [k["code"] for k in KPIS]
    if len(codes) != len(set(codes)): problems.append("duplicate KPI codes")

def money_csv(name):
    return name[:-0] + "_inr" if True else name

# Columns of a template that fill nothing: the importer compares them with the row (private.import_row_problems).
CSV_CHECKS = {"payments": ["brand_slug"]}

def csv_header(t):
    tmap = {x["name"]: x for x in TABLES}
    out = list(CSV_CHECKS.get(t["name"], []))
    for c in t["columns"]:
        if not c["imp"]: continue
        n = c["name"]
        if c["fk"] and not n.endswith("_id"):
            out.append(n)
        elif c["fk"]:
            target = tmap[c["fk"]]; nk = target["nk"] or "id"
            base = n[:-3] if n.endswith("_id") else n
            out.append(f"{base}_{nk}")
        elif c["type"] == "money":
            out.append(f"{n}_inr")
        else:
            out.append(n)
    return out

# --------------------------------------------------------------------------------------
# Writers
# --------------------------------------------------------------------------------------
GEN_NOTE = "<!-- Generated by spec/spec.py. Do not edit by hand: edit spec/spec.py and run `python spec/spec.py`. -->\n\n"

def filler_name(b):
    return ROLE_NAME.get(b) or SYSTEM_FILLERS.get(b) or INTEGRATIONS.get(b) or b

def write_json():
    schema = {"enums": ENUMS, "roles": [{"code": r[0], "app_role": r[1], "name": r[2]} for r in ROLES],
              "tables": [{k: v for k, v in t.items() if k != "raw"} for t in TABLES]}
    for path, data in [("spec/schema.json", schema), ("spec/kpis.json", KPIS), ("spec/alert_rules.json", ALERTS),
                       ("spec/notification_kinds.json", [dict(kind=n[0], priority=n[1], push=bool(n[2]), email=n[3], whatsapp=bool(n[4]), can_mute=bool(n[5]), text=n[6]) for n in NOTIFS])]:
        with open(os.path.join(ROOT, path), "w", encoding="utf8", newline="\n") as f:
            json.dump(data, f, indent=1, ensure_ascii=False)

def esc(s):
    return str(s).replace("|", "\\|")

def write_data_model():
    L = [GEN_NOTE, "# Data model (Supabase Postgres)\n\n",
         f"{len(TABLES)} tables, {len(ENUMS)} enums. Every table has row level security on. Unless marked otherwise, each table also has `id` (uuid, primary key), `created_at`, `created_by`, `updated_at` and `updated_by`, filled by the system.\n\n",
         "**Conventions.** Money is `bigint` paise (columns typed `money` below; the CSV templates use rupees with an `_inr` suffix and the importer converts). Times are `timestamptz` stored in UTC and shown in Asia/Kolkata. Dates that belong to a working day (`work_date`, `period_month`) are IST dates. Nothing is hard-deleted: records are cancelled, ended or archived, and the audit log keeps before and after values. People are linked by id, never by name.\n\n",
         "**Who fills it** names the role that types the value, `System` for values the database or jobs set, or the integration that syncs it. `imp` marks columns in the CSV import template, `pii` marks restricted personal data.\n\n",
         "## Enums\n\n| Enum | Values | Note |\n|---|---|---|\n"]
    for n, e in ENUMS.items():
        L.append(f"| `{n}` | {', '.join(e['values'])} | {esc(e['note'])} |\n")
    mods = []
    for t in TABLES:
        if t["module"] not in mods: mods.append(t["module"])
    L.append("\n## Tables by module\n\n")
    for m in mods:
        L.append(f"- **{m}:** " + ", ".join(f"[`{t['name']}`](#{t['name'].replace('_','-')})" for t in TABLES if t["module"] == m) + "\n")
    for m in mods:
        L.append(f"\n## {m}\n")
        for t in TABLES:
            if t["module"] != m: continue
            L.append(f"\n### {t['name']}\n\n{t['purpose']}\n\n")
            L.append(f"- **Updated:** {t['when'] or 'n/a'}\n- **Who can see it (RLS):** {t['rls'] or 'Same as the parent record.'}\n")
            for k in t.get("keys", []):
                label = "Primary key" if k["kind"] == "pk" else ("Unique" if k["kind"] == "unique" else f"Unique {k['kind']}")
                L.append(f"- **{label}:** ({', '.join(k['columns'])})\n")
            if any(c['imp'] for c in t['columns']):
                L.append(f"- **Import template:** `templates/import/{t['name']}.csv`\n")
            L.append("\n| Column | Type | Rules | Who fills it | Meaning |\n|---|---|---|---|---|\n")
            for c in t["columns"]:
                if c["name"] in ("created_at","created_by","updated_at","updated_by") or (c["name"]=="id" and not t["bare"]):
                    continue
                rules = []
                for f in c["flags"]:
                    rules.append({"pk":"primary key","req":"required","uniq":"unique","imp":"imp","pii":"pii","gen":"computed","idx":"indexed"}.get(f, f))
                if c["fk"]: rules.append(f"→ `{c['fk']}`")
                if c["default"]: rules.append(f"default `{c['default']}`")
                typ = "money (paise)" if c["type"] == "money" else c["type"].replace("enum:", "enum ")
                L.append(f"| `{c['name']}` | {esc(typ)} | {esc(', '.join(rules))} | {esc(', '.join(filler_name(b) for b in c['by']))} | {esc(c['desc'])} |\n")
    with open(os.path.join(ROOT, "docs/05-data-model.generated.md"), "w", encoding="utf8", newline="\n") as f:
        f.write("".join(L))

def write_sheets_and_kpis():
    roles_order = [r[0] for r in ROLES]
    L = [GEN_NOTE, "# Data sheets by account type, and the KPIs they feed\n\n",
         "Kiganto OS is one database, not one spreadsheet per person. Each account type owns a few **sheets** (tables). A sheet here means the columns that person types in a form in the panel. The same columns are in the CSV template for bulk loading, so existing Google Sheets can be moved in once.\n\n",
         "Everything else is filled by the system or synced from Meta, Google and the other integrations. KPIs are calculated nightly from these columns and nothing else. If a column is empty the KPI shows **data incomplete**, never zero.\n\n",
         "**How to read a sheet:** columns in **bold** are required. *(template)* means the column is in the CSV import template. The KPI list for each account type shows its formula and every column it reads, with who fills each one. That way it is clear which sheet has to be kept up to date for the number to be right.\n\n",
         "## Contents\n\n"]
    for code, app, name in ROLES:
        L.append(f"- [{name}](#{re.sub(r'[^a-z0-9 -]','',name.lower()).replace(' ','-')})\n")
    L.append("- [What the system and integrations fill](#what-the-system-and-integrations-fill)\n- [KPI input check](#kpi-input-check)\n")
    colmap = {f"{t['name']}.{c['name']}": (t, c) for t in TABLES for c in t["columns"]}
    for code, app, name in ROLES:
        L.append(f"\n## {name}\n\n")
        owned = []
        for t in TABLES:
            cols = [c for c in t["columns"] if code in c["by"]]
            if cols: owned.append((t, cols))
        if owned:
            L.append("### Sheets this account fills\n\n| Sheet | When | Columns this account fills |\n|---|---|---|\n")
            for t, cols in owned:
                cs = ", ".join((f"**{c['name']}**" if "req" in c["flags"] else c["name"]) + (" *(template)*" if c["imp"] else "") for c in cols)
                L.append(f"| [`{t['name']}`](05-data-model.generated.md#{t['name'].replace('_','-')}) | {esc(t['when'])} | {esc(cs)} |\n")
        else:
            L.append("This account does not type data into sheets; it reads dashboards, decides and raises remarks.\n")
        ks = [k for k in KPIS_LIVE if k["role"] == app]
        if ks:
            L.append("\n### KPIs measured for this account\n\n| Code | KPI | Formula | Reads (who fills it) | Review |\n|---|---|---|---|---|\n")
            for k in ks:
                reads = "; ".join(f"`{i}` ({', '.join(filler_name(b) for b in colmap[i][1]['by'])})" for i in k["inputs"])
                dept = f" ({k['department']})" if k["department"] else ""
                L.append(f"| {k['code']} | {esc(k['name'])}{dept} | {esc(k['formula'])} | {esc(reads)} | {k['cadence_text']} |\n")
    L.append("\n## What the system and integrations fill\n\n| Source | Tables and columns |\n|---|---|\n")
    for src in list(SYSTEM_FILLERS) + list(INTEGRATIONS):
        items = []
        for t in TABLES:
            cols = [c["name"] for c in t["columns"] if src in c["by"] and c["name"] not in ("id","created_at","created_by","updated_at","updated_by")]
            if cols: items.append(f"`{t['name']}`: {', '.join(cols)}")
        if items: L.append(f"| {filler_name(src)} | {esc('; '.join(items))} |\n")
    L.append("\n## KPI input check\n\nEvery KPI input above was checked by `spec/spec.py` against the schema when this file was generated: ")
    L.append(f"{len(KPIS_LIVE)} KPIs, {sum(len(k['inputs']) for k in KPIS_LIVE)} inputs, 0 unknown columns. ")
    L.append(f"Every column has at least one named filler, so no KPI depends on a column nobody fills.\n")
    L.append("\n**Kept beside the prototype's KPIs, and why**\n\n" + "".join(f"- {k['code']} {k['name']}: {k['note']}\n" for k in KPIS if k["note"]))
    with open(os.path.join(ROOT, "docs/06-role-data-sheets-and-kpis.generated.md"), "w", encoding="utf8", newline="\n") as f:
        f.write("".join(L))

def write_kpi_inputs():
    """web/.../kpis/_lib/kpi-inputs.generated.json: for /kpis/<code>, the columns each KPI reads, what each one means
    and who fills it, as docs/06 says it. The web pin test (kpi-inputs.test.ts) compares it with spec/*.json."""
    colmap = {f"{t['name']}.{c['name']}": c for t in TABLES for c in t["columns"]}
    used = sorted({i for k in KPIS for i in k["inputs"]})
    data = {"generated_by": "spec/spec.py. Do not edit by hand.",
            "columns": {i: {"meaning": colmap[i]["desc"], "filled_by": [filler_name(b) for b in colmap[i]["by"]]} for i in used},
            "kpis": {k["code"]: k["inputs"] for k in KPIS}}
    with open(os.path.join(ROOT, "web/src/app/(app)/kpis/_lib/kpi-inputs.generated.json"), "w", encoding="utf8", newline="\n") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
        f.write("\n")

def write_alerts_doc():
    L = [GEN_NOTE, "# Alert rules\n\n",
         f"{len(ALERTS)} rules. Each runs in the database on its schedule, opens one alert per episode (deduplicated), names an owner, escalates on time and clears itself when the condition is gone. Thresholds live in `alert_rules.params` and can be changed by the Founder or Business Head without a release.\n\n",
         "| Code | Alert | Raised when | First to | Escalates to | Severity | Runs | Clears when |\n|---|---|---|---|---|---|---|---|\n"]
    for a in ALERTS:
        L.append(f"| `{a['code']}` | {esc(a['name'])} | {esc(a['condition'])} | {esc(a['first_to'])} | {esc(a['escalation'])} | {esc(a['severity'])} | {esc(a['schedule'])} | {esc(a['clears_when'])} |\n")
    L.append("\n## Notification kinds and default channels\n\nIn-app (bell, inbox, toast) is always on. `if_unread` sends email only if the item is still unread after the person's delay (default 30 minutes, inside working hours). `digest` waits for the 09:00 digest. Items that cannot be muted are marked.\n\n| Kind | Priority | Push | Email | WhatsApp | Can mute | Meaning |\n|---|---|---|---|---|---|---|\n")
    for n in NOTIFS:
        L.append(f"| `{n[0]}` | {n[1]} | {'yes' if n[2] else 'no'} | {n[3]} | {'critical only, opt-in' if n[4] else 'no'} | {'yes' if n[5] else 'no'} | {n[6]} |\n")
    with open(os.path.join(ROOT, "docs/03a-alert-rules.generated.md"), "w", encoding="utf8", newline="\n") as f:
        f.write("".join(L))

# Who can load each sheet (P1-T07, P1-T18 QA O-1, P1-T24). The upload rule is private.import_may_load
# (docs/04 §3): the Portal Admin uploads any sheet, Finance invoices, payments and people_costs, HR people,
# people_private and people_costs, and (P1-T24, user decision 2026-12-24) the Founder, the Business Head,
# the Digital Marketing Head, the Operations Head, the Head of Sales, the Account Manager and the Team Lead
# brands and brand_members. Every row is then written as the uploader, through RLS and the column guards,
# so a sheet loads only for an uploader who may also write its rows; this map lists those real loaders,
# a (code, note) pair when the role loads only some rows. The Portal Admin writes no business records
# (docs/04 §1), so it loads only the reference sheets below. brands: only the Founder, the Business Head
# and the Head of Sales insert brands (brands_insert), so the AM, DMH, Operations Head and Team Lead may
# upload brands.csv but every row is refused; brand_members (can_edit_brand_members): the AM writes
# members of its own brands, the Operations Head people of every unit that works for clients (28 Dec 2026),
# the DMH people of units they head (or their home unit, never management) on brands with a live line of that unit, the Team Lead people of its home or
# led department on brands with a live line of it; never via grants or delegations, never themselves
# (P1-T24 round 2). Sheets with no loader are
# entered in the panel by the roles in "Filled by" until a go-live load is decided (P1-T07 report).
# The Business Head and the Founder load every sheet but people_private (P2-T11, docs/04 §3 note 15): added below.
IMPORT_LOADERS = {
    "allowed_email_domains": ["admin"], "business_units": ["admin"], "departments": ["admin"],
    "sectors": ["admin"], "services": ["admin"],
    "people": ["hr"], "people_private": ["hr"], "people_costs": ["finance", "hr"],
    "invoices": ["finance"], "payments": ["finance"], "holidays": ["hr"],
    # P5: the contracts of the clients from before the panel. Who loads them writes both tables in the panel too.
    "contracts": ["sales_head"], "contract_services": ["sales_head"],
    # sows and sow_items: only the two, who approve a SOW (Q-15), because a loaded one counts without another approval.
    "brands": ["sales_head"],
    "brand_members": ["sales_head", ("am", "own brands"), ("dmh", "units it heads, once contracts exist"),
                      ("ops", "the four units that work for clients, once contracts exist"), ("tl", "own or led department, once contracts exist")],
}

def loader_name(b):
    code, note = b if isinstance(b, tuple) else (b, None)
    name = ROLE_NAME[code]
    if not note:
        return name
    return name[:-1] + f"; {note})" if name.endswith(")") else f"{name} ({note})"

# Google Sheets, live (Q-49): what a tab may have beside the columns of its import template, so that the daily work can be
# done in the sheet. Every one is optional, and every one is a column of the table (or shown: filled by the panel).
SHEET_EXTRAS = {
    "opportunities": "stage next_action next_action_due_on follow_up_on lost_reason",
    "calls": "status held_at decisions next_action next_follow_up_at",
    "proposals": "status sent_at",
    "projects": "status health health_reason",
    "milestones": "status",
    "tasks": "status deliverable_url blocked_reason blocked_needed_from cancelled_reason",
    "seo_keywords": "current_position",
    "studio_items": "stage delivered_on asset_url",
    "requisitions": "status",
    "client_issues": "status responded_at resolved_at",
    "content_items": "status asset_url published_at published_url",
}
SHEET_SHOWN = {"opportunities": "code", "projects": "code", "tasks": "key"}
# Kinds that only a sheet has. Never daily_updates (user decision, 28 Dec 2026): whoever can edit a sheet could write an
# update in the name of somebody else, so everybody writes theirs in the panel.
SHEET_ONLY = {
    "blockers": "task_key project_code brand_slug impact needed_from_work_email required_by severity owner_work_email next_action review_on status",
}
# Imported as files, never read live (review of 28 Dec 2026): whoever can edit the sheet would hand out the rights of the
# person it acts for. They are set in the panel.
SHEET_NEVER = {"delegations", "allowed_email_domains"}
SHEET_PRIVATE = {"people_private": "hr", "people_costs": "founder business_head hr finance"}
# Everybody who can open a Google file reads every tab of it. So the workbooks are split by who may read the kinds in the panel
# (docs/04 sections 3 and 6), and by who may change them: whoever edits a tab writes with the rights of the person it acts for.
SHEET_BOOKS = {
    "setup": ("Set up once", "the Founder and the Business Head", "business_units departments holidays sectors studio_categories people services brands brand_contacts brand_members brand_links ad_accounts kpi_targets qc_templates task_templates creators requisitions"),
    "sales": ("Deals that are not won yet", "the Founder, the Business Head, the Head of Sales and Sales Operations", "opportunities calls growth_plans"),
    "money": ("Contracts and money", "the Founder, the Business Head, the Head of Sales and Finance", "contracts contract_services sows sow_items proposals invoices payments projects"),
    "daily": ("The work of the team", "the people who do the work", "projects milestones social_accounts seo_sites seo_keywords competitors tasks client_issues blockers content_items studio_items"),
    "private": ("Private data of people", "HR", "people_private people_costs"),
}
SHEET_BOOK_NOTES = {
    "setup": ["HR fills in people, or Talent the requisitions, or the influencer team the creators? Make a second copy, keep only that tab in it, and share that copy with them."],
    "sales": ["A sales executive or an Account Manager may read only their own deals. Do not add them here; they use the panel, or a copy with their own deals."],
    "money": ["An Account Manager may read only the money of their own clients. Do not add them here; they use the panel.",
              "The tab projects is the same as in the file of the team, and has what a project is worth. Fill it in only for projects that have a price.",
              "A project is known by its client and its name, so it is not made twice."],
    "daily": ["Whoever can open it reads every row, and in the panel a colleague sees only their own clients and tasks.",
              "So make one copy for each branch or team, with its own work in it, and connect every copy.",
              "In the panel, let each copy act for the Team Lead of that team: the sheet can then do no more than they can, and its list of clients names only theirs.",
              "Everybody who can open the file sees that list, also colleagues who see fewer clients in the panel.",
              "Never connect a copy beside the sheet it was made from: the panel does not start it. Take the first one off, or empty the copied rows and the last two columns.",
              "There is no money in this file, and none belongs in it: no fees, no prices, no invoices."],
    "private": ["If Finance fills in the costs, make a second copy with the tab people_costs only, and share that with Finance."],
}
# Kinds that not everybody who works on a client may read: the roles that read all of it. A column that is kept apart makes
# its kind one of money.
SHEET_READERS = {
    **{k: "founder business_head sales_head finance" for k in ("contracts", "contract_services", "proposals", "invoices", "payments")},
    **{k: "founder business_head sales_head sales_ops" for k in ("opportunities", "calls", "growth_plans")},
    "brand_contacts": "founder business_head sales_head", "creators": "founder business_head sales_head digital_marketing_head",
    "requisitions": "founder business_head hr talent", "kpi_targets": "founder business_head hr",
    **{k: "founder business_head sales_head sales_ops finance" for k in ("brands", "brand_members", "brand_links")},
    "ad_accounts": "founder business_head digital_marketing_head", "task_templates": "founder business_head",
}
SHEET_APART = {"projects": "value_inr"}

def sheet_book(kinds, book):
    """The kinds of a workbook with the headings they have in it: the daily one has nothing that is kept apart."""
    by = {k["kind"]: k for k in kinds}
    out = sorted((by[n] for n in SHEET_BOOKS[book][2].split()), key=lambda k: k["position"])
    if book == "daily":
        out = [{**k, "columns": [h for h in k["columns"] if h not in k["apart"]]} for k in out]
        for k in out:
            assert not k["readers"] and not k["private_to"], k["kind"]
            for h in k["columns"] + k["extras"] + k["shown"]:
                c = sheet_column(k["kind"], h)
                assert c["type"] != "money" and not c["pii"], ("in the daily workbook", k["kind"], h)
    return out

def sheet_kinds(order):
    tmap = {t["name"]: t for t in TABLES}
    out = []
    names = [n for n in order + [t["name"] for t in TABLES if csv_header(t) and t["name"] not in order] + list(SHEET_ONLY) if n not in SHEET_NEVER]
    for i, n in enumerate(names, 1):
        cols = {c["name"] for c in tmap[n]["columns"]}
        for x in (SHEET_EXTRAS.get(n, "") + " " + SHEET_SHOWN.get(n, "")).split():
            assert x in cols, (n, x)
        out.append({"kind": n, "position": i, "columns": SHEET_ONLY[n].split() if n in SHEET_ONLY else csv_header(tmap[n]),
                    "extras": SHEET_EXTRAS.get(n, "").split(), "shown": SHEET_SHOWN.get(n, "").split(),
                    "private_to": SHEET_PRIVATE.get(n, "").split(), "book": next(b for b in reversed(SHEET_BOOKS) if n in SHEET_BOOKS[b][2].split()),
                    "readers": SHEET_READERS.get(n, "").split(), "apart": SHEET_APART.get(n, "").split()})
    assert {n for b in SHEET_BOOKS.values() for n in b[2].split()} == set(names), "every kind stands in a workbook"
    return out

# ---- what to write in a sheet: sheet_words.py has the words; type, choices and what an empty cell means come from the columns
def sheet_column(kind, heading):
    """The column of the table behind a heading, and what it refers to."""
    t = next(x for x in TABLES if x["name"] == kind)
    for c in t["columns"]:
        if c["name"] in (heading, heading.removesuffix("_inr")): return c
        if c["fk"] and c["name"].endswith("_id"):
            nk = next(x for x in TABLES if x["name"] == c["fk"])["nk"] or "id"
            if heading == f"{c['name'][:-3]}_{nk}": return c
    assert (kind, heading) == ("payments", "brand_slug"), (kind, heading)
    return next(c for x in TABLES if x["name"] == "invoices" for c in x["columns"] if c["name"] == "brand_id")

def sheet_choices(kind, heading):
    c = sheet_column(kind, heading)
    if c["sql"] in ENUMS: return ENUMS[c["sql"]]["values"]
    if c["sql"] == "boolean": return ["true", "false"]
    if (kind, heading) == ("kpi_targets", "scope_type"): return ["person", "department", "unit", "role", "company"]
    if (kind, heading) == ("qc_templates", "applies_to"): return ["content_item", "ad_creative", "studio_item"]
    if c["fk"] == "departments": return [d[1] for d in DEPARTMENTS]
    if c["fk"] == "business_units": return [u[0] for u in UNITS]
    return []

def sheet_type(kind, heading):
    sql = sheet_column(kind, heading)["sql"]
    return "date" if sql == "date" else "time" if sql == "timestamptz" else "number" if sql in ("int", "bigint") or sql.startswith("numeric") else "choice" if sql in ENUMS or sql == "boolean" else "text"

def sheet_help(kinds):
    """{kind: {heading: {need, note, example, sentence}}}: need is needed, optional or panel."""
    words, out = sheet_words.kinds(), {}
    assert set(words) == {k["kind"] for k in kinds}, "sheet_words.py and the kinds differ"
    for k in kinds:
        have = words[k["kind"]]["columns"]
        assert set(have) == set(k["columns"] + k["extras"]), (k["kind"], set(have) ^ set(k["columns"] + k["extras"]))
        out[k["kind"]] = {}
        for h in k["columns"] + k["extras"] + k["shown"]:
            if h in k["shown"]:
                out[k["kind"]][h] = {"need": "panel", "sentence": "Leave it empty: the panel writes the number here, and other sheets use it", "example": "", "how": "", "note": "Leave this empty: the panel writes the number here. Other sheets use it."}
                continue
            c = sheet_column(k["kind"], h); needed, sentence, example = have[h]
            needed = needed or (h in k["columns"] and ("req" in c["flags"] or "pk" in c["flags"]) and c["default"] is None)
            choices, typ, d = sheet_choices(k["kind"], h), sheet_type(k["kind"], h), c["default"]
            says = sheet_words.VALUES.get(c["sql"], {})
            L = [sentence + ".", "Needed." if needed else "You may leave it empty."]
            if choices and not c["fk"]: L.append("One of: " + ", ".join(f"{v} ({says[v]})" if v in says else v for v in choices) + ".")
            elif typ == "date": L.append("A date: year, month, day.")
            elif typ == "time": L.append("Date and time in India: year-month-day hour:minute.")
            elif h.endswith("_inr"): L.append("Rupees, digits only: no commas, no sign.")
            elif c["sql"] == "int[]" or c["sql"].endswith("[]"): L.append("Several with ; between them.")
            elif typ == "number": L.append("Digits only.")
            if d is not None and not needed and h in k["columns"]:
                plain = {"current_date": "today"}.get(d, str(d).strip("'").strip("{}").replace(",", ";"))
                if c["name"] == h and plain not in ("", "false"): L.append(f"Empty means {plain}.")
            how = " ".join(L[2:])
            if example: L.append("Example: " + sheet_example(example))
            out[k["kind"]][h] = {"need": "needed" if needed else "optional", "sentence": sentence, "example": example, "how": how, "note": "\n".join(L)}
    return out

SHEET_DAY = datetime.date(2026, 12, 28)  # the examples stand around this day
def sheet_example(value):
    m = re.fullmatch(r"@(-?\d+|month|week)( \d\d:\d\d)?", value)
    if not m: return value
    d = SHEET_DAY.replace(day=1) if m[1] == "month" else SHEET_DAY - datetime.timedelta(SHEET_DAY.weekday()) if m[1] == "week" else SHEET_DAY + datetime.timedelta(int(m[1]))
    return d.isoformat() + (m[2] or "")

GUIDE_WIDTHS = [6, 26, 62, 34, 44]
def sheet_guide(kinds, helps, book):
    """The first tab of a workbook, a page to read: what is what, how it works, and one example for each kind."""
    words = sheet_words.kinds(); title, who, _ = SHEET_BOOKS[book]
    R, merges, heights = [], [], {}
    def add(cells, high=None):
        """cells: (text, style) or (text, style, how many columns it is wide)."""
        row, lines = [], 1
        for text, style, *wide in cells:
            wide = wide[0] if wide else 1; first = len(row)
            room = sum(GUIDE_WIDTHS[first:first + wide]) * (1.0 if style.startswith(("head", "group", "cellbold")) else 1.12)
            lines = max(lines, sum(max(1, -(-len(part) // max(1, int(room)))) for part in str(text).split("\n")))
            row += [(text, style)] + [("", style)] * (wide - 1)
            if wide > 1: merges.append((len(R) + 1, first + 1, first + wide))
        R.append(row); heights[len(R)] = high or 13 * lines + 5
    gap = lambda: add([("", "plain")], 9)
    say = lambda text: add([(text, "wrap", 5)])
    add([(f"{title}: how to use this file", "title", 5)], 32)
    say(f"Share it with {who}, and with the address of the panel. With nobody else: whoever can open a Google file reads every tab in it.")
    for x in SHEET_BOOK_NOTES[book]: say(x)
    gap(); add([("How to start", "section", 5)], 22)
    for n, x in enumerate(("Upload this file to Google Drive and open it. Choose File, Save as Google Sheets.",
        "Choose Share and add the address that the panel shows under Admin, Google Sheets, as Editor. Then paste the link of the sheet there.",
        "Fill in the tabs in the order of the table below. Point at a heading: a note says what to write, with an example.",
        "The tab Headings explains all of them; the filter in its first row shows one tab.",
        "One row is one thing. Do not change the first row. You may sort, colour, and add columns of your own at the right.",
        "After a tab was taken over in the panel, its last column says for every row whether it was saved, and what is wrong if not."), 1):
        add([(n, "number"), (x, "cell", 4)])
    gap(); add([("Colours of the headings", "section", 5)], 22)
    add([("Colour", "head", 2), ("What it means", "head", 3)])
    for need, text in (("needed", "A row is saved only when this cell is filled"), ("optional", "You may leave it empty"), ("panel", "Leave it empty: the panel writes here")):
        add([({"needed": "Needed", "optional": "May stay empty", "panel": "Filled by the panel"}[need], "cell" + need, 2), (text, "cell", 3)])
    gap(); add([("The tabs", "section", 5)], 22)
    say("The numbers are the order for the first time, also from file to file: a later tab names things from an earlier one. A row that comes too early waits, and is saved when the other one is there.")
    add([("No.", "head"), ("Tab", "head"), ("What it is for", "head"), ("Changes", "head"), ("Who usually fills it in", "head")])
    group = None
    for g, k in in_guide_order(kinds):
        if g != group: add([(g, "group", 5)]); group = g
        by = {b for h in k["columns"] for b in sheet_column(k["kind"], h)["by"] if b in ROLE_CODES}
        add([(k["position"], "number"), (k["kind"], "cellbold"), (words[k["kind"]]["purpose"], "cell"), (words[k["kind"]]["often"], "cell"), (", ".join(n for c, n in ROLE_NAME.items() if c in by) or "Business Head", "cell")])
    gap(); add([("What has no tab here", "section", 5)], 22)
    say("Daily updates: everybody writes their own in the panel. Who stands in for whom, and which email endings may sign in, are set in the panel too.")
    say("Never write a password, a bank, card, PAN or Aadhaar number in any tab.")
    say("The other files:")
    add([("File", "head", 2), ("What is in it", "head"), ("Share it with", "head", 2)])
    for b, t in SHEET_BOOKS.items():
        if b != book: add([(f"Kiganto-{b}", "cellbold", 2), (t[0], "cell"), (t[1], "cell", 2)])
    gap(); add([("Examples", "section", 5)], 22)
    say("Everything here is made up, the people too. Each block is one row of its tab, written from top to bottom so that it can be read. The examples stand here and not in the tabs, because a row in a tab is taken for a real one.")
    for _, k in in_guide_order(kinds):
        gap(); add([(k["kind"], "group", 5)]); add([("Heading", "head", 2), ("One example", "head", 3)])
        for h in k["columns"] + k["extras"]:
            x = helps[k["kind"]][h]
            if x["example"]: add([(h, "cell" + x["need"], 2), (sheet_example(x["example"]), "celltext", 3)])
    return {"name": "Guide", "rows": R, "widths": GUIDE_WIDTHS, "formats": ["plain"] * 5, "merges": merges, "heights": heights, "page": True}

SHEET_NEED = {"needed": "needed", "optional": "may stay empty", "panel": "filled by the panel"}
def sheet_headings(kinds, helps):
    """The second tab: every heading of every sheet, to read and to filter."""
    rows = [[(x, "head") for x in ("Tab", "Heading", "What to write", "Needed?", "What you may write", "Example")]]
    for k in kinds:
        rows += [[(k["kind"], "cellbold"), (h, "cell" + x["need"])] + [(v, "cell") for v in (x["sentence"], SHEET_NEED[x["need"]], x["how"])] + [(sheet_example(x["example"]), "celltext")] for h, x in helps[k["kind"]].items() if h in k["columns"] + k["extras"] + k["shown"]]
    return {"name": "Headings", "rows": rows, "widths": [20, 28, 60, 20, 60, 34], "formats": ["plain"] * 6, "freeze": True, "heights": {1: 20}, "filter": f"A1:F{len(rows)}"}

def in_guide_order(kinds):
    words = sheet_words.kinds()
    return [(title, k) for g, title in sheet_words.GROUPS.items() for k in kinds if words[k["kind"]]["group"] == g]

def write_headings_doc(kinds, helps):
    words = sheet_words.kinds(); cell = lambda t: t.replace("|", "\\|")
    L = ["<!-- Generated by spec/spec.py from spec/sheet_words.py. Do not edit by hand. -->\n\n# What every heading means\n\nOne table for each sheet, by the file it stands in and in the order of its Guide. ",
         "The same words stand as notes on the headings themselves, and in the tab Headings of the workbook. How to fill a sheet: [Google Sheets](google-sheets.md). The examples are made up.\n\n",
         "Daily updates have no sheet: everybody writes their own in the panel.\n"]
    for book, (title, who, _) in SHEET_BOOKS.items():
        L.append(f"\n## {title}: `Kiganto-{book}.xlsx`\n\nFor {who}, and nobody else.\n")
        for _, k in in_guide_order(sheet_book(kinds, book)):
            w = words[k["kind"]]
            L.append(f"\n### {k['kind']}{' (with the price)' if book == 'money' and k['apart'] else ''}\n\n{w['purpose']}. Changes: {w['often']}.\n\n")
            if book == "money" and k["apart"]:
                L.append(f"As in the file of the team, and `{k['apart'][0]}`: {helps[k['kind']][k['apart'][0]]['sentence']}.\n"); continue
            L.append("| Heading | What to write | Needed? | What you may write | Example |\n|---|---|---|---|---|\n")
            for h in k["columns"] + k["extras"] + k["shown"]:
                x = helps[k["kind"]][h]
                L.append(f"| `{h}` | {cell(x['sentence'])} | {SHEET_NEED[x['need']]} | {cell(x['how'])} | {cell(sheet_example(x['example']))} |\n")
    with open(os.path.join(ROOT, "docs/training/sheet-headings.generated.md"), "w", encoding="utf8", newline="\n") as f:
        f.write("".join(L))

def write_workbook(book, kinds, helps):
    kinds = sheet_book(kinds, book)
    tabs = [sheet_guide(kinds, helps, book), sheet_headings([k for _, k in in_guide_order(kinds)], helps)]
    for k in kinds:
        heads = k["columns"] + k["extras"] + k["shown"]; H = helps[k["kind"]]; lists = {}
        for i, h in enumerate(heads, 1):
            choices = [] if h in k["shown"] else sheet_choices(k["kind"], h)
            if choices and len(",".join(choices)) <= 250: lists[i] = choices  # what Excel takes; the note has them all
        kind_of = lambda h: "text" if h in k["shown"] else {"date": "date", "time": "time", "text": "text"}.get(sheet_type(k["kind"], h), "plain")
        tabs.append({"name": k["kind"], "rows": [[(h, H[h]["need"]) for h in heads]], "widths": [max(14, min(30, len(h) + 4)) for h in heads],
                     "formats": [kind_of(h) for h in heads], "notes": {i: H[h]["note"] for i, h in enumerate(heads, 1)}, "lists": lists, "freeze": True, "heights": {1: 20}})
    xlsx.write(os.path.join(ROOT, "templates/sheets", f"Kiganto-{book}.xlsx"), tabs)

def write_sheet_help(helps):
    """The same notes for the function that lays a tab out (supabase/functions/sync-sheets)."""
    with open(os.path.join(ROOT, "supabase/functions/sync-sheets/help.gen.ts"), "w", encoding="utf8", newline="\n") as f:
        f.write("// Generated by spec/spec.py from spec/sheet_words.py. Do not edit by hand.\n"
                "// What stands as a note on each heading of a connected Google Sheet, and whether the cell below is needed.\n\n"
                "export interface Help {\n  need: \"needed\" | \"optional\" | \"panel\";\n  note: string;\n}\n\nexport const HELP: Readonly<Record<string, Readonly<Record<string, Help>>>> = {\n"
                + "".join(f"  {k}: {{\n" + "".join(f"    {h}: {json.dumps({'need': x['need'], 'note': x['note']}, ensure_ascii=False)},\n" for h, x in hs.items()) + "  },\n" for k, hs in helps.items()) + "};\n")

def write_sheet_examples(kinds, helps):
    """A database test that saves the example row of every kind, so that none of them is wrong."""
    def value(v):
        m = re.fullmatch(r"@(-?\d+|month|week)( \d\d:\d\d)?", v)
        if v == "PRJ-0001": return "pg_temp.code('projects')"
        if v == "OPP-0001": return "pg_temp.code('opportunities')"
        if not m: return sql_lit(v)
        d = {"month": "date_trunc('month', pg_temp.today())::date", "week": "date_trunc('week', pg_temp.today())::date"}.get(m[1]) or f"(pg_temp.today() + {m[1]})"
        return f"{d}::text" + (f" || {sql_lit(m[2])}" if m[2] else "")
    L = ["-- Generated by spec/spec.py from spec/sheet_words.py. Do not edit by hand.\n",
         "-- The example of every kind of Google Sheet (the Guide in templates/sheets/*.xlsx, the notes on the headings) is saved here\n",
         "-- through public.sheet_rows_take, in the order of the Guide: an example that the panel would refuse fails this test.\nbegin;\n",
         f"select plan({len(kinds) + 4});\n", open(os.path.join(ROOT, "spec/sheet_examples.sql"), encoding="utf8").read()]
    for k in kinds:
        filled = [(h, helps[k["kind"]][h]["example"]) for h in k["columns"] + k["extras"] if helps[k["kind"]][h]["example"]]
        L.append(f"select is(pg_temp.example({sql_lit(k['kind'])}, array[{', '.join(sql_lit(h) for h, _ in filled)}],\n  array[{', '.join(value(v) for _, v in filled)}]), 'saved', {sql_lit(k['kind'])});\n")
    with open(os.path.join(ROOT, "supabase/tests/schema/03_sheet_examples.test.sql"), "w", encoding="utf8", newline="\n") as f:
        f.write("".join(L) + """
-- The workbooks are split by who may read their kinds (SHEET_BOOKS, SHEET_READERS): held against the rules of the database,
-- with the rows just saved.
select is(pg_temp.wrong_readers(true), null, 'every role named as a reader of a kind reads it in the panel');
-- Who else reads such a row in the panel, because a part of it is hidden there (fees, contacts), or as one of their own.
select is(pg_temp.wrong_readers(false), 'brands:digital_marketing_head, brands:operations_head, brands:team_lead, '
  'brand_contacts:digital_marketing_head, brand_contacts:operations_head, brand_contacts:sales_ops, brand_contacts:team_lead, brand_contacts:finance, '
  'brand_members:digital_marketing_head, brand_members:operations_head, brand_members:team_lead, brand_links:digital_marketing_head, brand_links:operations_head, brand_links:team_lead, '
  'contract_services:digital_marketing_head, contract_services:operations_head, contract_services:team_lead, opportunities:finance, calls:digital_marketing_head, calls:operations_head, calls:team_lead, calls:finance, '
  'growth_plans:finance, proposals:sales_ops, task_templates:digital_marketing_head, task_templates:operations_head, task_templates:team_lead, task_templates:employee, '
  'ad_accounts:operations_head, ad_accounts:sales_head, ad_accounts:team_lead, creators:operations_head, '
  'kpi_targets:digital_marketing_head, kpi_targets:operations_head, kpi_targets:team_lead, requisitions:team_lead',
  'and no other role reads one of those rows, but those named here');
select is((select string_agg(k.kind || '.' || c.header, ', ') from public.sheet_kinds() k cross join lateral private.sheet_columns(k.kind, k.columns || k.extras || k.shown) c
           where k.book = 'daily' and not c.header = any (k.apart) and (c.header ~ '_inr$' or c.col is not null and not has_column_privilege('authenticated', 'public.' || k.kind, c.col, 'select'))), null,
          'the file of the team has no column of money and none that is hidden in the panel');
select is((select string_agg(k.kind, ', ') from public.sheet_kinds() k where k.book = 'daily' and (cardinality(k.readers) > 0 or cardinality(k.private_to) > 0)), null, 'nor a kind that only some may read');
""" + "select * from finish();\nrollback;\n")

def write_sheets(order):
    kinds = sheet_kinds(order)
    helps = sheet_help(kinds)
    with open(os.path.join(ROOT, "spec/sheet_kinds.json"), "w", encoding="utf8", newline="\n") as f:
        f.write("[\n" + ",\n".join(json.dumps(k) for k in kinds) + "\n]\n")
    arr = lambda xs: "'{" + ",".join(xs) + "}'"
    with open(os.path.join(ROOT, "spec/sheet_kinds.sql"), "w", encoding="utf8", newline="\n") as f:
        f.write("-- BEGIN spec/sheet_kinds.sql (generated by spec/spec.py)\n" +
                ",\n".join(f"    ('{k['kind']}', {k['position']}, {arr(k['columns'])}, {arr(k['extras'])}, {arr(k['shown'])}, {arr(k['private_to'])}, '{k['book']}', {arr(k['readers'])}, {arr(k['apart'])})" for k in kinds) +
                "\n-- END spec/sheet_kinds.sql\n")
    d = os.path.join(ROOT, "templates/sheets"); os.makedirs(d, exist_ok=True)
    for fn in os.listdir(d):
        if fn.endswith((".csv", ".xlsx")): os.remove(os.path.join(d, fn))
    L = ["# Google Sheets that are read live\n\nGenerated by `spec/spec.py`. One tab for each kind, named like the file. The first row has the columns of `templates/import/` exactly; ",
         "the columns under \"You may add\" are optional and let the daily work be done in the sheet. The columns under \"Filled by the panel\" show a number that the panel gives. ",
         "The workbooks have them ready, with notes and lists. Upload them to Google Drive, not the CSV files. How to connect and fill a sheet: `docs/training/google-sheets.md`. Set-up in Google: `docs/11`, `docs/12`.\n\n",
         "Whoever can open a Google file reads every tab in it, so the workbooks are split by who may read them in the panel (docs/04, sections 3 and 6).\n\n| Workbook | For | Tabs |\n|---|---|---|\n",
         *(f"| `Kiganto-{b}.xlsx` | {who} | {', '.join(ks.split())} |\n" for b, (_, who, ks) in SHEET_BOOKS.items()),
         "\n`projects` stands in two of them: without `value_inr` for the team, with it among the money.\n\nDaily updates have no tab: everybody writes their own in the panel.\n\nOnly the kinds with an addition are listed; every other kind has the columns of its import template and nothing else.\n\n",
         "| Tab | Columns | You may add | Filled by the panel |\n|---|---|---|---|\n"]
    for k in kinds:
        with open(os.path.join(d, f"{k['kind']}.csv"), "w", encoding="utf8", newline="") as f:
            csv.writer(f).writerow([h for h in k["columns"] if h not in k["apart"]] + k["extras"] + k["shown"])
        if k["extras"] or k["shown"] or k["kind"] in SHEET_ONLY:
            L.append(f"| `{k['kind']}` | {', '.join(k['columns']) if k['kind'] in SHEET_ONLY else 'as `templates/import/' + k['kind'] + '.csv`'} | {', '.join(k['extras']) or 'none'} | {', '.join(k['shown']) or 'none'} |\n")
    L.append("\nWhat to write in each column: `docs/training/sheet-headings.generated.md`, the tab Headings of the workbook, or the note on the heading.\n")
    with open(os.path.join(d, "README.md"), "w", encoding="utf8", newline="\n") as f:
        f.write("".join(L))
    for book in SHEET_BOOKS: write_workbook(book, kinds, helps)
    write_sheet_help(helps); write_sheet_examples(kinds, helps); write_headings_doc(kinds, helps)

def write_templates():
    d = os.path.join(ROOT, "templates/import"); os.makedirs(d, exist_ok=True)
    for fn in os.listdir(d):
        if fn.endswith(".csv"): os.remove(os.path.join(d, fn))
    rows = []
    order = ["business_units","departments","allowed_email_domains","holidays","sectors","studio_categories","people","people_private","people_costs","delegations",
             "services","brands","brand_contacts","brand_members","brand_links","contracts","contract_services","sows","sow_items",
             "opportunities","calls","growth_plans","proposals","invoices","payments","projects","milestones","tasks","task_templates",
             "ad_accounts","social_accounts","seo_sites","seo_keywords","creators","studio_items","competitors","kpi_targets","requisitions","qc_templates"]
    tmap = {t["name"]: t for t in TABLES}
    for t in TABLES:
        h = csv_header(t)
        if not h: continue
        with open(os.path.join(d, f"{t['name']}.csv"), "w", encoding="utf8", newline="") as f:
            csv.writer(f).writerow(h)
        fillers = sorted({b for c in t["columns"] if c["imp"] for b in c["by"] if b in ROLE_CODES})
        rows.append((order.index(t["name"]) if t["name"] in order else 99, t, h, fillers))
    rows.sort(key=lambda r: r[0])
    write_sheets(order)
    L = ["# CSV import templates\n\nGenerated by `spec/spec.py`. One file per sheet, header row only. Load them in the order below (later sheets refer to earlier ones) from **Admin, Imports** in the panel. One exception to the order: `brand_members.csv` (14) comes before contracts (16, 17), so at go-live the Business Head loads it; the Digital Marketing Head, the Operations Head and the Team Lead can add people to a brand only once it has a contract with a service of their unit or department. Each file is validated row by row before anything is written; nothing is applied until every row passes.\n\n",
         "**Formats.** Dates `YYYY-MM-DD`. Times `YYYY-MM-DD HH:MM` in IST. Money columns end in `_inr` and take rupees (`35000` or `35000.50`); the importer stores paise and refuses a money column without `_inr`. Yes/no columns take `true` or `false`. Lists (e.g. `services_interested`) are separated by `;`. Columns ending in `_email`, `_slug`, `_code` or `_key` refer to another sheet by that value (a person by work email, a brand by slug, a service by code); so do `contract_number`, `invoice_number` and `sow_contract_number` (the SOW of the contract with that number). Where a column ends in `_id`, write what you know: `site_id` takes the domain of the website, `social_account_id` the network and the page (`instagram:urbanthreads`) or the client and the network (`urban-threads:instagram`), `scope_id` the work email of the person or the code of the department or unit. Save as **CSV UTF-8**; semicolons or tabs between the columns are taken too, an Excel workbook is not. Set phone numbers, UTRs and dates to text before typing: a number the spreadsheet cut to `9.19E+11` is refused. Capitals and spaces are taken in choices and codes (`Team Lead` is `team_lead`, `Social Media` is `social_media`). Leave a cell empty when there is nothing to fill in: `N/A` and `-` are refused. `performance_terms` looks like `{\"rate\": 10, \"basis\": \"ad_spend_pct\"}`. `rate_card` looks like `{\"reel\": 1500000}` and is in **paise**, the one amount that is.\n\n",
         "**Trying again.** At most 12 checks in 10 minutes for each person, refused files included. The same file a second time does no harm: the check says on which day it was loaded, and no row comes in twice. It is not the way to correct what is loaded: in the sheets without a key of their own (contacts, links, deals, tasks) a row comes in as a new one when a cell of it was changed in the file, or when the record was changed, archived or lost in the panel. The check compares what is stored, so another order in a list or another day of the same `period_month` makes no difference. Only payments without a reference are asked about instead of refused. How to save a sheet, step by step, and what each message means: docs/12 part 10.\n\n",
         "**People.** Managers above the people who report to them. A manager is the Founder, the Business Head, the Digital Marketing Head, the Operations Head, the Head of Sales or a Team Lead; nobody else can be one, so the people of HR and Finance go under the Business Head. The work email must be of a domain in `allowed_email_domains`. Whoever was entered before the load (docs/12 part 9) stays out of the file.\n\n",
         "**Contracts of clients from before the panel.** Load `contracts.csv`, then `contract_services.csv`. A contract needs its number, comes in with the status it has now, and is refused when the client's live contract came from a deal in the panel, when it is active or paused and its term is over or the client has left, and when it starts before 2010 or more than a year from now. A number that differs only in capitals, spaces or the kind of dash is the same number. GST (0 to 40 percent) and payment terms (0 to 180 days) are taken as the file has them. Services that do not add up to the contract's fee are taken, and the check names the contract. A mistake is corrected on the brand's **Billing** tab. Services are added only to contracts loaded this way. Nobody gets a message. The alert for the monthly invoice starts the month after the load; an active contract that renews within 30 days shows as due for renewal, because it is.\n\n",
         "**What those clients have signed.** Load `sows.csv` (one row for each contract), then `sow_items.csv` (one row for each deliverable and what it is a month). The Business Head or the Founder loads it, because whoever approves a SOW decides what counts. Only for contracts that were loaded from a file and still run, one scope at a time for each, and only a scope that was signed by the day the contract was loaded; a later one goes through a deal and its approval. Not while the client has a deal whose SOW is being agreed or is in force. It comes in as signed on the day the file says: nobody approves it again and nobody gets a message. A line names a service of that contract and a quantity above zero. The deliverables of a month are planned from the day of the load on: nothing is opened for the time before, and in the month of the load only the days from then on are due. Lines can be added for 30 days, and a scope that was loaded wrongly can be taken back on the brand's page for as long, while nothing was delivered on it; after that it can only be ended. It also ends with its contract, and rests while that is paused.\n\n",
         "**Invoices.** One with `issued_on`, up to today, counts as sent on that day: nobody is asked to send it again, and it is followed up when `due_on` has passed. Leave `issued_on` empty for one the client does not have yet; it then stands under **To send**. A credit note always comes in as not sent. `total_inr` is `amount_inr` plus `gst_inr`.\n\n",
         "**Payments** name the invoice by its number, with the client beside it: a number that belongs to another client is refused, so that a mistyped one books nothing. The same payment (invoice, amount, date and reference, however the reference is written) is not loaded twice; a second one on the same day has its own reference. The check asks about a payment that may be there already because one of the two has no reference, more than is due, TDS above 20 percent and a year before 2010; it does not refuse them.\n\n",
         "**Recurring work** (`task_templates.csv`). `items` is the list of tasks: `[{\"title\": \"Follow up unpaid invoices\", \"effort\": \"s\", \"offset_days\": 0}]`, with the effort `xs`, `s`, `m`, `l` or `xl` and the working days until the task is due. `recurrence` is `FREQ=DAILY`, `FREQ=WEEKLY;BYDAY=MO,TH` or `FREQ=MONTHLY;BYMONTHDAY=25` (`-1` is the last day). `gives_to` says who gets the tasks: `lead` (the lead of the department, also when the cell is empty), `person` (with `person_work_email`; somebody of the department when one is named), `role` (with `for_role`; everybody who has it, in the department when one is named, else in the company) or `brand_managers` (the Account Manager of each active client, one task for each client). `due_time` is India time, `15:00`. A list to start from, with the regular work of every role, is `templates/starter/task_templates.csv`; it is loaded here like any other file.\n\n",
         "**Never put passwords, tokens, bank account, card, PAN or Aadhaar numbers in any sheet.** The importer rejects columns it does not know.\n\n",
         "**Who loads a sheet.** \"Filled by\" is who owns the data in it. \"Loaded by\" is who can load the file: the upload rule (docs/04 §3) lets the Portal Admin upload any sheet, the Founder and the Business Head any sheet but `people_private.csv` (user decision 2026-12-25), Finance its billing sheets, HR its people sheets and the holidays, the Head of Sales also contracts and their services, and the leads and heads (Digital Marketing Head, Operations Head, Head of Sales, Account Manager, Team Lead) `brands.csv` and `brand_members.csv` (user decision 2026-12-24). Every row is then written as the uploader, through the same row and column rules as the panel. So a sheet loads only for an uploader who may also write its rows: the Account Manager, the Digital Marketing Head, the Operations Head and the Team Lead may upload `brands.csv` but every row is refused (only the Founder, the Business Head and the Head of Sales create brands); of `brand_members.csv` the Account Manager loads the rows of its own brands; the Operations Head loads people of Agency, Studio, AI Studio and Tech, and the Digital Marketing Head people of a unit they head (or their home unit), onto brands with a live contract line of that same unit; the Team Lead loads people of its own or led department, for that department, onto brands with a live contract line of it. None of the three adds themselves, the Founder or the Business Head, or an `account_manager` row. Contracts come first: until a brand has a contract with a service of their unit or department, these three are refused with \"No live contract line of your unit or department on this brand yet\", so at go-live the Business Head loads all the members. The Portal Admin holds no business records (docs/04 §1), so it loads the reference sheets only.\n\n",
         "| Order | File | Filled by | Loaded by | Columns |\n|---|---|---|---|---|\n"]
    for i, (o, t, h, fillers) in enumerate(rows, 1):
        top = [] if t["name"] == "people_private" else ["founder", "bh"]
        loaders = ', '.join(loader_name(b) for b in top + IMPORT_LOADERS.get(t['name'], []))
        L.append(f"| {i} | `{t['name']}.csv` | {', '.join(ROLE_NAME[b] for b in fillers) or 'Portal Admin'} | {loaders} | {', '.join(h)} |\n")
    with open(os.path.join(d, "README.md"), "w", encoding="utf8", newline="\n") as f:
        f.write("".join(L))
    return len(rows)

def sql_lit(s):
    return "'" + str(s).replace("'", "''") + "'"

def write_sql():
    """Reference schema: enums, tables, keys, foreign keys, comments. No RLS policies, triggers
    or functions beyond current_person_id(): those are hand-written migrations (BUILD_PLAN.md)."""
    L = ["-- Generated by spec/spec.py. Do not edit by hand.\n",
         "-- Reference schema for supabase/migrations/*_core_schema.sql. The db-engineer copies it into the\n",
         "-- first migration, then adds RLS, triggers and functions in later migrations.\n\n",
         "create extension if not exists citext with schema extensions;\n\n",
         "-- The person row of the signed-in user. plpgsql so it can be created before the table exists.\n",
         "create or replace function public.current_person_id() returns uuid\n  language plpgsql stable security definer set search_path = public as $$\n",
         "begin\n  return (select p.id from public.people p where p.auth_user_id = auth.uid() and p.employment_status <> 'exited');\nend $$;\n\n"]
    for n, e in ENUMS.items():
        L.append(f"create type public.{n} as enum ({', '.join(sql_lit(v) for v in e['values'])});\n")
    L.append("\n")
    fks = []
    for t in TABLES:
        defs = []
        for c in t["columns"]:
            sqlt = c["sql"]
            if sqlt in ENUMS: sqlt = f"public.{sqlt}"
            parts = [c["name"], sqlt]
            if c["default"] == "generated":
                parts.append("generated always as identity")
            elif c["default"] is not None:
                parts.append(f"default {c['default']}")
            if "pk" in c["flags"]: parts.append("primary key")
            elif "req" in c["flags"]: parts.append("not null")
            if "uniq" in c["flags"] and "pk" not in c["flags"]: parts.append("unique")
            defs.append("  " + " ".join(parts))
            if c["fk"]:
                target = next(x for x in TABLES if x["name"] == c["fk"])
                tpk = next((x["name"] for x in target["columns"] if "pk" in x["flags"]), "id")
                fks.append(f"alter table public.{t['name']} add foreign key ({c['name']}) references public.{c['fk']}({tpk});\n")
        for k in t.get("keys", []):
            if k["kind"] == "pk": defs.append(f"  primary key ({', '.join(k['columns'])})")
            elif k["kind"] == "unique": defs.append(f"  unique nulls not distinct ({', '.join(k['columns'])})")
        L.append(f"create table public.{t['name']} (\n" + ",\n".join(defs) + "\n);\n")
        L.append(f"alter table public.{t['name']} enable row level security;\n")
        L.append(f"comment on table public.{t['name']} is {sql_lit(t['purpose'])};\n")
        for c in t["columns"]:
            note = f"{c['desc']} [filled by: {', '.join(c['by'])}]" + (" [restricted personal data]" if c["pii"] else "") + (" [computed]" if "gen" in c["flags"] else "")
            L.append(f"comment on column public.{t['name']}.{c['name']} is {sql_lit(note)};\n")
        for k in t.get("keys", []):
            if k["kind"].startswith("where"):
                L.append(f"create unique index on public.{t['name']} ({', '.join(k['columns'])}) {k['kind']};\n")
        L.append("\n")
    L.append("-- Foreign keys (added after all tables so order does not matter)\n")
    L += fks
    L.append("\n-- Indexes on every foreign key column\n")
    for t in TABLES:
        for c in t["columns"]:
            if c["fk"] and "pk" not in c["flags"] and c["name"] not in ("created_by", "updated_by"):
                L.append(f"create index on public.{t['name']} ({c['name']});\n")
    with open(os.path.join(ROOT, "spec/schema.sql"), "w", encoding="utf8", newline="\n") as f:
        f.write("".join(L))

# --------------------------------------------------------------------------------------
# Reference data (seeded in every environment). From docs/00-company-profile.md.
# --------------------------------------------------------------------------------------
UNITS = [  # code, name, tagline, sort
    ("agency", "Kiganto Agency", "Discover. Market. Grow.", 1),
    ("studio", "Kiganto Studio", "Imagine. Create. Inspire.", 2),
    ("ai_studio", "Kiganto AI", "Generate. Automate. Innovate.", 3),
    ("tech", "Kiganto Tech", "Design. Develop. Scale.", 4),
    ("shared", "Shared functions", None, 5),
    ("management", "Management", None, 6),
]
ALLOWED_EMAIL_DOMAINS = ["kigantoglobal.com"]  # Q-01 answered 2026-12-22: the only Google Workspace domain allowed to sign in

DEPARTMENTS = [  # unit, code, name; the delivery ones in the order of the menu (private.menu_order, web lib/units.ts)
    ("agency", "social_media", "Social media"), ("agency", "performance_ads", "Performance ads"),
    ("agency", "seo", "SEO"), ("agency", "influencer", "Influencers"),
    ("studio", "studio", "Studio"), ("ai_studio", "ai", "Kiganto AI"), ("tech", "tech", "Tech"),
    ("shared", "sales", "Sales"), ("shared", "sales_ops", "Sales operations"),
    ("shared", "account_management", "Account management"), ("shared", "hr", "HR"),
    ("shared", "talent", "Talent management"), ("shared", "finance", "Finance"),
    ("management", "management", "Management"),
]
SERVICES = [  # unit, department, code, name, deliverable unit
    ("agency", "performance_ads", "performance_marketing", "Performance marketing", "campaigns"),
    ("agency", "seo", "seo_ai_search", "SEO and AI search", "keywords"),
    ("agency", "social_media", "social_media", "Social media management", "posts"),
    ("agency", "influencer", "influencer_pr", "Influencer marketing and PR", "creators"),
    ("agency", "performance_ads", "growth_retention", "Growth and retention", "journeys"),
    ("agency", "performance_ads", "strategy_analytics", "Strategy and analytics", "reports"),
    ("studio", "studio", "content_creation", "Content creation", "pieces"),
    ("studio", "studio", "video_production", "Video production", "videos"),
    ("studio", "studio", "creative_design", "Creative design", "creatives"),
    ("studio", "studio", "photography", "Photography", "photos"),
    ("studio", "studio", "editing_animation", "Editing and animation", "edits"),
    ("studio", "studio", "creator_production", "Creator (UGC) production", "videos"),
    ("tech", "tech", "web_development", "Web development", "milestones"),
    ("tech", "tech", "app_development", "App development", "milestones"),
    ("tech", "tech", "saas_software", "SaaS and software", "milestones"),
    ("tech", "tech", "ecommerce", "E-commerce", "milestones"),
    ("tech", "tech", "integrations_infra", "Integrations and infrastructure", "milestones"),
    ("ai_studio", "ai", "ai_creative", "AI creative production", "creatives"),
    ("ai_studio", "ai", "ai_websites", "AI websites", "milestones"),
    ("ai_studio", "ai", "chatbots", "Chatbots", "milestones"),
    ("ai_studio", "ai", "ai_agents", "AI agents", "milestones"),
    ("ai_studio", "ai", "workflow_automation", "Workflow automation", "milestones"),
    ("ai_studio", "ai", "ai_consulting", "AI consulting", "hours"),
]
# TODO(Q-16): a DRAFT of the 28 sectors (the prototype's list), used by brands, leads and the creator database,
# until the real list is confirmed. Change a line here before go-live. Seeded once (on conflict do nothing), so a
# name the Portal Admin changes stays; nothing is deleted (G-02).
SECTORS = [  # code, name
    ("beauty", "Beauty"), ("fashion", "Fashion"), ("food", "Food"), ("fitness_sports", "Fitness and sports"),
    ("wellness", "Wellness"), ("tech_gadgets", "Tech and gadgets"), ("home_decor", "Home and decor"), ("travel", "Travel"),
    ("parenting", "Parenting"), ("finance", "Finance"), ("education", "Education"), ("health", "Health"),
    ("automotive", "Automotive"), ("gaming", "Gaming"), ("comedy", "Comedy"), ("music", "Music"),
    ("lifestyle", "Lifestyle"), ("jewellery", "Jewellery"), ("real_estate", "Real estate"), ("pets", "Pets"),
    ("books", "Books"), ("art_design", "Art and design"), ("business", "Business"), ("photography", "Photography"),
    ("sustainability", "Sustainability"), ("regional", "Regional"), ("weddings", "Weddings"),
    ("entertainment", "Entertainment"),
]
assert len(SECTORS) == 28 and len({c for c, _ in SECTORS}) == 28
# TODO(Q-17): a DRAFT of the 28 Studio categories, until the list is confirmed. Seeded once (on conflict do
# nothing), so names the Studio Team Lead changes at /studio/categories stay. Change a line here, or there.
STUDIO_CATEGORIES = [  # code, name
    ("product_photography", "Product photography"), ("model_photography", "Model photography"),
    ("lifestyle_photography", "Lifestyle photography"), ("food_photography", "Food photography"),
    ("fashion_photography", "Fashion and lookbook photography"), ("location_photography", "Store and location photography"),
    ("event_photography", "Event photography"), ("team_photography", "Founder and team portraits"),
    ("ad_film", "Ad film"), ("brand_film", "Brand film"), ("product_video", "Product video"),
    ("reel", "Reels and short videos"), ("testimonial_video", "Testimonial video"),
    ("explainer_video", "Explainer video"), ("event_video", "Event video"), ("podcast_video", "Podcast and interview video"),
    ("ugc_video", "UGC video"), ("behind_the_scenes", "Behind the scenes"),
    ("video_editing", "Video editing"), ("photo_retouching", "Photo retouching"),
    ("motion_graphics", "Motion graphics"), ("animation_2d", "2D animation"), ("animation_3d", "3D animation and renders"),
    ("social_creative", "Social media creatives"), ("ad_creative", "Ad creatives"),
    ("marketplace_listing", "Marketplace listing images"), ("print_packaging", "Print and packaging design"),
    ("ai_creative", "AI creatives"),
]
assert len(STUDIO_CATEGORIES) == 28 and len({c for c, _ in STUDIO_CATEGORIES}) == 28

# TODO(Q-21): a general 10-point checklist, until Kiganto's own QC checklist and editing SOP are shared. Seeded once,
# only while no checklist for posts exists, so what a Team Lead writes at /agency/content/checklists stays.
QC_CHECKLIST = [  # code, question, required (required: the answer must be yes; else "does not apply" is fine too)
    ("spelling", "Spelling and grammar are right in the caption and on the creative", True),
    ("brief", "It says and shows what the brief asks for", True),
    ("brand_look", "Logo, colours and fonts follow the brand's guidelines", True),
    ("size", "Size and length suit the platform and the format", True),
    ("safe_area", "On a phone nothing important is cut off or covered", True),
    ("claims", "Prices, offers and claims are correct and approved", False),
    ("rights", "We may use the music, the photos and the people in it", True),
    ("links", "Links, tags, mentions and hashtags are right", False),
    ("subtitles", "The video can be followed without sound", False),
    ("account", "It is set for the right account", True),
]

SETTINGS = {  # key: (value, description). Values marked Q-xx are placeholders until QUESTIONS.md is answered.
    "timezone": ("Asia/Kolkata", "Display time zone"),
    "daily_update_cutoff": ("18:30", "Latest time for the daily update (Q-11)"),
    "daily_update_reminder": ("12:30", "Reminder of the daily update (Q-11)"),
    "weekly_summary_due": ({"weekday": 1, "time": "11:00"}, "Weekly summary due (Monday 11:00)"),
    "panel_opened_on": ("", "The day the panel was opened to people; empty while it is not. No daily update or weekly summary is owed for an earlier day"),
    "client_daily_report_time": ("10:30", "Client daily report time, in the morning, about the day before (Q-10)"),
    "billing_rules": ({"min_monthly_per_category_paise": 3500000, "min_per_deed_paise": 10000000}, "Billing minimums (Q-15)"),
    "client_issue_sla_hours": ({"critical": 2, "high": 4, "medium": 10, "low": 20}, "Client issue response SLA in working hours (Q-13)"),
    "defect_sla_hours": ({"critical": 10, "high": 20, "medium": 50, "low": 100}, "Time to fix a defect in working hours, by severity; a day is 10 (P4-T08 default, not confirmed)"),
    "project_steps": (["Research", "Strategy", "Planning", "Execution", "Reporting"], "The steps a new project can start with, in order (Q-33)"),
    "review_sla_working_days": (1, "Review turnaround SLA"),
    "creative_replacement_working_days": (5, "Working days to replace a tired ad (KPI STU-08; user decision, 28 Dec 2026)"),
    "lead_routing_sla_working_hours": (2, "Lead assignment SLA"),
    "lead_first_response_sla_working_hours": (4, "First response SLA"),
    "working_hours": ({"start": "09:30", "end": "19:30"}, "Office hours used for working-hour SLAs (Q-12)"),
    "remark_default_reply_by": ({"instruction": "next_working_day_end", "question": "next_working_day_end", "feedback": "2_working_days", "decision": "2_working_days", "escalation": "4_working_hours"}, "Default reply-by per remark type"),
    "remark_auto_resolve_working_days": (3, "Done-check auto-resolves after this"),
    "notification_email_delay_min": (30, "Email only if unread after this many minutes"),
    "digest_time": ("09:00", "Morning digest"),
    "quiet_hours": ({"start": "21:00", "end": "08:00"}, "Default quiet hours"),
    "meta_attribution": ({"click_days": 7, "view_days": 1}, "Meta attribution setting (Q-26)"),
    "internal_brands_in_revenue": (False, "Internal brands excluded from revenue (Q-14)"),
    "joiner_tools": ([
        {"code": "google_workspace", "label": "Google Workspace account", "owner": "portal_admin"},
        {"code": "laptop", "label": "Laptop", "owner": "portal_admin"},
        {"code": "kiganto_crm", "label": "Kiganto CRM login", "owner": "portal_admin"},
        {"code": "drive_folders", "label": "Shared Drive folders", "owner": "manager"},
        {"code": "meta_business", "label": "Meta Business Manager access", "owner": "team_lead"},
        {"code": "google_ads", "label": "Google Ads manager account access", "owner": "team_lead"},
        {"code": "canva", "label": "Canva team seat", "owner": "team_lead"},
        {"code": "adobe", "label": "Adobe Creative Cloud seat", "owner": "team_lead"},
        {"code": "figma", "label": "Figma seat", "owner": "team_lead"},
        {"code": "github", "label": "GitHub organisation", "owner": "team_lead"}],
        "Tools offered in the New joiner panel; each becomes a joiner checklist item for its owner (Q-41)"),
    "people_requests_in_panel": ({"leave": True, "hr_requests": True}, "Whether leave and HR requests are asked for in the panel; set one to false when HRMS takes it over (Q-09)"),
    "hr_request_sla_working_hours": (20, "HR request response time in working hours, 20 = 2 working days (placeholder, Q-09)"),
    "leave_request_sla_working_hours": (20, "Time to decide a leave request in working hours, 20 = 2 working days (KPI HR-03; default, Q-09)"),
    "sheet_sync_minutes": (15, "How often each person's Google Sheet is read (F28)"),
    "people_sheets_folder": ("Shared drive / People sheets", "Where new Google Sheets are made; set by Portal Admin (Q-42)"),
    "page_owners": ({"ads": "department_lead", "content": "department_lead", "seo": "department_lead", "creators": "department_lead",
                     "studio": "department_lead", "ai": "department_lead", "tech": "department_lead", "sales": "sales_head",
                     "people": "hr", "performance": "hr", "hiring": "talent", "tasks": "ops", "updates": "ops", "calendar": "ops",
                     "brands": "bh", "reviews": "founder", "decisions": "founder", "depts": "bh", "projects": "ops"},
                    "Who a page remark goes to unless the writer picks someone else (03 §2)"),
}

# Role profiles: what the system sets up when a person is added with a role (Q-41 confirms the lists).
COMMON_STEPS = [
    ("profile", "Check your profile, working days and manager", "/settings/profile", True, 1),
    ("notifications", "Turn on notifications on your phone and laptop", "/settings", True, 1),
    ("policies", "Read and acknowledge company policies", "/people/me?tab=policies", True, 3),
    ("calendar", "Connect your Google Calendar (only if asked)", "/settings/calendar", False, 3),
    ("tour", "See every page you can open, in the search window", "/?tour=1", False, 1),
]
FIRST_UPDATE = ("first_update", "Write your first daily update", "/updates", True, 1)
ROLE_STEPS = {
    "founder": [("targets", "Set KPI weights and targets", "/kpis?tab=targets", False, 10), ("thresholds", "Review alert thresholds and billing rules", "/admin/alert-rules", False, 10)],
    "business_head": [("targets", "Set KPI weights and targets", "/kpis?tab=targets", True, 10), ("thresholds", "Review alert thresholds and billing rules", "/admin/alert-rules", True, 10)],
    "digital_marketing_head": [("agency_leads", "Confirm the Agency department leads", "/people?unit=agency", True, 2), ("agency_targets", "Review Agency KPI targets", "/kpis?view=unit", True, 5)],
    "operations_head": [("remit", "See which units you oversee", "/settings/access", True, 2), ("handoffs", "Review handoffs and blockers waiting", "/tasks?view=blockers", True, 2)],
    "sales_head": [("pipeline", "Review the pipeline and calls without an owner", "/sales", True, 1)],
    "sales_exec": [("leads", "Open your lead queue", "/sales?view=mine", True, 1)],
    "sales_ops": [("routing", "Check the lead routing queue", "/sales?view=routing", True, 1)],
    "account_manager": [("brands", "Review the brands handed to you and their history", "/brands?view=mine", True, 2), ("reports", "Check client reports due this week", "/reports", True, 2)],
    "team_lead": [("team", "Confirm your team and department", "/people?view=my-team", True, 1), ("dept_targets", "Review your department's KPI targets", "/kpis?view=department", True, 5), ("templates", "Set up your department's recurring tasks", "/tasks?tab=templates", False, 10)],
    "employee": [("tasks", "Open your tasks for this week", "/tasks", True, 1)],
    "hr": [("joiners", "Check joiners and their checklists", "/people?tab=joiners", True, 1)],
    "talent": [("requisitions", "Review open requisitions", "/hiring", True, 1)],
    "finance": [("billing", "Check invoices to send this month", "/billing", True, 1)],
    "portal_admin": [("integrations", "Check integration health", "/admin/integrations", True, 1)],
}
COMMON_JOINER = [
    ("Google Workspace account created", "it", "portal_admin", 0),
    ("Laptop and tools ready", "it", "portal_admin", 0),
    ("Joining documents received", "hr", "hr", 2),
    ("Policies assigned", "hr", "hr", 1),
    ("Intro meeting with the team", "manager", "manager", 1),
    ("First week's tasks assigned", "manager", "manager", 1),
]
ROLE_JOINER = {
    "team_lead": [("Set as department lead", "role", "business_head", 1)],
    "digital_marketing_head": [("Set as head of the Agency unit", "role", "founder", 1)],
    "account_manager": [("Assign brands with a handover note", "role", "sales_head", 3)],
    "sales_exec": [("Add to lead routing", "role", "sales_ops", 1)],
    "employee": [("Add to brands or projects", "role", "manager", 3)],
}
# The Portal Admin looks after the panel and delivers no work (docs/04 §3: no daily updates).
NO_DAILY_UPDATE = {"founder", "business_head", "portal_admin"}
HEAD_ROLES = {"founder", "business_head", "digital_marketing_head", "operations_head", "sales_head"}

# Google Sheet templates (F28, Q-42 confirms the columns). (key, label, type, required, maps_to)
SHEET_BASE = [("date", "Date", "date", True, "daily_updates.work_date"), ("brand", "Brand or project", "list", True, "daily_update_items.brand_id"),
              ("work", "What I did", "text", True, "daily_updates.completed"), ("hours", "Hours", "number", False, "daily_update_items.hours"),
              ("blockers", "Blockers", "text", False, "daily_updates.blocker")]
SHEET_DEPT = {
    "social_media": [("platform", "Platform", "list", True, None), ("created", "Posts created", "number", True, "daily_updates.dept_fields"), ("scheduled", "Posts scheduled", "number", True, "daily_updates.dept_fields"), ("published", "Posts published", "number", True, "daily_updates.dept_fields"), ("reels", "Reels", "number", False, None), ("stories", "Stories", "number", False, None)],
    "performance_ads": [("platform", "Platform", "list", True, None), ("campaign", "Campaign", "text", True, None), ("spend", "Spend", "money", True, "daily_updates.dept_fields"), ("results", "Results", "number", True, "daily_updates.dept_fields"), ("cpr", "Cost per result", "money", False, None), ("changes", "Changes made", "text", False, None)],
    "seo": [("pages", "Pages optimised", "number", True, "daily_updates.dept_fields"), ("keywords", "Keywords tracked", "number", False, None), ("links", "Backlinks built", "number", True, "daily_updates.dept_fields"), ("fixes", "Technical fixes", "number", False, None)],
    "influencer": [("contacted", "Creators contacted", "number", True, "daily_updates.dept_fields"), ("confirmed", "Creators confirmed", "number", True, "daily_updates.dept_fields"), ("briefs", "Briefs sent", "number", False, None), ("live", "Posts live", "number", True, "daily_updates.dept_fields")],
    "studio": [("pkg", "Package", "list", True, None), ("stage", "Shoot, edit or design", "list", True, None), ("assets", "Assets delivered", "number", True, "daily_updates.dept_fields"), ("revisions", "Revisions", "number", False, None)],
    "ai": [("feature", "Feature or model", "text", True, None), ("tickets", "Tickets closed", "number", True, "daily_updates.dept_fields"), ("demos", "Demos", "number", False, None), ("bugs", "Bugs open", "number", False, None)],
    "tech": [("tickets", "Tickets closed", "number", True, "daily_updates.dept_fields"), ("prs", "Pull requests merged", "number", True, None), ("bugs", "Bugs fixed", "number", False, None), ("deploys", "Deploys", "number", False, None)],
    "account_management": [("calls", "Client calls", "number", True, "daily_updates.dept_fields"), ("reports", "Reports sent", "number", True, "daily_updates.dept_fields"), ("invoices", "Invoices followed up", "number", False, None), ("mood", "Client mood", "list", True, None), ("escalations", "Escalations", "number", False, None)],
    "sales": [("contacted", "Leads contacted", "number", True, "daily_updates.dept_fields"), ("calls", "Calls held", "number", True, "daily_updates.dept_fields"), ("proposals", "Proposals sent", "number", True, "daily_updates.dept_fields"), ("won", "Deals won", "number", True, None), ("pipeline", "Pipeline added", "money", False, None)],
    "sales_ops": [("routed", "Leads routed", "number", True, "daily_updates.dept_fields"), ("fixes", "CRM fixes", "number", True, None), ("dupes", "Duplicates merged", "number", False, None)],
    "hr": [("joiners", "Joiners handled", "number", True, None), ("leave", "Leave requests handled", "number", True, None), ("reviews", "Reviews done", "number", False, None)],
    "talent": [("screened", "Candidates screened", "number", True, None), ("interviews", "Interviews held", "number", True, None), ("offers", "Offers made", "number", False, None)],
}
SHEET_TL = [("reviews", "Reviews done", "number", True, None), ("team_blockers", "Team blockers", "text", False, None)]
SHEET_LISTS = {"platform": ["Meta", "Google", "Instagram", "YouTube", "LinkedIn"], "mood": ["Happy", "Neutral", "At risk"],
               "stage": ["Shoot", "Edit", "Design"], "pkg": ["Monthly content", "Product shoot", "Brand film"]}
SHEET_ROLE_DEPT = [("employee", d) for d in ("social_media", "performance_ads", "seo", "influencer", "studio", "ai", "tech")] + \
                  [("team_lead", d) for d in ("social_media", "performance_ads", "seo", "influencer", "studio", "ai", "tech")] + \
                  [("account_manager", "account_management"), ("sales_exec", "sales"), ("sales_ops", "sales_ops"), ("hr", "hr"), ("talent", "talent")]

def sheet_template_rows():
    out = []
    for role, dept in SHEET_ROLE_DEPT:
        cols = SHEET_BASE + SHEET_DEPT[dept] + (SHEET_TL if role == "team_lead" else [])
        name = ROLE_NAME[[r[0] for r in ROLES if r[1] == role][0]].split(" (")[0] + " · " + [d[2] for d in DEPARTMENTS if d[1] == dept][0]
        out.append(dict(role=role, dept=dept, name=name, cols=[dict(key=k, label=l, type=t, required=q, maps_to=m, options=SHEET_LISTS.get(k), order=i + 1) for i, (k, l, t, q, m) in enumerate(cols)]))
    return out

def role_profile_rows():
    rows = []
    for code, app, name in ROLES:
        steps = [dict(code=c, label=l, link_path=lp, required=r, due_working_days=d) for c, l, lp, r, d in COMMON_STEPS]
        if app not in NO_DAILY_UPDATE:
            c, l, lp, r, d = FIRST_UPDATE; steps.append(dict(code=c, label=l, link_path=lp, required=r, due_working_days=d))
        steps += [dict(code=c, label=l, link_path=lp, required=r, due_working_days=d) for c, l, lp, r, d in ROLE_STEPS.get(app, [])]
        joiner = [dict(item=i, category=c, owner=o, due_working_days=d) for i, c, o, d in COMMON_JOINER + ROLE_JOINER.get(app, [])]
        kpis = [k["code"] for k in KPIS_LIVE if k["role"] == app and not k["department"]]
        rows.append(dict(role=app, home_page=f"home/{app}", daily_update_required=app not in NO_DAILY_UPDATE,
                         capacity=10 if app in HEAD_ROLES else 20, kpis=kpis, steps=steps, joiner=joiner))
    return rows

def write_reference_sql():
    d = os.path.join(ROOT, "supabase", "seed"); os.makedirs(d, exist_ok=True)
    q = sql_lit
    L = ["-- Generated by spec/spec.py. Reference data for every environment. Idempotent.\n\n"]
    for code, name, tag, sort in UNITS:
        L.append(f"insert into public.business_units (code, name, tagline, sort) values ({q(code)}, {q(name)}, {q(tag) if tag else 'null'}, {sort}) on conflict (code) do update set name = excluded.name, tagline = excluded.tagline, sort = excluded.sort;\n")
    L.append("\n")
    for dom in ALLOWED_EMAIL_DOMAINS:
        L.append(f"insert into public.allowed_email_domains (domain) values ({q(dom.lower())}) on conflict (domain) do nothing;\n")
    L.append("\n")
    for unit, code, name in DEPARTMENTS:
        L.append(f"insert into public.departments (unit_id, code, name) select id, {q(code)}, {q(name)} from public.business_units where code = {q(unit)} on conflict (code) do update set name = excluded.name, unit_id = excluded.unit_id;\n")
    L.append("\n")
    for unit, dept, code, name, du in SERVICES:
        L.append(f"insert into public.services (unit_id, department_id, code, name, deliverable_unit, min_monthly_fee) select u.id, d.id, {q(code)}, {q(name)}, {q(du)}, 3500000 from public.business_units u, public.departments d where u.code = {q(unit)} and d.code = {q(dept)} on conflict (code) do update set name = excluded.name, unit_id = excluded.unit_id, department_id = excluded.department_id, deliverable_unit = excluded.deliverable_unit;\n")
    L.append("\n")
    L.append("-- TODO(Q-16): draft list, to be confirmed. Never overwrites a name changed since.\n")
    for code, name in SECTORS:
        L.append(f"insert into public.sectors (code, name) values ({q(code)}, {q(name)}) on conflict (code) do nothing;\n")
    L.append("-- TODO(Q-17): draft list, to be confirmed. Never overwrites a name changed in the panel.\n")
    for code, name in STUDIO_CATEGORIES:
        L.append(f"insert into public.studio_categories (code, name) values ({q(code)}, {q(name)}) on conflict (code) do nothing;\n")
    L.append("-- TODO(Q-21): a general checklist, only while there is none for posts.\n")
    items = json.dumps([{"code": c, "question": t, "required": need} for c, t, need in QC_CHECKLIST])
    L.append(f"insert into public.qc_templates (name, applies_to, items) select 'General post checklist', 'content_item', {q(items)}::jsonb where not exists (select 1 from public.qc_templates where applies_to = 'content_item');\n")
    L.append("\n")
    for k, (v, desc) in SETTINGS.items():
        L.append(f"insert into public.settings (key, value, description) values ({q(k)}, {q(json.dumps(v))}::jsonb, {q(desc)}) on conflict (key) do nothing;\n")
    L.append("\n")
    for k in KPIS:
        L.append(f"insert into public.kpi_definitions (code, name, role, department_code, formula, unit, direction, cadence, evidence, cadence_text, sort, retired, active) values ({q(k['code'])}, {q(k['name'])}, {q(k['role'])}, {q(k['department']) if k['department'] else 'null'}, {q(k['formula'])}, {q(k['unit'])}, {q(k['direction'])}, {q(k['cadence'])}, {q(k['evidence'])}, {q(k['cadence_text'])}, {k['sort']}, {str(k['retired']).lower()}, false) on conflict (code) do update set name = excluded.name, formula = excluded.formula, unit = excluded.unit, direction = excluded.direction, cadence = excluded.cadence, evidence = excluded.evidence, cadence_text = excluded.cadence_text, sort = excluded.sort, retired = excluded.retired;\n")
    L.append("\n")
    sevmap = {"critical": "critical", "high": "high", "medium": "medium", "low": "low"}
    for a in ALERTS:
        sev = a["severity"].split(";")[0].strip()
        sev = sevmap.get(sev, "medium")
        L.append(f"insert into public.alert_rules (code, name, severity, params, schedule) values ({q(a['code'])}, {q(a['name'])}, {q(sev)}, {q(json.dumps(a['params']))}::jsonb, {q(a['schedule'])}) on conflict (code) do update set name = excluded.name, schedule = excluded.schedule;\n")
    L.append("\n")
    for r in role_profile_rows():
        arr = "array[" + ", ".join(q(c) for c in r["kpis"]) + "]::text[]" if r["kpis"] else "'{}'::text[]"
        L.append(f"insert into public.role_profiles (role, home_page, daily_update_required, capacity_points_per_week, default_kpi_codes, get_started_steps, joiner_items) values ({q(r['role'])}, {q(r['home_page'])}, {str(r['daily_update_required']).lower()}, {r['capacity']}, {arr}, {q(json.dumps(r['steps']))}::jsonb, {q(json.dumps(r['joiner']))}::jsonb) on conflict (role) do update set home_page = excluded.home_page, default_kpi_codes = excluded.default_kpi_codes, get_started_steps = excluded.get_started_steps, joiner_items = excluded.joiner_items;\n")
    L.append("\n")
    for t in sheet_template_rows():
        L.append(f"insert into public.sheet_templates (role, department_id, name) select {q(t['role'])}, id, {q(t['name'])} from public.departments where code = {q(t['dept'])} and not exists (select 1 from public.sheet_templates s where s.role = {q(t['role'])} and s.department_id = departments.id);\n")
        for c in t["cols"]:
            opts = ("array[" + ", ".join(q(o) for o in c["options"]) + "]::text[]") if c["options"] else "null"
            L.append(f"insert into public.sheet_template_columns (template_id, col_key, label, col_type, required, options, maps_to, col_order) select s.id, {q(c['key'])}, {q(c['label'])}, {q(c['type'])}, {str(c['required']).lower()}, {opts}, {q(c['maps_to']) if c['maps_to'] else 'null'}, {c['order']} from public.sheet_templates s join public.departments d on d.id = s.department_id where s.role = {q(t['role'])} and d.code = {q(t['dept'])} on conflict (template_id, col_key) do nothing;\n")
    with open(os.path.join(d, "reference.sql"), "w", encoding="utf8", newline="\n") as f:
        f.write("".join(L))

def write_pgtap():
    d = os.path.join(ROOT, "supabase", "tests", "schema"); os.makedirs(d, exist_ok=True)
    tests = []
    for t in TABLES:
        tests.append(f"select has_table('public', {sql_lit(t['name'])}, 'table {t['name']} exists');")
        tests.append(f"select is((select relrowsecurity from pg_class where oid = 'public.{t['name']}'::regclass), true, 'RLS on {t['name']}');")
        for c in t["columns"]:
            tests.append(f"select has_column('public', {sql_lit(t['name'])}, {sql_lit(c['name'])}, '{t['name']}.{c['name']} exists');")
            if "req" in c["flags"] or "pk" in c["flags"]:
                tests.append(f"select col_not_null('public', {sql_lit(t['name'])}, {sql_lit(c['name'])}, '{t['name']}.{c['name']} not null');")
            if c["pii"]:
                # The audit trigger (P1-T05) masks columns whose comment carries this marker.
                tests.append(f"select ok(coalesce((select col_description(a.attrelid, a.attnum) from pg_attribute a where a.attrelid = 'public.{t['name']}'::regclass and a.attname = {sql_lit(c['name'])}) like '%[restricted personal data]%', false), '{t['name']}.{c['name']} is marked restricted, so the audit log masks it');")
    npii = sum(1 for t in TABLES for c in t["columns"] if c["pii"])
    tests.append(f"select is((select count(*)::int from pg_attribute a join pg_class r on r.oid = a.attrelid join pg_namespace n on n.oid = r.relnamespace where n.nspname = 'public' and r.relkind = 'r' and a.attnum > 0 and not a.attisdropped and col_description(a.attrelid, a.attnum) like '%[restricted personal data]%'), {npii}, 'exactly the {npii} spec pii columns carry the restricted marker');")
    body = "-- Generated by spec/spec.py. Fails when migrations drift from the spec.\nbegin;\nselect plan(%d);\n%s\nselect * from finish();\nrollback;\n" % (len(tests), "\n".join(tests))
    with open(os.path.join(d, "00_spec_columns.test.sql"), "w", encoding="utf8", newline="\n") as f:
        f.write(body)
    return len(tests)

def notification_kind_rows():
    """NOTIFS sorted by kind, the order the generated SQL and its pin test use."""
    return sorted(NOTIFS, key=lambda n: n[0])

def write_notification_kinds_sql():
    """The notification kinds in SQL (P1-T12). spec/notification_kinds.sql holds the two functions the
    database reads them from; a migration copies the file verbatim (supabase/migrations/*_14_cron.sql
    first), and supabase/tests/schema/01_notification_kinds.test.sql pins what the database returns to
    this list, so a spec change fails the test until a new migration copies the regenerated file."""
    rows = notification_kind_rows()
    def prio(n): return "null" if n[1] == "by_severity" else sql_lit(n[1])
    kinds = ",\n    ".join(f"({sql_lit(n[0])}, {prio(n)}::public.notif_priority, {'true' if n[5] else 'false'})" for n in rows)
    chans = ",\n    ".join(f"({sql_lit(n[0])}, {'true' if n[2] else 'false'}, {sql_lit(n[3])}, {'true' if n[4] else 'false'})" for n in rows)
    sql = ("-- Generated by spec/spec.py from NOTIFS. Do not edit by hand. A migration copies this file verbatim;\n"
           "-- supabase/tests/schema/01_notification_kinds.test.sql pins the database to the same list.\n"
           "-- Needs schemas threads (P1-T09) and delivery (P1-T12).\n\n"
           f"-- Kind, default priority (null = the caller passes it: alert_raised goes by severity) and whether a\n"
           f"-- person may mute it. {len(rows)} kinds.\n"
           "create or replace function threads.notification_kinds()\n"
           "  returns table (kind text, priority public.notif_priority, can_mute boolean)\n"
           "  language sql stable set search_path = public, pg_temp as $$\n"
           f"  values\n    {kinds};\n$$;\n\n"
           "-- Default channels per kind (in-app is always on): push, email (now, if_unread, digest, none or\n"
           "-- by_severity) and WhatsApp (critical items only, for people who opted in).\n"
           "create or replace function delivery.kind_channels()\n"
           "  returns table (kind text, push boolean, email text, whatsapp boolean)\n"
           "  language sql stable set search_path = public, pg_temp as $$\n"
           f"  values\n    {chans};\n$$;\n")
    with open(os.path.join(ROOT, "spec/notification_kinds.sql"), "w", encoding="utf8", newline="\n") as f:
        f.write(sql)
    want_k = ",\n         ".join(f"({sql_lit(n[0])}, {'null::text' if n[1] == 'by_severity' else sql_lit(n[1]) + '::text'}, {'true' if n[5] else 'false'})" for n in rows)
    want_c = ",\n         ".join(f"({sql_lit(n[0])}, {'true' if n[2] else 'false'}, {sql_lit(n[3])}::text, {'true' if n[4] else 'false'})" for n in rows)
    test = ("-- Generated by spec/spec.py from NOTIFS. Fails when the notification kinds in the database drift from\n"
            "-- the spec: copy spec/notification_kinds.sql into a new migration after changing NOTIFS.\n"
            "begin;\nselect plan(3);\n"
            "select results_eq(\n  $$ select k.kind, k.priority::text, k.can_mute from threads.notification_kinds() k order by k.kind collate \"C\" $$,\n"
            f"  $$ values\n         {want_k} $$,\n"
            f"  'threads.notification_kinds(): the {len(rows)} kinds of the spec, with priority (null = by severity) and can_mute');\n"
            "select results_eq(\n  $$ select k.kind, k.push, k.email, k.whatsapp from delivery.kind_channels() k order by k.kind collate \"C\" $$,\n"
            f"  $$ values\n         {want_c} $$,\n"
            f"  'delivery.kind_channels(): push, email and WhatsApp defaults of the {len(rows)} kinds');\n"
            "select is_empty(\n  $$ select kind from threads.notification_kinds() except select kind from delivery.kind_channels() $$,\n"
            "  'every kind notify() accepts has delivery defaults');\n"
            "select * from finish();\nrollback;\n")
    d = os.path.join(ROOT, "supabase", "tests", "schema"); os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "01_notification_kinds.test.sql"), "w", encoding="utf8", newline="\n") as f:
        f.write(test)

def push_endpoint_check():
    """The CHECK expression on push_subscriptions (P1-T11): an active row's endpoint is https, at most
    PUSH_ENDPOINT_MAX characters, on a PUSH_HOSTS host or a subdomain of one, port 443 or none, then a
    path with no space, control character or backslash (written \x5c: Postgres does not take "\\" in a
    bracket expression). No user name or password can pass: '@' is not
    allowed in the host part. Expired rows are exempt, so dispatch can always mark an old row expired."""
    hosts = "|".join(h.replace(".", "\\.") for h in PUSH_HOSTS)
    pattern = "^https://([a-z0-9-]+\\.)*(" + hosts + ")(:443)?/[^[:space:][:cntrl:]\\x5c]*$"
    return f"expired_at is not null or (length(endpoint) <= {PUSH_ENDPOINT_MAX} and endpoint ~* {sql_lit(pattern)})"

def write_push_endpoint():
    """spec/push_hosts.json (read by the web pin test), spec/push_endpoint.sql (a migration copies it
    verbatim) and supabase/tests/schema/02_push_endpoint.test.sql (pins the database to the spec)."""
    NL = "\n"
    for h in PUSH_HOSTS:
        if not re.fullmatch(r"[a-z0-9-]+(\.[a-z0-9-]+)+", h): problems.append(f"PUSH_HOSTS: bad host {h}")
    expr = push_endpoint_check()
    with open(os.path.join(ROOT, "spec/push_hosts.json"), "w", encoding="utf8", newline=NL) as f:
        json.dump({"hosts": PUSH_HOSTS, "max_length": PUSH_ENDPOINT_MAX}, f, indent=1)
    sql = NL.join([
        "-- Generated by spec/spec.py from PUSH_HOSTS. Do not edit by hand. A migration copies this file verbatim;",
        "-- supabase/tests/schema/02_push_endpoint.test.sql pins the database to the same check. A later change to",
        "-- PUSH_HOSTS needs a new migration that replaces the constraint.",
        "alter table public.push_subscriptions",
        "  add constraint push_subscriptions_endpoint_allowed",
        f"  check ({expr});", ""])
    with open(os.path.join(ROOT, "spec/push_endpoint.sql"), "w", encoding="utf8", newline=NL) as f:
        f.write(sql)
    good = []
    for h in PUSH_HOSTS:
        good += [f"https://{h}/send/a1", f"https://a-1.b2.{h}/send/a2", f"https://{h}:443/w/?token=a3"]
    bad = ["http://fcm.googleapis.com/send/b1", "https://push.example.test/send/b2",
           "https://fcm.googleapis.com.evil.test/send/b3", "https://evilfcm.googleapis.com.test/send/b4",
           "https://evil-fcm.googleapis.com.example/b5", "https://user@fcm.googleapis.com/send/b6",
           "https://fcm.googleapis.com@evil.test/send/b7", "https://fcm.googleapis.com:8443/send/b8",
           "https://fcm.googleapis.com", "https://fcm.googleapis.com?x=b10", "https://fcm.googleapis.com/send/b 11",
           "https://fcm.googleapis.com/send" + "\\" + "b12", "https://fcm.googleapis.com/send/" + "x" * PUSH_ENDPOINT_MAX,
           "ftp://fcm.googleapis.com/send/b14", "https://127.0.0.1/send/b15", "https://localhost/send/b16"]
    tests = [
        NL.join(["select is(",
                 "  (select pg_get_constraintdef(c.oid) from pg_constraint c",
                 "    where c.conrelid = 'public.push_subscriptions'::regclass and c.conname = 'push_subscriptions_endpoint_allowed'),",
                 "  (select pg_get_constraintdef(c.oid) from pg_constraint c",
                 "    where c.conrelid = 'pg_temp.spec_push'::regclass and c.conname = 'spec_push_endpoint_allowed'),",
                 "  'push_subscriptions_endpoint_allowed is exactly the spec check (PUSH_HOSTS)');"]),
        NL.join(["select is((select convalidated from pg_constraint",
                 "    where conrelid = 'public.push_subscriptions'::regclass and conname = 'push_subscriptions_endpoint_allowed'), true,",
                 "  'the check is validated: every stored row passes it');"])]
    def label(e):
        return (e if len(e) < 80 else e[:40] + f"... ({len(e)} characters)").replace("'", "''")
    for e in good:
        tests.append(f"select lives_ok($$ insert into pg_temp.spec_push (endpoint) values ({sql_lit(e)}) $$, 'allowed: {label(e)}');")
    for e in bad:
        tests.append(f"select throws_ok($$ insert into pg_temp.spec_push (endpoint) values ({sql_lit(e)}) $$, '23514', null, 'refused: {label(e)}');")
    tests.append(NL.join(["select lives_ok($$ insert into pg_temp.spec_push (endpoint, expired_at) values ('https://push.example.test/old', now()) $$,",
                          "  'an expired row is exempt, so dispatch can always mark an old row expired');"]))
    tests.append(NL.join(["select throws_ok($$ update pg_temp.spec_push set expired_at = null where endpoint = 'https://push.example.test/old' $$, '23514', null,",
                          "  'and it cannot become active again on a refused host');"]))
    body = NL.join([
        "-- Generated by spec/spec.py from PUSH_HOSTS. Fails when the push endpoint check in the database drifts",
        "-- from the spec: copy spec/push_endpoint.sql into a new migration after changing PUSH_HOSTS.",
        "begin;",
        f"select plan({len(tests)});",
        "create temporary table spec_push (endpoint text not null, expired_at timestamptz,",
        f"  constraint spec_push_endpoint_allowed check ({expr}));",
        *tests,
        "select * from finish();",
        "rollback;", ""])
    d = os.path.join(ROOT, "supabase", "tests", "schema"); os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "02_push_endpoint.test.sql"), "w", encoding="utf8", newline=NL) as f:
        f.write(body)

if __name__ == "__main__":
    parse()
    # every column must have a filler
    for t in TABLES:
        for c in t["columns"]:
            if not c["by"]: problems.append(f"{t['name']}.{c['name']}: nobody fills it")
    if problems:
        print("SPEC CHECK FAILED:"); [print(" -", p) for p in problems]; sys.exit(1)
    write_json(); write_data_model(); write_sheets_and_kpis(); write_kpi_inputs(); write_alerts_doc(); write_sql(); write_reference_sql(); write_notification_kinds_sql(); write_push_endpoint(); nt = write_pgtap(); n = write_templates()
    ncols = sum(len(t["columns"]) for t in TABLES)
    print(f"ok: {len(TABLES)} tables, {ncols} columns, {len(ENUMS)} enums, {len(KPIS)} KPIs, {len(ALERTS)} alert rules, {len(NOTIFS)} notification kinds, {n} import templates, {nt} schema tests")
