-- P3-T05 (1 of 4): the content calendar and the QC gate (docs/02 F11; docs/04 §3 "Content, ads, SEO, influencer,
-- studio"). No policy is changed and nothing is widened. private.column_guard_rules() is not redefined (P2-T04 has
-- its newest text): its rules for content_items still hold, and the ones added here are in this file's guards.
--
--   Section A  Columns (spec first, G-03), https links, one account once.
--   Section B  The checklists (qc_templates).
--   Section C  Posts: the statuses, the QC gate, what clears QC, who fills what.
--   Section D  Reviews of a post: changes asked for, and the client's answer.
--   Section E  Social accounts.
--   Section F  What the pages ask.
--
-- The gate (section C, last step) binds every writer: signed-in people, jobs, the sync, imports and the table's
-- owner. Nothing is scheduled or published without a passed QC. The other rules bind signed-in people only
-- (current_user = authenticated), as the neighbours' guards do. Messages are fixed text (no record content);
-- web/src/app/(app)/agency/content/_lib/errors.ts turns them into plain words.

-- =====================================================================================================
-- A. Columns
-- =====================================================================================================
alter table public.content_items
  add column asset_url text,
  add column content_version int default 1 not null,
  add column worker_ids uuid[],
  add column qc_late_reason text,
  add column views bigint,
  add column external_post_id text;
alter table public.content_items
  add constraint content_items_asset_url_https
    check (asset_url is null or asset_url ~* '^https://[^[:space:]/@]+(/[^[:space:]]*)?$'),
  add constraint content_items_published_url_https
    check (published_url is null or published_url ~* '^https://[^[:space:]/@]+(/[^[:space:]]*)?$');
create index on public.content_items (planned_publish_at);
alter table public.reviews add column content_version int;
alter table public.social_accounts add column last_error text;

comment on column public.content_items.asset_url is 'Final creative (https link), when it is not a Studio item [filled by: emp, tl]';
comment on column public.content_items.content_version is 'Goes up when what goes out changes (format, caption, account, creative); QC and reviews are for one version [filled by: sys]';
comment on column public.content_items.worker_ids is 'Everyone who owned or designed it in production or changed what goes out; they do not pass its QC [filled by: sys]';
comment on column public.content_items.qc_late_reason is 'Why QC was recorded after the post was scheduled or went out [filled by: tl]';
comment on column public.content_items.views is 'Post views [filled by: integ.meta, integ.youtube, integ.linkedin]';
comment on column public.content_items.external_post_id is 'The platform''s id of the post, found by the sync from its link [filled by: integ.meta, integ.youtube, integ.linkedin]';
comment on column public.content_items.reach is 'Post reach [filled by: integ.meta, integ.linkedin]';
comment on column public.content_items.engagements is 'Post engagements [filled by: integ.meta, integ.youtube, integ.linkedin]';
comment on column public.content_items.qc_checklist is 'The answered QC checklist, stored with the pass: {template_id, name, version, items: [{code, question, required, answer}]} [filled by: tl]';
comment on column public.content_items.qc_passed_by is 'QC reviewer (never someone who worked on the post) [filled by: tl]';
comment on column public.content_items.qc_passed_at is 'When QC passed (required before scheduling; empty again when the post changes) [filled by: sys]';
comment on column public.reviews.content_version is 'The version of the post a content review was given for; it must be the post''s version at that moment [filled by: sys]';
comment on column public.reviews.kind is 'internal, or client (the client''s answer to a studio item or a post, written down for them) [filled by: sys]';
comment on column public.social_accounts.last_error is 'Last sync error [filled by: sys]';
comment on column public.social_accounts.external_id is 'Platform id, found by the sync from the handle [filled by: integ.meta, integ.youtube, integ.linkedin]';
comment on column public.social_metrics_daily.date is 'Day, as the platform counts days (Meta and YouTube: Pacific time; LinkedIn: UTC) [filled by: integ.meta, integ.youtube, integ.linkedin]';

