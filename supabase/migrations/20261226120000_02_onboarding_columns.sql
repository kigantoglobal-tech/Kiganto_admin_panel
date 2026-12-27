-- P2-T05 (1 of 3): columns for the client onboarding (docs/02 F5), from spec/spec.py.
--   onboarding_items.opportunity_id  a second deal of a brand gets its own checklist, so the first deal's ticks
--                                    never open the gate of the second
--   platform_access                  one row per platform the client gives access to: not requested, request sent,
--                                    connected or not needed, with who and when. Partner or manager access only: there
--                                    is no place for a login or a password (G-07).
-- status and platform are text with a check, like meetings.status.

alter table public.onboarding_items add column opportunity_id uuid;
comment on column public.onboarding_items.opportunity_id is 'The deal this onboarding belongs to; a second deal of the brand has its own checklist [filled by: sys]';
comment on column public.onboarding_items.done_by is 'Who closed it (done or not applicable); empty when the panel read it from the records [filled by: sys]';
alter table public.onboarding_items add foreign key (opportunity_id) references public.opportunities(id);
create index on public.onboarding_items (opportunity_id);
alter table public.onboarding_items drop constraint onboarding_items_brand_id_item_code_key;
alter table public.onboarding_items add unique nulls not distinct (brand_id, opportunity_id, item_code);

create table public.platform_access (
  id uuid default gen_random_uuid() primary key,
  brand_id uuid not null,
  platform text not null,
  status text default 'not_requested' not null,
  not_needed_reason text,
  requested_at timestamptz,
  requested_by uuid,
  connected_at timestamptz,
  connected_by uuid,
  created_at timestamptz default now() not null,
  created_by uuid default current_person_id(),
  updated_at timestamptz default now() not null,
  updated_by uuid default current_person_id(),
  unique nulls not distinct (brand_id, platform),
  constraint platform_access_platform_known
    check (platform in ('meta_business', 'google_ads', 'google_analytics', 'search_console', 'youtube', 'linkedin')),
  constraint platform_access_status_known
    check (status in ('not_requested', 'request_sent', 'connected', 'not_needed'))
);
alter table public.platform_access enable row level security;
comment on table public.platform_access is 'Access to the client''s accounts, one row per platform: partner or manager access only, never a password (G-07).';
comment on column public.platform_access.id is 'Primary key [filled by: sys]';
comment on column public.platform_access.brand_id is 'Brand [filled by: sys, am]';
comment on column public.platform_access.platform is 'meta_business, google_ads, google_analytics, search_console, youtube, linkedin [filled by: sys, am]';
comment on column public.platform_access.status is 'not_requested, request_sent, connected, not_needed [filled by: am]';
comment on column public.platform_access.not_needed_reason is 'Required for not_needed [filled by: am]';
comment on column public.platform_access.requested_at is 'When the request was sent [filled by: sys]';
comment on column public.platform_access.requested_by is 'Who sent it [filled by: sys]';
comment on column public.platform_access.connected_at is 'When the access was confirmed [filled by: sys]';
comment on column public.platform_access.connected_by is 'Who confirmed it [filled by: sys]';
comment on column public.platform_access.created_at is 'Created [filled by: sys]';
comment on column public.platform_access.created_by is 'Creator [filled by: sys]';
comment on column public.platform_access.updated_at is 'Last change [filled by: sys]';
comment on column public.platform_access.updated_by is 'Last changed by [filled by: sys]';
alter table public.platform_access add foreign key (brand_id) references public.brands(id);
alter table public.platform_access add foreign key (requested_by) references public.people(id);
alter table public.platform_access add foreign key (connected_by) references public.people(id);
alter table public.platform_access add foreign key (created_by) references public.people(id);
alter table public.platform_access add foreign key (updated_by) references public.people(id);
create index on public.platform_access (brand_id);
create index on public.platform_access (requested_by);
create index on public.platform_access (connected_by);

-- Same as the brand (docs/04 §3 Brands): read by who sees the brand, written by who edits it.
create policy platform_access_select on public.platform_access for select to authenticated
  using (brand_id in (select private.visible_brands()));
create policy platform_access_insert on public.platform_access for insert to authenticated
  with check ((select public.can_edit_brand(brand_id)));
create policy platform_access_update on public.platform_access for update to authenticated
  using ((select public.can_edit_brand(brand_id)))
  with check ((select public.can_edit_brand(brand_id)));

select audit.attach_all();
