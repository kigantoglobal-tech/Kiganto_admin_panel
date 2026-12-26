-- P3-T07: influencer campaigns (docs/02 F13, Influencer part; docs/04 §3 "Content, ads, SEO, influencer,
-- studio" and §6 "Creator contact fields"). The policies of 03_rls_agency are not changed and no role gains
-- anything. One role is narrowed to what the spec gives it: see section D, the Account Manager.
--
--   Section A  Columns and limits (spec first, G-03): the follow-up day, one row per creator and campaign,
--              https links, sensible numbers.
--   Section B  private.guard_creators: the handle, the lead's columns, last_outreach_at.
--   Section C  private.guard_creator_outreach: who, whom and when are fixed; the reply and the follow-up.
--   Section D  private.guard_influencer_campaigns and private.guard_creator_stage: the pipeline.
--
-- Guards are security invoker and bind signed-in callers only (current_user = authenticated), as P1-T03's:
-- seeds and jobs run as the owner. When the caller may not write the row at all, the guard steps aside and
-- the policy gives its usual 42501. Messages are fixed text: never a name, a handle or a contact detail;
-- web/src/app/(app)/agency/influencers turns them into plain words.
--
-- "Lead side" below means every writer but the Employee (today the DMH and the Team Lead). When P2-T11 lets
-- the Business Head and the Founder write, they are on it without a change here. The fee, the content
-- approval and the disclosure stay with the Team Lead (private.column_guard_rules, P1-T04b).
--
-- TODO(Q-16): the 28 sectors are a draft (spec/spec.py SECTORS, seeded by reference.sql).

-- =====================================================================================================
-- A. Columns and limits
-- =====================================================================================================
alter table public.creator_outreach add column follow_up_on date;
comment on column public.creator_outreach.follow_up_on is 'When to contact again; empty once there is an outcome [filled by: emp]';
comment on column public.creator_outreach.at is 'When it was logged [filled by: sys]';
comment on column public.creator_outreach.outcome is 'Result; closes the contact [filled by: emp]';
comment on column public.creators.profile_url is 'Profile link (https) [filled by: emp, tl]';
comment on column public.influencer_campaigns.status is 'planning, live, done, cancelled [filled by: tl]';
comment on column public.campaign_creators.live_url is 'Live post (https link) [filled by: emp]';
comment on column public.campaign_creators.rights_doc_url is 'Signed agreement (https link) [filled by: emp, tl]';

-- A creator is in a campaign once; one who was cancelled or rejected goes back on the shortlist instead.
alter table public.campaign_creators add unique nulls not distinct (campaign_id, creator_id);

-- Links only, https, with no user name or password inside (G-07, G-12); the same rule as brand_links.
alter table public.creators
  add constraint creators_profile_url_https
    check (profile_url is null or profile_url ~* '^https://[^/?#@[:space:]\\]+([/?#][^[:space:]]*)?$'),
  add constraint creators_named check (btrim(name) <> '' and btrim(handle) <> ''),
  add constraint creators_status_known check (status in ('active', 'do_not_use')),
  add constraint creators_numbers check (followers >= 0 and avg_views >= 0),
  add constraint creators_engagement_rate_percent check (engagement_rate between 0 and 100),
  add constraint creators_internal_score_1_to_5 check (internal_score between 1 and 5),
  -- {"reel": paise}: whole paise, never a float or text (G-08).
  add constraint creators_rate_card_paise
    check (rate_card is null or (jsonb_typeof(rate_card) = 'object'
           and not jsonb_path_exists(rate_card, '$.* ? (@.type() != "number" || @ < 0 || @.floor() != @)')));
alter table public.creator_outreach
  add constraint creator_outreach_reply_day check (responded_at is null or responded is true),
  add constraint creator_outreach_follow_up_open check (follow_up_on is null or outcome is null);
alter table public.influencer_campaigns
  add constraint influencer_campaigns_named check (btrim(name) <> ''),
  add constraint influencer_campaigns_status_known check (status in ('planning', 'live', 'done', 'cancelled')),
  add constraint influencer_campaigns_ends_after_start check (end_on >= start_on),
  add constraint influencer_campaigns_budget_not_negative check (budget >= 0);
alter table public.campaign_creators
  add constraint campaign_creators_live_url_https
    check (live_url is null or live_url ~* '^https://[^/?#@[:space:]\\]+([/?#][^[:space:]]*)?$'),
  add constraint campaign_creators_rights_doc_url_https
    check (rights_doc_url is null or rights_doc_url ~* '^https://[^/?#@[:space:]\\]+([/?#][^[:space:]]*)?$'),
  add constraint campaign_creators_fee_not_negative check (fee >= 0),
  add constraint campaign_creators_results_not_negative
    check (reach >= 0 and engagements >= 0 and clicks >= 0 and leads >= 0);

-- =====================================================================================================
-- B. Creators
-- =====================================================================================================
create or replace function private.guard_creators() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' or not public.can_edit_influencer_pool() then
    return new;
  end if;
  -- One spelling, so the same person is not filed twice: @name, lower case. An @ or a / inside means an
  -- email address or a link, which do not belong in the handle that everyone who sees the creator reads.
  if tg_op = 'INSERT' or new.handle is distinct from old.handle then
    new.handle := '@' || lower(regexp_replace(btrim(new.handle), '^@+', ''));
    if new.handle !~ '^@[^@/[:space:]]+$' then
      raise exception using errcode = '22023', message = 'creators.handle: the handle only, not an address or a link';
    end if;
  end if;
  if tg_op = 'INSERT' then
    new.id := gen_random_uuid();
    new.status := coalesce(new.status, 'active');
    if new.last_outreach_at is not null then
      raise exception using errcode = '42501', message = 'creators.last_outreach_at: written from the outreach log (spec @sys)';
    end if;
    if public.my_role() = 'employee' and (new.status <> 'active' or new.internal_score is not null) then
      raise exception using errcode = '42501', message = 'creators: the Team Lead scores a creator and marks one do not use (spec @tl)';
    end if;
    return new;
  end if;
  if new.id is distinct from old.id then
    raise exception using errcode = '42501', message = 'creators.id: it does not change';
  end if;
  if new.last_outreach_at is distinct from old.last_outreach_at then
    raise exception using errcode = '42501', message = 'creators.last_outreach_at: written from the outreach log (spec @sys)';
  end if;
  if public.my_role() = 'employee'
     and (new.status, new.internal_score) is distinct from (old.status, old.internal_score) then
    raise exception using errcode = '42501', message = 'creators: the Team Lead scores a creator and marks one do not use (spec @tl)';
  end if;
  return new;
end $$;
comment on function private.guard_creators() is
  'P3-T07: creators for signed-in writers: one spelling of the handle; id and last_outreach_at are the database''s; the score and "do not use" are not the Employee''s (spec filled-by).';
revoke all on function private.guard_creators() from public, anon, authenticated;
create trigger guard_creators before insert or update on public.creators
  for each row execute function private.guard_creators();

-- =====================================================================================================
-- C. Outreach (KPI INF-02: creators who responded / creators contacted)
-- =====================================================================================================
create or replace function private.guard_creator_outreach() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' or not public.can_edit_influencer_pool() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.id := gen_random_uuid();
    new.at := now();
  elsif (new.id, new.creator_id, new.by_id, new.at) is distinct from (old.id, old.creator_id, old.by_id, old.at) then
    raise exception using errcode = '42501',
      message = 'creator_outreach: who contacted whom and when does not change; log another contact';
  end if;
  new.responded := coalesce(new.responded, false);
  if not new.responded then
    new.responded_at := null;
  else
    new.responded_at := coalesce(new.responded_at, now());
    if (tg_op = 'INSERT' or new.responded_at is distinct from old.responded_at)
       and (new.responded_at > now() or new.responded_at < new.at) then
      raise exception using errcode = '22023',
        message = 'creator_outreach.responded_at: the reply came after the contact and not in the future';
    end if;
  end if;
  new.outcome := nullif(btrim(new.outcome), '');
  if new.outcome is not null then
    new.follow_up_on := null;  -- a result ends it
  elsif new.follow_up_on < work.local_date(now())
        and (tg_op = 'INSERT' or new.follow_up_on is distinct from old.follow_up_on) then
    raise exception using errcode = '22023', message = 'creator_outreach.follow_up_on: a follow-up is today or later';
  end if;
  return new;
end $$;
comment on function private.guard_creator_outreach() is
  'P3-T07: creator_outreach for signed-in writers: id and time are the database''s; creator, person and time never change; a reply is dated; an outcome ends the follow-up.';
revoke all on function private.guard_creator_outreach() from public, anon, authenticated;
create trigger guard_creator_outreach before insert or update on public.creator_outreach
  for each row execute function private.guard_creator_outreach();

-- creators.last_outreach_at (spec @sys "Latest outreach"). Definer: guard_creators lets no person write it.
create or replace function private.stamp_last_outreach() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.creators c set last_outreach_at = new.at
  where c.id = new.creator_id and (c.last_outreach_at is null or c.last_outreach_at < new.at);
  return null;
end $$;
comment on function private.stamp_last_outreach() is 'P3-T07: the latest outreach time on the creator.';
revoke all on function private.stamp_last_outreach() from public, anon, authenticated;
create trigger stamp_last_outreach after insert on public.creator_outreach
  for each row execute function private.stamp_last_outreach();

-- =====================================================================================================
-- D. Campaigns and the creators in them
-- =====================================================================================================
create or replace function private.guard_influencer_campaigns() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' or not public.can_edit_brand_work(new.brand_id, 'influencer') then
    return new;
  end if;
  new.status := coalesce(new.status, 'planning');
  if tg_op = 'INSERT' then
    new.id := gen_random_uuid();
  -- Moving it would show one client's fees, creators and results to another brand's people.
  elsif (new.id, new.brand_id) is distinct from (old.id, old.brand_id) then
    raise exception using errcode = '42501',
      message = 'influencer_campaigns: a campaign stays on its brand; cancel it and file it on the other one';
  end if;
  if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
     and not exists (select 1 from public.people p where p.id = new.owner_id and p.employment_status <> 'exited') then
    raise exception using errcode = '22023', message = 'influencer_campaigns.owner_id: the owner is a person who works here';
  end if;
  return new;
end $$;
comment on function private.guard_influencer_campaigns() is
  'P3-T07: influencer_campaigns for signed-in writers: the id is the database''s, the brand never changes, the owner works here.';
revoke all on function private.guard_influencer_campaigns() from public, anon, authenticated;
create trigger guard_influencer_campaigns before insert or update on public.influencer_campaigns
  for each row execute function private.guard_influencer_campaigns();

-- The pipeline (docs/02 F13): shortlisted, submitted, accepted, contracted, content_due, content_received,
-- approved, live, paid; rejected and cancelled beside it. The steps back are corrections: the client's
-- answer taken back, content sent back for changes, an approval withdrawn, a payment marked by mistake.
-- web/src/app/(app)/agency/influencers/_lib/model.ts holds the same list.
create or replace function private.creator_next_statuses(p_status public.creator_status) returns public.creator_status[]
  language sql immutable set search_path = public, pg_temp as $$
  select case p_status
    when 'shortlisted' then '{submitted,cancelled}'
    when 'submitted' then '{accepted,rejected,shortlisted,cancelled}'
    when 'accepted' then '{contracted,submitted,cancelled}'
    when 'rejected' then '{submitted,shortlisted}'
    when 'contracted' then '{content_due,cancelled}'
    when 'content_due' then '{content_received,cancelled}'
    when 'content_received' then '{approved,content_due,cancelled}'
    when 'approved' then '{live,content_received,cancelled}'
    when 'live' then '{paid}'
    when 'paid' then '{live}'
    when 'cancelled' then '{shortlisted}'
  end::public.creator_status[];
$$;
comment on function private.creator_next_statuses(public.creator_status) is
  'P3-T07: where a creator in a campaign may move from this status (docs/02 F13).';
revoke all on function private.creator_next_statuses(public.creator_status) from public, anon;
grant execute on function private.creator_next_statuses(public.creator_status) to authenticated;

-- May this creator be put forward in this campaign now: the campaign is not over, and the creator is not marked
-- do not use. Asked when they join, and again on every move at the client's end of the pipeline, so nobody comes
-- back from cancelled or rejected around it. A rejection only needs the campaign.
create or replace function private.check_creator_usable(p_campaign_id uuid, p_creator_id uuid) returns void
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.influencer_campaigns c
                 where c.id = p_campaign_id and c.status in ('planning', 'live')) then
    raise exception using errcode = '22023', message = 'campaign_creators: this campaign is over; open it again first';
  end if;
  if exists (select 1 from public.creators c where c.id = p_creator_id and c.status = 'do_not_use') then
    raise exception using errcode = '22023', message = 'campaign_creators: this creator is marked do not use';
  end if;