-- @Name, name, NAME and https://instagram.com/name/ are one account: compared by this key, so none is entered (and
-- counted) twice. A YouTube channel id (UC...) keeps its letters. A Facebook Page without a name is its number, which
-- stands at three places in its addresses.
create or replace function private.social_handle_key(p_handle text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case when k ~ '^UC[A-Za-z0-9_-]{22}$' then k else lower(k) end
  from (select btrim(p_handle) as h) a
  cross join lateral (select coalesce(
    (regexp_match(h, '^(?:https?://)?(?:[a-z0-9-]+\.)?(?:facebook|fb)\.com/profile\.php\?(?:[^#]*&)?id=([0-9]+)', 'i'))[1],
    (regexp_match(h, '^(?:https?://)?(?:[a-z0-9-]+\.)?(?:facebook|fb)\.com/(?:people|pages)/[^/?#]+/([0-9]+)', 'i'))[1],
    (regexp_match(h, '^(?:https?://)?(?:[a-z0-9-]+\.)?(?:facebook|fb)\.com/p/[^/?#]*-([0-9]+)/?(?:[?#]|$)', 'i'))[1],
    ltrim(regexp_replace(regexp_replace(h,
      '^(https?://)?([a-z0-9-]+\.)?(instagram|facebook|fb|youtube|linkedin|twitter|x)\.com/(company/|school/|showcase/|channel/|c/|user/)?', '', 'i'), '[/?#].*$', ''), '@')
  ) as k) b;
$$;
comment on function private.social_handle_key(text) is 'P3-T05: a social handle as it is compared: no @, no address around it, small letters.';
-- An index is maintained as the writer, so the writers need it.
revoke all on function private.social_handle_key(text) from public, anon;
grant execute on function private.social_handle_key(text) to authenticated, service_role;
create unique index social_accounts_one_handle on public.social_accounts (platform, private.social_handle_key(handle));
create unique index social_accounts_one_external_id on public.social_accounts (platform, external_id) where external_id is not null;

-- =====================================================================================================
-- B. The checklists (docs/04 and the spec: everyone reads, Team Leads write)
-- =====================================================================================================
-- One checklist is in use for each kind of work, so nobody has to choose, and nobody can choose an easier one.
create unique index qc_templates_one_in_use on public.qc_templates (applies_to) where active;

create or replace function private.guard_qc_templates() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' or public.my_role() is distinct from 'team_lead' then
    return new;  -- a job; or the policy refuses
  end if;
  new.name := btrim(new.name);
  new.active := coalesce(new.active, false);
  if new.name = '' or length(new.name) > 120 then
    raise exception using errcode = '22023', message = 'qc_templates: a checklist has a name of up to 120 characters';
  end if;
  if tg_op = 'UPDATE' and new.applies_to is distinct from old.applies_to then
    raise exception using errcode = '42501', message = 'qc_templates: what a checklist is for does not change';
  end if;
  if tg_op = 'UPDATE' and old.active and not new.active then
    raise exception using errcode = '42501', message = 'qc_templates: without a checklist in use no QC can pass; take another one into use instead';
  end if;
  if tg_op = 'INSERT' and new.applies_to not in ('content_item', 'ad_creative', 'studio_item') then
    raise exception using errcode = '22023', message = 'qc_templates: a checklist is for a post, an ad creative or a studio item';
  end if;
  if tg_op = 'INSERT' or new.items is distinct from old.items then
    if jsonb_typeof(new.items) is distinct from 'array' then
      raise exception using errcode = '22023', message = 'qc_templates: a checklist has 1 to 40 different points, each with a question, and at least one that must be yes';
    end if;
    if jsonb_array_length(new.items) not between 1 and 40
       or exists (select 1 from jsonb_array_elements(new.items) i
                  where coalesce(i ->> 'code', '') !~ '^[a-z0-9_]{1,40}$'
                     or length(btrim(coalesce(i ->> 'question', ''))) not between 1 and 300
                     or jsonb_typeof(i -> 'required') is distinct from 'boolean')
       or (select count(distinct i ->> 'code') from jsonb_array_elements(new.items) i) <> jsonb_array_length(new.items)
       or not exists (select 1 from jsonb_array_elements(new.items) i where i -> 'required' = 'true'::jsonb) then
      raise exception using errcode = '22023', message = 'qc_templates: a checklist has 1 to 40 different points, each with a question, and at least one that must be yes';
    end if;
  end if;
  return new;
end $$;
comment on function private.guard_qc_templates() is
  'P3-T05: a checklist written in the panel: a name, 1 to 40 points {code, question, required}, at least one required; what it is for is fixed; the one in use goes out only through use_qc_template.';
create trigger guard_qc_templates before insert or update on public.qc_templates
  for each row execute function private.guard_qc_templates();

-- Takes one checklist into use and the one before it out, in one step, so there is never none and never two. Definer,
-- because a person alone may not take one out (guard_qc_templates).
create or replace function public.use_qc_template(p_id uuid) returns boolean
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if public.my_role() is distinct from 'team_lead' or not exists (select 1 from public.qc_templates x where x.id = p_id) then
    return false;
  end if;
  update public.qc_templates t set active = false
  where t.active and t.id <> p_id and t.applies_to = (select x.applies_to from public.qc_templates x where x.id = p_id);
  update public.qc_templates t set active = true where t.id = p_id;
  return found;
end $$;
comment on function public.use_qc_template(uuid) is
  'P3-T05: this checklist is the one in use for its kind of work from now on. Team Leads only, as the policies on checklists; false when nothing changed.';

-- The answers as they are kept with the pass: with the questions as they are today, so a checklist that changes later
-- does not change what was checked. Sent: {template_id, version, questions: {code: text}, answers: {code: yes | no | na}}.
-- The questions are what the person read: an answer counts only for those words.
create or replace function private.qc_snapshot(p_sent jsonb, p_version int) returns jsonb
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  t public.qc_templates;
  v_items jsonb;
begin
  if (p_sent ->> 'version') is distinct from p_version::text then
    raise exception using errcode = '22023', message = 'content_items: the post is not the one you checked; look at it again';
  end if;
  select * into t from public.qc_templates x
  where x.id::text = p_sent ->> 'template_id' and x.applies_to = 'content_item' and x.active;
  if not found or exists (select 1 from jsonb_array_elements(t.items) i
                          where p_sent -> 'questions' ->> (i ->> 'code') is distinct from i ->> 'question') then
    raise exception using errcode = '22023', message = 'content_items: this checklist is not in use any more; load the current one';
  end if;
  select jsonb_agg(jsonb_build_object('code', i ->> 'code', 'question', i ->> 'question', 'required', i -> 'required',
                                      'answer', p_sent -> 'answers' ->> (i ->> 'code')) order by n)
  into v_items
  from jsonb_array_elements(t.items) with ordinality x(i, n);
  if v_items is null
     or exists (select 1 from jsonb_array_elements(v_items) i
                where coalesce(i ->> 'answer', '') <> 'yes'
                  and not (coalesce(i ->> 'answer', '') = 'na' and coalesce(i -> 'required' = 'false'::jsonb, false))) then
    raise exception using errcode = '22023',
      message = 'content_items: QC passes when every point is yes, or does not apply where that is allowed';
  end if;
  return jsonb_build_object('template_id', t.id, 'name', t.name, 'version', p_version, 'items', v_items);
end $$;
comment on function private.qc_snapshot(jsonb, int) is
  'P3-T05: the sent QC answers, checked against the checklist in use and the post''s version, with the questions of today.';

-- =====================================================================================================
-- C. Posts
-- =====================================================================================================
-- The moves (docs/02 F11). changes_requested comes from a review only (section D). A post that was marked published by
-- mistake goes back to internal review, where QC starts again.
-- web/src/app/(app)/agency/content/_lib/model.ts shows the same list.
create or replace function private.content_next_statuses(p_status public.content_status) returns public.content_status[]
  language sql immutable set search_path = public, pg_temp as $$
  select case p_status
    when 'idea' then '{brief,cancelled}'
    when 'brief' then '{idea,in_production,cancelled}'
    when 'in_production' then '{brief,internal_review,cancelled}'
    when 'internal_review' then '{in_production,client_review,approved,cancelled}'
    when 'changes_requested' then '{in_production,internal_review,cancelled}'
    when 'client_review' then '{internal_review,approved,cancelled}'
    when 'approved' then '{internal_review,client_review,scheduled,cancelled}'
    when 'scheduled' then '{approved,internal_review,published,cancelled}'
    when 'published' then '{internal_review}'
    when 'cancelled' then '{idea}'
  end::public.content_status[];
$$;
comment on function private.content_next_statuses(public.content_status) is 'P3-T05: the statuses a person may move a post to from this one (docs/02 F11).';

-- One link is one post, so that its figures are never on two. The platform's id is in the address; anything else is
-- compared as host and path. The sync finds a post by the same key.
create or replace function private.social_post_key(p_url text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  with u as (select replace(replace(p_url, '%3A', ':'), '%3a', ':') as v)
  select case
    when v ~* '^https?://([a-z0-9-]+\.)*instagram\.com/' then coalesce('ig:' || (regexp_match(v, '/(?:p|reel|reels|tv)/([A-Za-z0-9_-]+)'))[1], plain)
    when v ~* '^https?://([a-z0-9-]+\.)*youtube\.com/' then
      coalesce('yt:' || coalesce((regexp_match(v, '/(?:shorts|live|embed)/([A-Za-z0-9_-]{11})'))[1], (regexp_match(v, '[?&]v=([A-Za-z0-9_-]{11})'))[1]), plain)
    when v ~* '^https?://youtu\.be/' then coalesce('yt:' || (regexp_match(v, '^https?://[^/]+/([A-Za-z0-9_-]{11})'))[1], plain)
    when v ~* '^https?://([a-z0-9-]+\.)*linkedin\.com/' then coalesce('li:' || (regexp_match(v, 'urn:li:((?:share|ugcPost|activity):[0-9]+)'))[1], plain)
    when v ~* '^https?://([a-z0-9-]+\.)*facebook\.com/' then
      coalesce('fb:' || coalesce((regexp_match(v, '[?&](?:story_fbid|fbid|v)=([A-Za-z0-9]+)'))[1],
                                 (regexp_match(v, '/(?:posts|videos|reel|photos)/(?:[^?#]*/)?(pfbid[A-Za-z0-9]+|[0-9]{5,})/?(?:[?#]|$)'))[1]), plain)
    else plain end
  from u cross join lateral (select 'url:' || rtrim(lower(regexp_replace(regexp_replace(v, '^https?://(www\.)?', '', 'i'), '[?#].*$', '')), '/') as plain) p
  where v is not null;
$$;
comment on function private.social_post_key(text) is 'P3-T05: what a post''s link is compared by: the platform''s id of the post in it, else host and path.';

create or replace function private.post_link_taken(p_id uuid, p_url text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.content_items c
                 where c.id <> p_id and c.published_url is not null and private.social_post_key(c.published_url) = private.social_post_key(p_url));
$$;
comment on function private.post_link_taken(uuid, text) is 'P3-T05: is this link on another post? Definer: the writer may not read every brand''s posts, and is told only yes or no.';
create or replace function private.brand_has_client(p_brand uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select b.kind = 'client' from public.brands b where b.id = p_brand), true);
$$;
comment on function private.brand_has_client(uuid) is 'P3-T05: a client''s brand, not one of Kiganto''s own. Definer: a department''s writer may not read the brand row.';

-- Everyone who worked on what goes out: the post's own list, its owner and designer, and the people of the Studio item it
-- uses (Studio keeps them: every owner since production began and whoever put in files). Definer: a Social lead may not
-- read the Studio item, and is told only that somebody worked on it.
create or replace function private.content_workers(p_workers uuid[], p_owner uuid, p_designer uuid, p_studio_item uuid) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select array_remove(coalesce(p_workers, '{}') || array[p_owner, p_designer]
    || coalesce((select coalesce(s.worker_ids, '{}') || case when s.stage not in ('brief', 'scheduled') then array[s.owner_id] else '{}' end
                 from public.studio_items s where s.id = p_studio_item), '{}'), null);
$$;
comment on function private.content_workers(uuid[], uuid, uuid, uuid) is 'P3-T05: everyone who worked on what a post sends out, the people of its Studio item included. They do not check or review it.';
create or replace function private.studio_item_has_files(p_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.studio_items s where s.id = p_id and s.asset_url is not null and s.stage <> 'cancelled');
$$;
comment on function private.studio_item_has_files(uuid) is 'P3-T05: is there something to check behind this Studio item? Definer, as content_workers.';

-- P1-T04b's guard (QA O-1, security I-3) with F11's rules. What goes out is: format, caption, account, Studio item and
-- creative link. The planned time is not part of it: a post that moves by a day keeps its QC.
--   any writer   what goes out changed: QC and the client's approval were for the old version, so they are cleared, and
--                a post past internal review goes back to it. The same when the person who passed QC becomes its owner
--                or designer, and when a live post is taken back.
--   any writer   what goes out does not change while the post is live: first it is taken back.
--   any writer   THE GATE: scheduled and published need a passed QC.
--   QC           at internal review, by a Team Lead (column_guard_rules) who did not work on the post, with every point
--                of the checklist in use answered for this version. Nothing goes past internal review without it.
--   live         a post with a time or a link is live. If it went out without QC that is said, not hidden: the link is
--                recorded, the status waits, and qc_skipped tells the Team Lead, who checks it afterwards and says why.
--                Its planned time stays as it was; the Team Lead takes back a mistake.
--   account      a post for a social platform is scheduled, or recorded as live, on an account: without one it counts in
--                no plan and its figures are never read. A blog post, a page and a newsletter have none.
create or replace function private.guard_content_items() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  signed_in boolean := current_user = 'authenticated';
  v_lead boolean;
  v_files boolean := false;    -- the Studio item's files were replaced (studio_files_change_posts)
  v_changed boolean := false;  -- what goes out is another version
  v_passes boolean := false;
  v_late boolean := false;
  v_no_account boolean := new.social_account_id is null and new.format not in ('blog', 'page', 'newsletter');
  v_back boolean := false;     -- sent back to internal review by this trigger, not by the person
begin
  if signed_in and not public.can_edit_brand_work(new.brand_id, 'social_media') then
    if tg_op = 'UPDATE' and public.manages_brand(old.brand_id) then
      raise exception using errcode = '42501',
        message = 'content_items: the Account Manager records the client''s answer; the Social team makes the other changes';
    end if;
    return new;  -- the policy refuses
  end if;
  v_lead := public.my_role() is distinct from 'employee';

  if tg_op = 'INSERT' then
    if signed_in then
      if public.my_role() is distinct from 'team_lead' and (new.owner_id is distinct from me or new.publish_correct is false) then
        raise exception using errcode = '42501',
          message = 'content_items.owner_id, publish_correct: the Team Lead assigns the owner and marks a wrong post; others file content as its owner (docs/04 §3)';
      end if;
      if new.status not in ('idea', 'brief') or new.qc_passed_by is not null or new.qc_checklist is not null or new.qc_late_reason is not null
         or new.published_at is not null or new.published_url is not null then
        raise exception using errcode = '22023', message = 'content_items: a new post starts as an idea or a brief, with nothing checked or published yet';
      end if;
      new.id := gen_random_uuid();
      new.content_version := 1;
      new.external_post_id := null;
      new.views := null;
      new.worker_ids := null;
    end if;
    if me is not null and (new.caption is not null or new.asset_url is not null or new.studio_item_id is not null) then
      new.worker_ids := array(select distinct x from unnest(coalesce(new.worker_ids, '{}') || me) x order by x);
    end if;
  else
    if signed_in then
      if new.id is distinct from old.id or new.brand_id is distinct from old.brand_id then
        raise exception using errcode = '42501', message = 'content_items: a post stays on its brand; cancel it and file it on the other one';
      end if;
      new.content_version := old.content_version;
      new.external_post_id := old.external_post_id;
      new.views := old.views;
    end if;
    v_files := new.content_version > old.content_version;
    v_changed := v_files or (new.format, new.caption, new.social_account_id, new.studio_item_id, new.asset_url)
                              is distinct from (old.format, old.caption, old.social_account_id, old.studio_item_id, old.asset_url);
    v_passes := new.qc_passed_by is distinct from old.qc_passed_by and new.qc_passed_by is not null;
    v_late := old.published_at is not null or old.status in ('scheduled', 'published');
    new.content_version := old.content_version + v_changed::int;

    -- Who worked on it. Nobody ever leaves the list.
    new.worker_ids := array(
      select distinct w from unnest(coalesce(old.worker_ids, '{}')
        || case when old.status not in ('idea', 'brief', 'cancelled') then array[old.owner_id, old.designer_id] else '{}' end
        || case when new.status not in ('idea', 'brief', 'cancelled') then array[new.owner_id, new.designer_id] else '{}' end
        || case when v_changed then array[me] else '{}' end) w
      where w is not null order by w);

    if old.published_at is not null
       and (v_changed or (signed_in and new.published_at is not null and new.planned_publish_at is distinct from old.planned_publish_at)) then
      raise exception using errcode = '42501', message = 'content_items: the post is live, so what went out and its planned time stay as they were';
    end if;
    if signed_in then
      if old.published_at is not null and not v_lead
         and (new.published_at is distinct from old.published_at or (old.published_url is not null and new.published_url is null)) then
        raise exception using errcode = '42501', message = 'content_items: only the Team Lead takes back or corrects when a post went live';
      end if;
      if not v_passes and (new.qc_passed_by, new.qc_checklist, new.qc_late_reason)
                          is distinct from (old.qc_passed_by, old.qc_checklist, old.qc_late_reason) then
        raise exception using errcode = '42501', message = 'content_items: the checklist is stored when QC passes; to take QC back, ask for changes';
      end if;
      if new.client_approved_at is distinct from old.client_approved_at then
        raise exception using errcode = '42501', message = 'content_items: the client''s answer is recorded as a review';
      end if;
      if v_passes then
        if old.qc_passed_at is not null then
          raise exception using errcode = '22023', message = 'content_items: QC has passed already';
        end if;
        if v_changed or new.status is distinct from old.status or new.published_at is distinct from old.published_at then
          raise exception using errcode = '22023', message = 'content_items: save the post first, then check it';
        end if;
        if old.status <> 'internal_review' and not v_late then
          raise exception using errcode = '22023', message = 'content_items: QC is done while the post is at internal review';
        end if;
        if new.qc_passed_by is distinct from me then
          raise exception using errcode = '42501', message = 'content_items: QC is passed in your own name';
        end if;
        -- The Business Head and the Founder may check their own work, as in Studio (they write here with P2-T11).
        if public.my_role() not in ('founder', 'business_head')
           and me = any (private.content_workers(new.worker_ids, new.owner_id, new.designer_id, new.studio_item_id)) then
          raise exception using errcode = '42501', message = 'content_items: someone who did not work on the post does its QC';
        end if;
        if nullif(btrim(coalesce(new.caption, '')), '') is null and new.asset_url is null
           and not private.studio_item_has_files(new.studio_item_id) then
          raise exception using errcode = '22023', message = 'content_items: there is no caption and no creative to check yet';
        end if;
        new.qc_checklist := private.qc_snapshot(new.qc_checklist, old.content_version);
        new.qc_passed_at := now();
        new.qc_late_reason := case when v_late then nullif(btrim(coalesce(new.qc_late_reason, '')), '') end;
        if v_late and new.qc_late_reason is null then
          raise exception using errcode = '22023', message = 'content_items: say why QC comes after the post was scheduled or went out';
        end if;
        if old.published_at is not null then
          new.status := 'published';
        end if;
      end if;
    end if;

    -- What the approvals were for is not what goes out any more; or it was live, and is taken back.
    if (old.published_at is not null and new.published_at is null)
       or old.published_at is null and old.status <> 'published'
       and (v_changed
            or ((new.owner_id, new.designer_id) is distinct from (old.owner_id, old.designer_id)
                and new.qc_passed_by = any (array[new.owner_id, new.designer_id])
                and not exists (select 1 from public.people p where p.id = new.qc_passed_by and p.role in ('founder', 'business_head')))) then
      -- A job that sends the new version with its own QC keeps that QC.
      if new.qc_passed_at is not distinct from old.qc_passed_at then
        new.qc_passed_by := null;
        new.qc_passed_at := null;
        new.qc_checklist := null;
        new.qc_late_reason := null;
      end if;
      if new.client_approved_at is not distinct from old.client_approved_at then
        new.client_approved_at := null;
      end if;
      if new.status = old.status and new.status in ('client_review', 'approved', 'scheduled') and new.qc_passed_at is null
         or new.status = 'published' and not signed_in and new.published_at is null and new.qc_passed_at is null then
        new.status := 'internal_review';
        v_back := true;
      end if;
    end if;
  end if;

  if signed_in then
    if exists (select 1 from unnest(array[new.owner_id, new.designer_id]) x
               where x is not null
                 and (tg_op = 'INSERT' or (x is distinct from old.owner_id and x is distinct from old.designer_id))
                 and not exists (select 1 from public.people p where p.id = x and p.employment_status <> 'exited'
                                   and p.role in ('digital_marketing_head', 'operations_head', 'team_lead', 'employee'))) then
      raise exception using errcode = '22023', message = 'content_items: the owner and the designer are delivery people who work here';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    if signed_in then
      if new.published_url is not null and new.published_url is distinct from old.published_url
         and private.post_link_taken(new.id, new.published_url) then
        raise exception using errcode = '22023', message = 'content_items: this link is on another post already';
      end if;
      -- A link means it is live; and live has a time.
      if new.published_url is not null and new.published_at is null and old.published_at is null then
        new.published_at := now();
      end if;
      if v_no_account and (new.status = 'scheduled' and old.status <> 'scheduled'
                           or old.published_at is null and new.published_at is not null and old.status <> 'scheduled') then
        raise exception using errcode = '22023', message = 'content_items: choose the account first; without it the post counts in no plan and has no figures';
      end if;
      if new.published_at is distinct from old.published_at and new.published_at > now() + interval '5 minutes' then
        raise exception using errcode = '22023', message = 'content_items: a post went live now or earlier';
      end if;
      if new.status is distinct from old.status and not v_passes and not v_back then
        if new.status <> all (private.content_next_statuses(old.status)) then
          raise exception using errcode = '22023', message = 'content_items: this is not the next status (docs/02 F11)';
        end if;
        if not v_lead and (new.status = 'cancelled' or old.status in ('published', 'cancelled')) then
          raise exception using errcode = '42501', message = 'content_items: only the Team Lead cancels a post, opens it again or takes back that it was published';
        end if;
        if old.published_at is not null and new.published_at is not null and old.status <> 'published' then
          raise exception using errcode = '22023', message = 'content_items: the post is live without QC; the Team Lead checks it first, or takes the link back';
        end if;
        if new.status in ('client_review', 'approved') and new.qc_passed_at is null then
          raise exception using errcode = '22023', message = 'content_items: QC comes before the client and before approval';
        end if;
        if new.status = 'approved' and old.status in ('internal_review', 'client_review') and new.client_approved_at is null
           and not v_lead and private.brand_has_client(new.brand_id) then
          raise exception using errcode = '42501', message = 'content_items: only the Team Lead goes on without the client''s approval';
        end if;
        if old.status = 'published' then
          new.published_at := null;
          new.published_url := null;
        end if;
      end if;
      if new.status = 'published' and new.published_at is null then
        if old.status = 'published' then
          raise exception using errcode = '22023', message = 'content_items: a published post has a time';
        end if;
        new.published_at := now();
      end if;
      if new.published_at is null then
        new.published_url := null;
      elsif new.status = 'cancelled' then
        raise exception using errcode = '22023', message = 'content_items: a cancelled post is not live; open it again first';
      elsif new.status <> 'published' and new.qc_passed_at is not null then
        raise exception using errcode = '22023', message = 'content_items: mark the post as published to record when it went live';
      end if;
    end if;
    -- Work starts again: what was approved before is over.
    if new.status is distinct from old.status and new.published_at is null
       and new.status in ('idea', 'brief', 'in_production', 'internal_review', 'changes_requested', 'cancelled') then
      new.qc_passed_by := null;
      new.qc_passed_at := null;
      new.qc_checklist := null;
      new.qc_late_reason := null;
      new.client_approved_at := null;
    elsif new.status = 'client_review' and old.status = 'approved' then
      new.client_approved_at := null;
    end if;
    -- Another link is another post: the figures of the first do not stay.
    if new.published_url is distinct from old.published_url and new.external_post_id is not distinct from old.external_post_id then
      new.external_post_id := null;
      new.reach := null;
      new.engagements := null;
      new.views := null;
    end if;
  end if;

  -- The gate, for every writer. A row that was past it before the gate existed may still be changed (and checked).
  if new.status in ('scheduled', 'published') and (new.qc_passed_at is null or new.qc_passed_by is null)
     and (tg_op = 'INSERT' or (new.status, new.qc_passed_at, new.qc_passed_by) is distinct from (old.status, old.qc_passed_at, old.qc_passed_by)) then
    raise exception using errcode = '22023', message = 'content_items: nothing is scheduled or published before QC has passed';
  end if;
  return new;
end $$;
comment on function private.guard_content_items() is
  'P1-T04b, P3-T05: posts: the QC gate for every writer; a change of what goes out clears QC and the client''s approval; and for signed-in writers the statuses of docs/02 F11, who passes QC and with which answers, live posts, and the columns the database fills.';

-- The files of a Studio item are part of the posts that use it.
create or replace function private.studio_files_change_posts() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.content_items c set content_version = c.content_version + 1
  where c.studio_item_id = new.id and c.published_at is null and c.status not in ('published', 'cancelled');
  return null;
end $$;
comment on function private.studio_files_change_posts() is
  'P3-T05: a Studio item''s new files clear the QC and the client''s approval of the posts that use it and are not live.';
create trigger studio_files_change_posts after update of asset_url on public.studio_items
  for each row when (new.asset_url is distinct from old.asset_url) execute function private.studio_files_change_posts();

-- A QC that passed is the internal review (docs/02 F11; KPI SOC-03 counts first rounds). One recorded afterwards is not.
create or replace function private.content_qc_review() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if public.current_person_id() is null then
    return null;  -- a job or a migration
  end if;
  insert into public.reviews (record_type, record_id, round, reviewer_id, decision, note, kind, content_version)
  select 'content_item', new.id, coalesce(max(r.round), 0) + 1, new.qc_passed_by, 'approved', 'QC checklist passed', 'internal', new.content_version
  from public.reviews r where r.record_type = 'content_item' and r.record_id = new.id;
  return null;
end $$;
comment on function private.content_qc_review() is 'P3-T05: a passed QC is written down as the post''s internal review, approved.';
create trigger content_qc_review after update on public.content_items
  for each row when (old.qc_passed_at is null and new.qc_passed_at is not null and new.qc_late_reason is null)
  execute function private.content_qc_review();

-- =====================================================================================================
-- D. Reviews of a post
-- =====================================================================================================
-- Who may review stays public.can_review and the reviews policies. At internal review: someone who did not work on the
-- post asks for changes; approving is the checklist. At client review: the client's answer, written down by the brand's
-- Account Manager, whoever covers that person's approvals, the Business Head or the Founder (docs/04 §3 note 8, as in
-- Studio). An answer is for one version of the post. A recorded decision is history and is not edited.
create or replace function private.lock_content_item(p_id uuid) returns public.content_items
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  c public.content_items;
begin
  if not public.can_see_record('content_item', p_id) then
    return null;
  end if;
  select * into c from public.content_items x where x.id = p_id for update;
  return c;
