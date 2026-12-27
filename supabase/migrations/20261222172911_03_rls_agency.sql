-- P1-T04 (3 of 10): policies for the agency modules (spec modules "Performance ads", "Social media",
-- "SEO" and "Influencers", 19 tables):
--   ad_accounts, ad_campaigns, ad_metrics_daily, ad_spend_intraday, ad_creatives, ad_change_log,
--   tracking_checks, social_accounts, social_metrics_daily, content_items, qc_templates, seo_sites,
--   seo_metrics_daily, seo_keywords, seo_issues, creators, creator_outreach, influencer_campaigns,
--   campaign_creators
--
-- docs/04 §3 "Content, ads, SEO, influencer, studio":
--   * Founder, Business Head and Head of Sales: R.
--   * DMH, OH, AM, Team Lead and Employee: scoped (the brand, or the module's department).
--   * Sales executive, Sales Ops, HR, Talent, Finance and the Portal Admin: none.
--   * Writers: DMH, Team Lead and Employee in scope (can_edit_brand_work).
-- Rows filled only by integrations (metrics, synced campaigns and creatives) are inserted by
-- service_role: WITH CHECK (false) for authenticated. The few person-filled columns of synced rows
-- (planned_launch_on, priority, studio_item_id) are updated in place by the brand's writers.
-- Connecting an account (Portal Admin, spec "by admin") goes through a definer RPC in a later task: the
-- Portal Admin has no brand reach here.

-- =====================================================================================================
-- Hidden columns: creators.contact_email, contact_phone (spec pii; docs/04 §6 "creator contact fields")
-- =====================================================================================================
-- creators_public shows them to the Influencer department, the DMH, the Founder and the Business Head
-- (can_see_creator_contacts). Everyone else who reads a creator row (the Head of Sales, campaign readers)
-- sees the rest.
revoke select on public.creators from authenticated;
grant select (id, name, handle, platform, profile_url, sector_id, categories, city, followers, avg_views,
              engagement_rate, rate_card, manager_name, internal_score, status, last_outreach_at,
              created_at, created_by, updated_at, updated_by)
  on public.creators to authenticated;

-- ---- performance ads ---------------------------------------------------------------------------------
create policy ad_accounts_select on public.ad_accounts for select to authenticated
  using ((select public.can_see_brand_work(brand_id, 'performance_ads')));
create policy ad_accounts_insert on public.ad_accounts for insert to authenticated
  with check ((select public.can_edit_brand_work(brand_id, 'performance_ads')));
create policy ad_accounts_update on public.ad_accounts for update to authenticated
  using ((select public.can_edit_brand_work(brand_id, 'performance_ads')))
  with check ((select public.can_edit_brand_work(brand_id, 'performance_ads')));

-- Synced from the platforms; writers set planned_launch_on and priority (P1-T04b: only those).
create policy ad_campaigns_select on public.ad_campaigns for select to authenticated
  using ((select public.can_see_ad_account(ad_account_id)));
create policy ad_campaigns_insert on public.ad_campaigns for insert to authenticated
  with check (false);
create policy ad_campaigns_update on public.ad_campaigns for update to authenticated
  using ((select public.can_edit_ad_account(ad_account_id)))
  with check ((select public.can_edit_ad_account(ad_account_id)));

create policy ad_metrics_daily_select on public.ad_metrics_daily for select to authenticated
  using ((select public.can_see_ad_account(ad_account_id)));
create policy ad_metrics_daily_insert on public.ad_metrics_daily for insert to authenticated
  with check (false);
create policy ad_metrics_daily_update on public.ad_metrics_daily for update to authenticated
  using (false) with check (false);

create policy ad_spend_intraday_select on public.ad_spend_intraday for select to authenticated
  using ((select public.can_see_ad_account(ad_account_id)));
create policy ad_spend_intraday_insert on public.ad_spend_intraday for insert to authenticated
  with check (false);
create policy ad_spend_intraday_update on public.ad_spend_intraday for update to authenticated
  using (false) with check (false);

-- Synced. "Studio sees creatives of brands it serves" (spec) is drafted as: the readers of the linked
-- studio item (narrower; open question). Writers link a studio item of the same brand.
create policy ad_creatives_select on public.ad_creatives for select to authenticated
  using ((select public.can_see_ad_account(ad_account_id))
         or (studio_item_id is not null and (select public.can_see_studio_item(studio_item_id))));
create policy ad_creatives_insert on public.ad_creatives for insert to authenticated
  with check (false);
create policy ad_creatives_update on public.ad_creatives for update to authenticated
  using ((select public.can_edit_ad_account(ad_account_id)))
  with check ((select public.can_edit_ad_account(ad_account_id))
              and (select public.can_link_ad_creative(ad_account_id, studio_item_id)));

-- Optimisation evidence: written in the writer's own name, and the campaign belongs to the account.
create policy ad_change_log_select on public.ad_change_log for select to authenticated
  using ((select public.can_see_ad_account(ad_account_id)));
create policy ad_change_log_insert on public.ad_change_log for insert to authenticated
  with check (changed_by = (select public.current_person_id())
              and (select public.can_edit_ad_account(ad_account_id))
              and (select public.can_link_ad_campaign(ad_account_id, campaign_id)));
create policy ad_change_log_update on public.ad_change_log for update to authenticated
  using ((select public.can_edit_ad_account(ad_account_id)))
  with check ((select public.can_edit_ad_account(ad_account_id))
              and (select public.can_link_ad_campaign(ad_account_id, campaign_id)));

create policy tracking_checks_select on public.tracking_checks for select to authenticated
  using ((select public.can_see_ad_account(ad_account_id)));
create policy tracking_checks_insert on public.tracking_checks for insert to authenticated
  with check (checked_by = (select public.current_person_id())
              and (select public.can_edit_ad_account(ad_account_id)));
create policy tracking_checks_update on public.tracking_checks for update to authenticated
  using ((select public.can_edit_ad_account(ad_account_id)))
  with check ((select public.can_edit_ad_account(ad_account_id)));

-- ---- social media ------------------------------------------------------------------------------------
create policy social_accounts_select on public.social_accounts for select to authenticated
  using ((select public.can_see_brand_work(brand_id, 'social_media')));
create policy social_accounts_insert on public.social_accounts for insert to authenticated
  with check ((select public.can_edit_brand_work(brand_id, 'social_media')));
create policy social_accounts_update on public.social_accounts for update to authenticated
  using ((select public.can_edit_brand_work(brand_id, 'social_media')))
  with check ((select public.can_edit_brand_work(brand_id, 'social_media')));

create policy social_metrics_daily_select on public.social_metrics_daily for select to authenticated
  using ((select public.can_see_social_account(social_account_id)));
create policy social_metrics_daily_insert on public.social_metrics_daily for insert to authenticated
  with check (false);
create policy social_metrics_daily_update on public.social_metrics_daily for update to authenticated
  using (false) with check (false);

-- Content: brand social readers, readers of the linked studio item, the owner and designer (delivery
-- roles). Writers: the brand's social writers. The brand's AM also updates (status and
-- client_approved_at; P1-T04b limits the columns). The social account and studio item are the brand's.
create policy content_items_select on public.content_items for select to authenticated
  using ((select public.can_see_content_item_row(brand_id, studio_item_id, owner_id, designer_id)));
create policy content_items_insert on public.content_items for insert to authenticated
  with check ((select public.can_edit_brand_work(brand_id, 'social_media'))
              and (select public.can_link_content(brand_id, social_account_id, studio_item_id)));
create policy content_items_update on public.content_items for update to authenticated
  using ((select public.can_edit_brand_work(brand_id, 'social_media')) or (select public.manages_brand(brand_id)))
  with check (((select public.can_edit_brand_work(brand_id, 'social_media')) or (select public.manages_brand(brand_id)))
              and (select public.can_link_content(brand_id, social_account_id, studio_item_id)));

-- The QC checklist: everyone signed in reads it; Team Leads write it (spec).
create policy qc_templates_select on public.qc_templates for select to authenticated
  using ((select public.current_person_id()) is not null);
create policy qc_templates_insert on public.qc_templates for insert to authenticated
  with check ((select public.my_role()) = 'team_lead');
create policy qc_templates_update on public.qc_templates for update to authenticated
  using ((select public.my_role()) = 'team_lead')
  with check ((select public.my_role()) = 'team_lead');

-- ---- SEO ---------------------------------------------------------------------------------------------
create policy seo_sites_select on public.seo_sites for select to authenticated
  using ((select public.can_see_brand_work(brand_id, 'seo')));
create policy seo_sites_insert on public.seo_sites for insert to authenticated
  with check ((select public.can_edit_brand_work(brand_id, 'seo')));
create policy seo_sites_update on public.seo_sites for update to authenticated
  using ((select public.can_edit_brand_work(brand_id, 'seo')))
  with check ((select public.can_edit_brand_work(brand_id, 'seo')));

create policy seo_metrics_daily_select on public.seo_metrics_daily for select to authenticated
  using ((select public.can_see_seo_site(site_id)));
create policy seo_metrics_daily_insert on public.seo_metrics_daily for insert to authenticated
  with check (false);
create policy seo_metrics_daily_update on public.seo_metrics_daily for update to authenticated
  using (false) with check (false);

create policy seo_keywords_select on public.seo_keywords for select to authenticated
  using ((select public.can_see_seo_site(site_id)));
create policy seo_keywords_insert on public.seo_keywords for insert to authenticated
  with check ((select public.can_edit_seo_site(site_id)));
create policy seo_keywords_update on public.seo_keywords for update to authenticated
  using ((select public.can_edit_seo_site(site_id)))
  with check ((select public.can_edit_seo_site(site_id)));

create policy seo_issues_select on public.seo_issues for select to authenticated
  using ((select public.can_see_seo_site(site_id)));
create policy seo_issues_insert on public.seo_issues for insert to authenticated
  with check ((select public.can_edit_seo_site(site_id)));
create policy seo_issues_update on public.seo_issues for update to authenticated
  using ((select public.can_edit_seo_site(site_id)))
  with check ((select public.can_edit_seo_site(site_id)));

-- ---- influencers -------------------------------------------------------------------------------------
-- The creator database: Influencer department, DMH, Founder, Business Head, Head of Sales (§3), plus the
-- readers of a campaign the creator is in. Written by the Influencer department (DMH, TL, Employee).
create policy creators_select on public.creators for select to authenticated
  using ((select public.can_see_creator(id)));
create policy creators_insert on public.creators for insert to authenticated
  with check ((select public.can_edit_influencer_pool()));
create policy creators_update on public.creators for update to authenticated
  using ((select public.can_edit_influencer_pool()))
  with check ((select public.can_edit_influencer_pool()));

-- Outreach log: in the writer's own name; the creator, campaign and brand are readable and agree.
create policy creator_outreach_select on public.creator_outreach for select to authenticated
  using ((select public.can_see_influencer_pool()));
create policy creator_outreach_insert on public.creator_outreach for insert to authenticated
  with check (by_id = (select public.current_person_id())
              and (select public.can_edit_influencer_pool())
              and (select public.can_link_outreach(creator_id, brand_id, campaign_id)));
create policy creator_outreach_update on public.creator_outreach for update to authenticated
  using ((select public.can_edit_influencer_pool()))
  with check ((select public.can_edit_influencer_pool())
              and (select public.can_link_outreach(creator_id, brand_id, campaign_id)));

create policy influencer_campaigns_select on public.influencer_campaigns for select to authenticated
  using ((select public.can_see_brand_work(brand_id, 'influencer')));
create policy influencer_campaigns_insert on public.influencer_campaigns for insert to authenticated
  with check ((select public.can_edit_brand_work(brand_id, 'influencer')));
create policy influencer_campaigns_update on public.influencer_campaigns for update to authenticated
  using ((select public.can_edit_brand_work(brand_id, 'influencer')))
  with check ((select public.can_edit_brand_work(brand_id, 'influencer')));

-- Creators in a campaign: the campaign's writers add readable creators; the brand's AM also updates
-- (status; P1-T04b limits the columns).
create policy campaign_creators_select on public.campaign_creators for select to authenticated
  using ((select public.can_see_influencer_campaign(campaign_id)));
create policy campaign_creators_insert on public.campaign_creators for insert to authenticated
  with check ((select public.can_edit_influencer_campaign(campaign_id))
              and (select public.can_see_creator(creator_id)));
create policy campaign_creators_update on public.campaign_creators for update to authenticated
  using ((select public.can_edit_influencer_campaign(campaign_id))
         or (select public.can_approve_campaign_creator(campaign_id)))
  with check (((select public.can_edit_influencer_campaign(campaign_id))
               or (select public.can_approve_campaign_creator(campaign_id)))
              and (select public.can_see_creator(creator_id)));

-- =====================================================================================================
-- Accessor and view for creators (row AND column, R3)
-- =====================================================================================================
create or replace function private.creators_hidden(p_id uuid)
  returns table (contact_email extensions.citext, contact_phone text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select c.contact_email, c.contact_phone
  from public.creators c
  where c.id = p_id
    and public.can_see_creator(c.id)          -- row: creators_select
    and public.can_see_creator_contacts();    -- columns
$$;
revoke all on function private.creators_hidden(uuid) from public, anon;
grant execute on function private.creators_hidden(uuid) to authenticated, service_role;

create view public.creators_public with (security_invoker = true) as
select c.id, c.name, c.handle, c.platform, c.profile_url, c.sector_id, c.categories, c.city, c.followers,
       c.avg_views, c.engagement_rate, c.rate_card, h.contact_email, h.contact_phone, c.manager_name,
       c.internal_score, c.status, c.last_outreach_at, c.created_at, c.created_by, c.updated_at, c.updated_by
from public.creators c
left join lateral private.creators_hidden(c.id) h on true;
comment on view public.creators_public is
  'creators with contact fields for the Influencer department, DMH, Founder, Business Head (docs/04 §6).';

revoke all on public.creators_public from public, anon, authenticated;
grant select on public.creators_public to authenticated;