end $$;
comment on function private.check_creator_usable(uuid, uuid) is
  'P3-T07: refuses a creator marked do not use (p_creator_id null: not asked), and any creator in a campaign that is done or cancelled.';
revoke all on function private.check_creator_usable(uuid, uuid) from public, anon;
grant execute on function private.check_creator_usable(uuid, uuid) to authenticated;

-- What each status rests on, so the campaign KPIs (INF-01, 03, 04, 05) count facts:
--   contracted and later  the agreed fee (0 when nothing is paid)
--   content_due and later the day the content is due
--   content_received      the day it came: today, or an earlier day the lead side gives
--   approved              the Team Lead's approval of this content; it falls when the content goes back, and
--                         when what they post is rewritten (the content is then to be approved again). Once the
--                         post is live, what they post stays as approved
--   live                  the link to the post; the disclosure is checked on that post and falls with the link
-- The brand's Account Manager fills only the status (spec), and only the client's answer: accepted, rejected,
-- or back to submitted. Until now the policy let them change every column but the fee and the checks; the
-- column limit was left to a later task (02b_rls_helpers_more, can_approve_campaign_creator).
-- Named guard_creator_stage so it runs after guard_columns, which must judge what the person sent and not
-- what this one clears.
create or replace function private.guard_creator_stage() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_lead boolean := public.my_role() is distinct from 'employee';
  v_today date := work.local_date(now());
  v_moved boolean;
  v_content boolean := new.status in ('content_received', 'approved', 'live', 'paid');
  v_live boolean := new.status in ('live', 'paid');
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if not public.can_edit_influencer_campaign(new.campaign_id) then
      return new;
    end if;
    if new.status <> 'shortlisted' or new.received_on is not null or new.live_url is not null
       or new.approved is true or new.disclosure_ok is true
       or num_nonnulls(new.reach, new.engagements, new.clicks, new.leads) > 0 then
      raise exception using errcode = '22023', message = 'campaign_creators: a creator joins a campaign on the shortlist';
    end if;
    perform private.check_creator_usable(new.campaign_id, new.creator_id);
    new.id := gen_random_uuid();
    return new;
  end if;

  if (new.id, new.campaign_id, new.creator_id) is distinct from (old.id, old.campaign_id, old.creator_id) then
    raise exception using errcode = '42501',
      message = 'campaign_creators: the campaign and the creator do not change; cancel this one and add the other';
  end if;
  v_moved := new.status is distinct from old.status;
  if v_moved and new.status in ('shortlisted', 'submitted', 'accepted', 'rejected') then
    perform private.check_creator_usable(new.campaign_id, case when new.status <> 'rejected' then new.creator_id end);
  end if;
  if not public.can_edit_influencer_campaign(old.campaign_id) then
    if to_jsonb(new) - '{status,updated_at,updated_by}'::text[] is distinct from to_jsonb(old) - '{status,updated_at,updated_by}'::text[]
       or (v_moved and (old.status, new.status) not in (('submitted', 'accepted'), ('submitted', 'rejected'),
                                                        ('accepted', 'submitted'), ('rejected', 'submitted'))) then
      raise exception using errcode = '42501',
        message = 'campaign_creators: the Account Manager records only the client''s answer, accepted or rejected';
    end if;
    return new;
  end if;
  if v_moved and new.status <> all (private.creator_next_statuses(old.status)) then
    raise exception using errcode = '22023', message = 'campaign_creators.status: this is not the next step (docs/02 F13)';
  end if;

  -- The approval was of these deliverables. The approval falls with them, whoever changes them.
  if new.deliverables is distinct from old.deliverables then
    if v_live then
      raise exception using errcode = '22023',
        message = 'campaign_creators.deliverables: what they post stays as approved from live on; save a change before marking it live';
    end if;
    if new.status = 'approved' and old.status = 'approved' then
      new.status := 'content_received';
      v_moved := true;
    elsif new.approved is not distinct from old.approved then
      new.approved := null;
    end if;
  end if;

  -- The fee.
  if new.status in ('contracted', 'content_due', 'content_received', 'approved', 'live', 'paid') and new.fee is null then
    raise exception using errcode = '22023', message = 'campaign_creators.fee: the agreed fee comes first, 0 when nothing is paid';
  end if;
  if old.status = 'paid' and new.fee is distinct from old.fee then
    raise exception using errcode = '22023', message = 'campaign_creators.fee: it is paid; take the payment back before changing the fee';
  end if;

  -- The content: due, received, approved.
  if (new.status = 'content_due' or v_content) and new.due_on is null then
    raise exception using errcode = '22023', message = 'campaign_creators.due_on: say when the content is due';
  end if;
  if v_content and old.received_on is not null and not v_lead
     and (new.due_on, new.received_on) is distinct from (old.due_on, old.received_on) then
    raise exception using errcode = '42501',
      message = 'campaign_creators: once the content is in, the Team Lead corrects the due and received days';
  end if;
  if v_content then
    if old.status = 'content_due' and (new.received_on is null or not v_lead) then
      new.received_on := v_today;
    end if;
    if new.received_on is null or new.received_on > v_today then
      raise exception using errcode = '22023', message = 'campaign_creators.received_on: the content came today or earlier';
    end if;
  else
    if new.received_on is not null and new.received_on is distinct from old.received_on then
      raise exception using errcode = '22023', message = 'campaign_creators.received_on: recorded when the content arrives';
    end if;
    new.received_on := null;
  end if;
  if new.status in ('approved', 'live', 'paid') then
    if new.approved is not true then
      raise exception using errcode = '22023', message = 'campaign_creators.approved: the Team Lead approves the content first';
    end if;
  elsif v_moved then
    new.approved := null;
  elsif new.approved is true and new.status <> 'content_received' then
    raise exception using errcode = '22023', message = 'campaign_creators.approved: there is no content to approve yet';
  end if;

  -- The live post, its disclosure and its results.
  if v_live then
    if new.live_url is null then
      raise exception using errcode = '22023', message = 'campaign_creators.live_url: add the link to the live post';
    end if;
    if old.live_url is not null and new.live_url is distinct from old.live_url
       and new.disclosure_ok is not distinct from old.disclosure_ok then
      new.disclosure_ok := null;
    end if;
  else
    if new.live_url is not null or new.disclosure_ok is true
       or num_nonnulls(new.reach, new.engagements, new.clicks, new.leads) > 0 then
      raise exception using errcode = '22023',
        message = 'campaign_creators: the link, the disclosure check and the results come once the post is live';
    end if;
    new.disclosure_ok := null;
  end if;
  return new;
end $$;
comment on function private.guard_creator_stage() is
  'P3-T07: campaign_creators for signed-in writers: the pipeline of docs/02 F13 and what each status rests on (fee, due day, received day, approval, live link); the Account Manager records only the client''s answer.';
revoke all on function private.guard_creator_stage() from public, anon, authenticated;
create trigger guard_creator_stage before insert or update on public.campaign_creators
  for each row execute function private.guard_creator_stage();
