-- P4-T05 (1 of 2): columns of performance_reviews (spec): versions, goals, the person's comment, the acknowledgement.
-- Nothing is dropped and no row changes: a review that is there is version 1. The rules are in the second file,
-- because the new enum value cannot be used in the transaction that adds it.
alter type public.perf_review_status add value if not exists 'cancelled' after 'acknowledged';

alter table public.performance_reviews
  add column version int not null default 1,
  add column replaces_id uuid references public.performance_reviews(id),
  add column correction_reason text,
  add column goals jsonb,
  add column person_comment text,
  add column acknowledged_at timestamptz;
create index on public.performance_reviews (replaces_id);
comment on table public.performance_reviews is 'One review of a person for a period, with the KPI numbers as they were when it was shared. A correction is a new row, never an overwrite.';
comment on column public.performance_reviews.cycle is 'The period: a quarter such as 2027-Q1 (a half year, 2027-H1, is read too) [filled by: hr]';
comment on column public.performance_reviews.version is '1, and one more for each correction [filled by: sys]';
comment on column public.performance_reviews.replaces_id is 'The shared version this one corrects [filled by: sys]';
comment on column public.performance_reviews.correction_reason is 'Why a shared review is corrected; the person reads it [filled by: tl]';
comment on column public.performance_reviews.kpi_snapshot is 'Values, targets, weights and completeness, taken when the review is shared and never changed; read through performance_review_kpis() [filled by: sys]';
comment on column public.performance_reviews.score is 'Overall, 1 to 5 in halves [filled by: tl]';
comment on column public.performance_reviews.strengths is 'What went well [filled by: tl]';
comment on column public.performance_reviews.improvements is 'What to improve [filled by: tl]';
comment on column public.performance_reviews.goals is 'Goals for the next period: [{"goal", "due_on"}] [filled by: tl]';
comment on column public.performance_reviews.status is 'draft, submitted (shared with the person), acknowledged, cancelled (a draft that is not needed) [filled by: tl, emp, hr]';
comment on column public.performance_reviews.completed_at is 'When submitted [filled by: sys]';
comment on column public.performance_reviews.person_comment is 'The person''s own words, given when they acknowledge [filled by: emp]';
comment on column public.performance_reviews.acknowledged_at is 'When the person acknowledged it [filled by: sys]';
