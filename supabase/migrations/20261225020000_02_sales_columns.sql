-- P2-T02 (1 of 3): three proposal columns (spec proposals.services, below_billing_rule,
-- review_requested_at) and their read path. Nothing is dropped.
--   services             the service codes this version prices. The billing rule counts them (docs/02 F4) and
--                        an approval covers them, so they sit on the version and not only on the deal.
--   below_billing_rule   computed on save, as contracts.below_billing_rule.
--   review_requested_at  when the version was last sent for approval (alert proposal_approval_waiting).
alter table public.proposals
  add column services text[],
  add column below_billing_rule boolean,
  add column review_requested_at timestamptz;
comment on column public.proposals.services is 'Service codes this version prices (from the deal unless named) [filled by: am, sales]';
comment on column public.proposals.below_billing_rule is 'True when under the per-category or per-deed minimum; empty while there is no price [filled by: sys] [computed]';
comment on column public.proposals.review_requested_at is 'When it was last sent for approval [filled by: sys]';

-- proposals has column grants instead of a table SELECT (02_rls_helpers section B): value and monthly_value
-- stay the only hidden columns.
grant select (services, below_billing_rule, review_requested_at) on public.proposals to authenticated;

create or replace view public.proposals_public with (security_invoker = true) as
select pr.id, pr.opportunity_id, pr.version, pr.status, pr.brief_sent_at, pr.prepared_by, pr.approver_id,
       pr.approved_at, h.value, h.monthly_value, pr.term_months, pr.file_url, pr.sent_at, pr.valid_until,
       pr.decision_due_on, pr.follow_up_due_on, pr.last_follow_up_at,
       pr.created_at, pr.created_by, pr.updated_at, pr.updated_by,
       pr.services, pr.below_billing_rule, pr.review_requested_at
from public.proposals pr
left join lateral private.proposals_hidden(pr.id) h on true;

-- opportunity_stage_history: people only add the note (spec: note @sales/am). The stage, the times and who
-- moved it are the trigger's record, which the conversion and days-in-stage KPIs read.
revoke update on public.opportunity_stage_history from authenticated;
grant update (note) on public.opportunity_stage_history to authenticated;
