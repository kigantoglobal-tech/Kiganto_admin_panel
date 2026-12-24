-- P1-T21 round 2 (1 of 3): what the approval-first joiner sheet needs in the schema (security H-1; user
-- decision 2026-12-24 "approval first"; spec/spec.py joiner_setups and E joiner_setup_status).
--   * joiner_setup_status 'submitted': the sheet was sent to the Business Head (or the Founder) because
--     its role is one HR does not add alone. A value added by ALTER TYPE cannot be used in the
--     transaction that adds it, so the functions that use it are in the next migration,
--     20261224400300_06_triggers_joiners_r2.sql.
--   * joiner_setups.approver_id, submitted_at, decided_at, decision_note (spec), readable like the other
--     columns of the sheet (only draft stays hidden: 03_policy_shape_t04's list of 35 is unchanged);
--     written only by the definer functions of the next migration (the guard refuses API writes).
--   * joiner_setups_public gains the four columns at the end (create or replace keeps the others).
alter type public.joiner_setup_status add value if not exists 'submitted' after 'draft';

alter table public.joiner_setups
  add column if not exists approver_id uuid,
  add column if not exists submitted_at timestamptz,
  add column if not exists decided_at timestamptz,
  add column if not exists decision_note text;
alter table public.joiner_setups add foreign key (approver_id) references public.people(id);
create index if not exists joiner_setups_approver_id_idx on public.joiner_setups (approver_id);

comment on table public.joiner_setups is 'The new joiner sheet. HR fills it in the New joiner side panel (docs/09 §8); it is a draft until HR clicks Create, which creates the person and starts everything in F27. For a role HR does not add alone (anything but employee, sales executive and talent) Create sends it to the Business Head, or the Founder, who approves it and so creates the person.';
comment on column public.joiner_setups.status is 'draft, submitted (waiting for the approver), created, cancelled [filled by: hr, sys]';
comment on column public.joiner_setups.approver_id is 'Who approves the sheet when HR does not add the role alone: the Business Head, or the Founder (no Business Head, or a unit head post) [filled by: sys]';
comment on column public.joiner_setups.submitted_at is 'When HR sent it for approval [filled by: sys]';
comment on column public.joiner_setups.decided_at is 'When the approver approved or declined it [filled by: sys]';
comment on column public.joiner_setups.decision_note is 'The approver''s note; required to decline [filled by: bh, founder]';

grant select (approver_id, submitted_at, decided_at, decision_note) on public.joiner_setups to authenticated;

create or replace view public.joiner_setups_public with (security_invoker = true) as
select js.id, js.work_email, js.full_name, js.role, js.department_id, js.manager_id, js.joining_on, js.status,
       js.step, h.draft, js.checks, js.tools, js.policies, js.intro_meeting_at, js.buddy_id, js.welcome_note,
       js.sheet_setup_by, js.sheet_template_id, js.sheet_link, js.sheet_columns, js.person_id,
       js.created_person_at, js.cancelled_reason, js.created_at, js.created_by, js.updated_at, js.updated_by,
       js.approver_id, js.submitted_at, js.decided_at, js.decision_note
from public.joiner_setups js
left join lateral private.joiner_setups_hidden(js.id) h on true;
comment on view public.joiner_setups_public is 'joiner_setups with the private step (draft) for HR only (docs/09 §8).';