end $$;
comment on function private.lock_content_item(uuid) is 'P3-T05: locks a post the caller reads and returns it as it is now; null when they do not read it.';

create or replace function public.can_record_content_answer(p_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select public.can_review('content_item', p_id)
     and exists (
       select 1 from public.content_items c join public.brands b on b.id = c.brand_id
       where c.id = p_id
         and (public.manages_brand(b.id)
              or public.my_role() in ('business_head', 'founder')
              or (b.account_manager_id is not null and public.delegated_to_me(b.account_manager_id, 'approvals')
                  and public.current_person_id() <> all (private.content_workers(c.worker_ids, c.owner_id, c.designer_id, c.studio_item_id)))));
$$;
comment on function public.can_record_content_answer(uuid) is
  'P3-T05: a reviewer of the post who is the brand''s Account Manager, covers their approvals without having worked on the post, or is the Business Head or the Founder.';

create or replace function private.guard_content_reviews() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  c public.content_items;
  me uuid := public.current_person_id();
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if 'content_item' in (old.record_type, new.record_type) then
      raise exception using errcode = '42501', message = 'reviews: a recorded review of a post is not edited; record a new one';
    end if;
    new.content_version := old.content_version;
    return new;
  end if;
  if new.record_type is distinct from 'content_item' then
    new.content_version := null;
    return new;
  end if;
  if not public.can_review('content_item', new.record_id) then
    return new;  -- the policy refuses
  end if;
  c := private.lock_content_item(new.record_id);
  if c.id is null then
    return new;
  end if;
  if c.published_at is not null then
    raise exception using errcode = '22023', message = 'reviews: this post is live already';
  end if;
  if c.status = 'client_review' then
    if not public.can_record_content_answer(new.record_id) then
      raise exception using errcode = '42501', message = 'reviews: the client''s answer is recorded by the brand''s Account Manager';
    end if;
    new.kind := 'client';
  elsif public.my_role() = 'account_manager' then
    raise exception using errcode = '22023', message = 'reviews: the client''s answer to a post is recorded while it is at client review';
  elsif c.status <> 'internal_review' then
    raise exception using errcode = '22023', message = 'reviews: a post is reviewed while it is at internal review';
  elsif me = any (private.content_workers(c.worker_ids, c.owner_id, c.designer_id, c.studio_item_id)) and public.my_role() not in ('founder', 'business_head') then
    raise exception using errcode = '42501', message = 'reviews: someone who did not work on the post reviews it';
  elsif new.decision = 'approved' then
    raise exception using errcode = '22023', message = 'reviews: a post is approved with the QC checklist';
  else
    new.kind := 'internal';
  end if;
  if new.decision = 'approved' and new.content_version is distinct from c.content_version then
    raise exception using errcode = '22023', message = 'reviews: the post is not the one you saw; look at it again';
  end if;
  if new.decision <> 'approved' and nullif(btrim(coalesce(new.note, '')), '') is null then
    raise exception using errcode = '22023', message = 'reviews: say what to change';
  end if;
  new.content_version := c.content_version;
  select coalesce(max(r.round), 0) + 1 into new.round
  from public.reviews r where r.record_type = 'content_item' and r.record_id = new.record_id;
  new.decided_at := now();
  return new;
end $$;
comment on function private.guard_content_reviews() is
  'P3-T05: reviews of a post: changes at internal review by someone who did not work on it; the client''s answer at client review; a note unless approved; for the version the person saw; kind, round and time by the database; never edited.';
-- After guard_studio_reviews (triggers run in the order of their names), which marks every other review internal.
create trigger review_content_guard before insert or update on public.reviews
  for each row execute function private.guard_content_reviews();

create or replace function private.content_review_moves() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.decision <> 'approved' then
    update public.content_items c set status = 'changes_requested'
    where c.id = new.record_id and c.status in ('internal_review', 'client_review') and c.published_at is null;
  elsif new.kind = 'client' then
    update public.content_items c set client_approved_at = new.decided_at, status = 'approved'
    where c.id = new.record_id and c.status = 'client_review';
  end if;
  return null;
end $$;
comment on function private.content_review_moves() is
  'P3-T05: asking for changes moves the post to changes requested; the client''s approval is noted on it and moves it to approved. Definer: the Account Manager does not write posts, this is all their answer does.';
create trigger content_review_moves after insert on public.reviews
  for each row when (new.record_type = 'content_item') execute function private.content_review_moves();

-- =====================================================================================================
-- E. Social accounts (docs/08): the lead side enters the handle, the plan and the owner; the sync the rest
-- =====================================================================================================
create or replace function private.guard_social_accounts() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' or not public.can_edit_brand_work(new.brand_id, 'social_media') then
    return new;  -- a job; or the policy refuses
  end if;
  if public.my_role() = 'employee' then
    raise exception using errcode = '42501', message = 'social_accounts: the Team Lead adds an account and sets its plan and owner';
  end if;
  -- An address that was pasted is stored as the handle in it, when it is the address of a profile on that platform.
  if new.handle ~ '[/?]' then
    if new.handle !~* (case new.platform
         when 'instagram' then '^(https?://)?([a-z0-9-]+\.)?instagram\.com/'
         when 'facebook' then '^(https?://)?([a-z0-9-]+\.)?(facebook|fb)\.com/'
         when 'youtube' then '^(https?://)?([a-z0-9-]+\.)?youtube\.com/'
         when 'linkedin' then '^(https?://)?([a-z0-9-]+\.)?linkedin\.com/(company|school|showcase)/'
         when 'x' then '^(https?://)?([a-z0-9-]+\.)?(x|twitter)\.com/' else '^$' end)
       or private.social_handle_key(new.handle) in ('p', 'reel', 'reels', 'tv', 'stories', 'explore', 'accounts', 'profile.php', 'people', 'pages', 'groups',
            'events', 'share', 'sharer', 'watch', 'photo', 'photos', 'videos', 'posts', 'shorts', 'playlist', 'results', 'live', 'home', 'i', 'search', '') then
      raise exception using errcode = '22023', message = 'social_accounts: enter the handle, such as @name';
    end if;
    new.handle := private.social_handle_key(new.handle);
  end if;
  new.handle := btrim(new.handle);
  if private.social_handle_key(new.handle) !~ '^[^[:space:]/?#@:]{1,100}$' then
    raise exception using errcode = '22023', message = 'social_accounts: enter the handle, such as @name';
  end if;
  if new.posts_per_month_target not between 0 and 500 then
    raise exception using errcode = '22023', message = 'social_accounts: planned posts a month are 0 to 500';
  end if;
  if tg_op = 'INSERT' then
    new.id := gen_random_uuid();
    new.external_id := null;
    new.connection_status := 'request_sent';
    new.last_error := null;
  else
    new.last_error := old.last_error;
    if new.id is distinct from old.id or new.brand_id is distinct from old.brand_id or new.platform is distinct from old.platform
       or (old.external_id is not null and private.social_handle_key(new.handle) is distinct from private.social_handle_key(old.handle)) then
      raise exception using errcode = '42501', message = 'social_accounts: an account keeps its brand, platform and handle once it is read; add the other one';
    end if;
  end if;
  if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
     and not exists (select 1 from public.people p where p.id = new.owner_id and p.employment_status <> 'exited'
                       and p.role in ('digital_marketing_head', 'operations_head', 'team_lead', 'employee')) then
    raise exception using errcode = '22023', message = 'social_accounts: the owner is a delivery person who works here';
  end if;
  return new;
end $$;
comment on function private.guard_social_accounts() is
  'P3-T05: social accounts in the panel: entered by the lead side, a handle and not an address, a plan of 0 to 500 posts, an owner who works here; brand and platform fixed, the handle too once the sync reads it.';
create trigger guard_social_accounts before insert or update on public.social_accounts
  for each row execute function private.guard_social_accounts();

-- =====================================================================================================
-- F. What the pages ask
-- =====================================================================================================
-- Who can pass this post's QC: Team Leads who read the post, write on the brand's posts and did not work on it. The
-- page names them, because a lead who wrote the caption cannot, and then somebody else has to be found. The guard
-- decides; triggers/content_items compares the two for everyone.
create or replace function public.content_item_reviewers(p_id uuid) returns table (id uuid, name text)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  c public.content_items;
  v_readers uuid[];
  v_brand uuid[];
begin
  if not public.can_see_record('content_item', p_id) then
    return;
  end if;
  select * into c from public.content_items x where x.id = p_id;
  v_readers := threads.record_readers('content_item', p_id, null);
  v_brand := threads.record_readers('brand', c.brand_id, null);
  return query
    select p.id, coalesce(p.display_name, p.full_name)
    from public.people p
    where p.role = 'team_lead' and p.id = any (v_readers)
      and (p.id = any (v_brand)
           or exists (select 1 from public.departments d where d.code = 'social_media' and (d.id = p.department_id or d.lead_person_id = p.id)))
      and p.id <> all (private.content_workers(c.worker_ids, c.owner_id, c.designer_id, c.studio_item_id))
    order by 2, 1;
end $$;
comment on function public.content_item_reviewers(uuid) is 'P3-T05: who can pass this post''s QC (names), for a reader of the post.';

-- =====================================================================================================
-- Grants
-- =====================================================================================================
revoke all on function private.guard_qc_templates(), private.qc_snapshot(jsonb, int), private.content_next_statuses(public.content_status),
  private.social_post_key(text), private.post_link_taken(uuid, text), private.brand_has_client(uuid), private.guard_content_items(),
  private.studio_files_change_posts(), private.content_qc_review(), private.lock_content_item(uuid), private.guard_content_reviews(),
  private.content_review_moves(), private.guard_social_accounts(), private.content_workers(uuid[], uuid, uuid, uuid),
  private.studio_item_has_files(uuid), public.use_qc_template(uuid),
  public.can_record_content_answer(uuid), public.content_item_reviewers(uuid) from public, anon, authenticated;
grant execute on function public.use_qc_template(uuid), public.can_record_content_answer(uuid), public.content_item_reviewers(uuid) to authenticated;
-- The invoker guards call these as the caller (the private schema is not in the API).
grant execute on function private.qc_snapshot(jsonb, int), private.content_next_statuses(public.content_status),
  private.post_link_taken(uuid, text), private.brand_has_client(uuid), private.lock_content_item(uuid),
  private.content_workers(uuid[], uuid, uuid, uuid), private.studio_item_has_files(uuid) to authenticated;
