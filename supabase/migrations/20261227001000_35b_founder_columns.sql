-- P2-T11, user decisions of 27 December 2026: the columns and the kind of request the next file works with.
--   1  The Founder approves whoever the Business Head makes HR: a setup request of its own kind.
--   2  A complaint about the Business Head is read by the Founder only: a mark on the HR request.
-- The new enum value is used from the next file on, because a new value cannot be used where it is added.

alter type public.setup_request_kind add value if not exists 'hr_role';

alter table public.hr_requests
  add column founder_only boolean not null default false,
  add column given_to_hr_at timestamptz;
comment on column public.hr_requests.founder_only is 'About the Business Head: only the Founder and the person who wrote it read it [filled by: emp]';
comment on column public.hr_requests.given_to_hr_at is 'When the Founder gave it to HR, who read it from then on [filled by: sys]';
grant select (founder_only, given_to_hr_at) on public.hr_requests to authenticated;

create or replace view public.hr_requests_public with (security_invoker = true) as
select hr.id, hr.person_id, h.summary, hr.status, hr.due_at, hr.resolved_at, hr.created_at, hr.created_by, hr.updated_at, hr.updated_by,
       hr.founder_only, hr.given_to_hr_at
from public.hr_requests hr left join lateral private.hr_requests_hidden(hr.id) h on true;
