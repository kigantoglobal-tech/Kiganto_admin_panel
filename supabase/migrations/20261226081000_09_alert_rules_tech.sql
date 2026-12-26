-- P4-T08 (2 of 2): proposal_approval_waiting (docs/02 F26, docs/03 §5, spec A(...)), in P1-T13's engine
-- (20261223140000_08_alerts_engine).
--
--   proposal_approval_waiting  project   owner its approver   daily (09:00 IST)
--
-- Only projects: sales proposals are never approved (user decision 2026-12-25, Q-15).
-- P2-T02 (20261225020200) lists the code in alerts.registry_sales(), with this ladder, and has a first version of
-- the rule. This file sorts later: the rule function below replaces that version, and no registry is added here,
-- or the rule would run twice.
--
-- What alert text may say (09_alert_rules_work header): the rule's own words, the code and dates. Never the
-- project's name, its client or its value.
-- A project awaiting its internal approval for `days` (3) days. waiting_since empties when it is approved or
-- returned (private.tech_projects_flow, public.decide_project_proposal). Owner: its approver while they have
-- access and can open the project (threads.record_readers), else the Business Head, who opens every project.
create or replace function alerts.rule_proposal_approval_waiting(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('proposal_approval_waiting:' || p.id)::text, 'project'::text, p.id,
         case when p.approver_id = any (threads.record_readers('project', p.id, null))
              then p.approver_id else setup.holder('business_head') end,
         alerts.rule_severity('proposal_approval_waiting'), 'Project waiting for approval: ' || p.code,
         'Waiting since ' || alerts.at_text(p.waiting_since) || '. The proposal is not sent before it is approved.',
         '/tech/projects/' || p.code, null::text, p.brand_id, p.department_id
  from public.projects p
  where p.status = 'awaiting_approval' and p.approved_at is null
    and p.waiting_since <= p_now - make_interval(days => alerts.num('proposal_approval_waiting', 'days', 3)::int);
$$;

revoke all on function alerts.rule_proposal_approval_waiting(timestamptz)
  from public, anon, authenticated, service_role;
