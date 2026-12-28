# Lists to start from

## task_templates.csv: the regular work of every role

Everybody gets their regular work as tasks (Q-48, docs/02 F8). This list has it for every role but the Founder, the Business Head and the Portal Admin. It is generic: no names of people or clients. Nothing loads it by itself.

**Loading it:** the Business Head or the Founder downloads it under **Tasks**, **Recurring work** (the same file, `web/public/starter/task_templates.csv`), takes out or changes what does not fit, and loads it under **Imports** as `task_templates.csv`. The columns are explained in `templates/import/README.md`. A row that was loaded can be changed, or switched off, on the page.

**Tasks a month for one person:** 6 to 7; the Operations Head and Performance ads 9; an Account Manager 2, and 5 to 6 for each client. Each is checked, so there is a score after the first month (5 due and 3 checked in 30 days, docs/02 F19). A task counts as closed in time when it is **approved** by its due time, so hand it in the day before.

Whoever changes this file changes the copy too; `scripts/starter-list.test.mjs` compares them and counts the tasks.

| Role | Task | How often | Who checks | Source |
|---|---|---|---|---|
| Finance | Send the monthly invoices | Day 3 of the month | Business Head | docs/02 F20 "Monthly"; AM-09 |
| Finance | Follow up unpaid invoices | Every Tuesday | Business Head | docs/02 F20 "Overdue" |
| Finance | Check the payments of the month | Day 27 of the month | Business Head | docs/02 F20 "Source of truth"; docs/06 sheet payments |
| HR | Check the papers and checklists of new joiners | Every Monday | Business Head | docs/02 F21 "Joiner"; HR-02 |
| HR | Check the staff records | Day 10 of the month | Business Head | HR-01 (monthly) |
| HR | Remind people of policies not yet acknowledged | Day 20 of the month | Business Head | docs/02 F21 "Policies"; HR-06 (monthly) |
| Talent | Bring the open positions up to date | Every Wednesday | Business Head | docs/02 F21 "Hiring"; TAL-01, TAL-04 (weekly) |
| Talent | Go through offers and joinings | Day 12 of the month | Business Head | docs/02 F21 "Hiring" 4; TAL-05, TAL-06 (monthly) |
| Talent | Go through the shortlists with the hiring managers | Day 26 of the month | Business Head | TAL-03 (monthly) |
| Sales executive | Bring your deals up to date | Every Friday | Business Head | SAL-07, SAL-08 (weekly) |
| Sales executive | Complete the notes of your calls | Day 8 of the month | Business Head | docs/02 F3 "c1", "c2"; SAL-03 (monthly) |
| Sales executive | Follow up proposals without an answer | Day 22 of the month | Business Head | docs/02 F3 (proposal_followup_due, "Lost"); SAL-05 (monthly) |
| Sales Operations | Clean up the open leads and follow-ups | Every Monday | Business Head | docs/02 F2; SOP-02, SOP-04 (weekly) |
| Sales Operations | Mark duplicate leads | Day 6 of the month | Business Head | docs/02 F2 step 1; SOP-03 (monthly) |
| Sales Operations | Check how leads were given out | Day 21 of the month | Business Head | docs/02 F2 step 2; SOP-01 |
| Account Manager, for each client | Weekly client check-in | Every Tuesday | Business Head | docs/02 F7 "Health" (weekly), F14; docs/06 sheet brands |
| Account Manager, for each client | Write and send the monthly report | Day 2 of the month | Business Head | docs/02 F15 "Monthly report"; DMH-04 |
| Account Manager | Mark the invoices of your clients as sent | Day 4 of the month | Business Head | docs/04 note 6; AM-09 (monthly) |
| Account Manager | Plan the account reviews that are due | Day 18 of the month | Business Head | docs/02 F7 "Account reviews"; AM-08 (monthly) |
| Head of Sales | Go through the pipeline | Every Monday | Business Head | docs/02 F2, F3; SAL-01, SAL-02, SAL-07 (weekly) |
| Head of Sales | Look at how deals moved on last month | Day 7 of the month | Business Head | docs/02 F3 "How far the deals came"; SAL-03 to SAL-05 (monthly) |
| Head of Sales | Go through contracts that renew or end | Day 24 of the month | Business Head | docs/02 F20 "Renewal", "Ending" |
| Digital Marketing Head | Go through the health of the Agency's clients | Every Monday | Business Head | DMH-01, DMH-02, DMH-03, DMH-06 (weekly) |
| Digital Marketing Head | Check that the client reports went out | Day 6 of the month | Business Head | docs/02 F15; DMH-04, DMH-07 (monthly) |
| Digital Marketing Head | Go through the budget plans for next month | Day 23 of the month | Business Head | docs/02 F23 "Budget plans"; docs/06 sheet budget_plans (monthly) |
| Operations Head | Go through projects and late work | Every Monday | Business Head | OPS-01, OPS-04 (weekly) |
| Operations Head | Go through handoffs and blockers | Every Thursday | Business Head | OPS-02 (weekly), OPS-03 |
| Team Lead | Write the weekly summary | Every Monday, by 11:00 | Digital Marketing Head or Operations Head | docs/02 F10 "Weekly summary"; docs/06 sheet department_summaries |
| Team Lead | Check the deliverables of the month | Day 17 of the month | Digital Marketing Head or Operations Head | docs/02 F6 (deliverables_behind from the 16th; correction by the Team Lead) |
| Team Lead | Go through client feedback and issues | Day 26 of the month | Digital Marketing Head or Operations Head | docs/02 F14; TL-07 (monthly) |
| Employee, Social media | Plan next week's posts | Every Thursday | Their Team Lead | docs/06 sheet content_items (planning weekly); SOC-01, SOC-02 (weekly) |
| Employee, Social media | Check last month's posts | Day 5 of the month | Their Team Lead | docs/02 F11 "After publishing"; SOC-06 (monthly) |
| Employee, Social media | Compare planned with published posts | Day 19 of the month | Their Team Lead | docs/02 F11 "This month, planned against published" |
| Employee, Performance ads | Weekly tracking check | Every Monday | Their Team Lead | docs/02 F12 "Tracking QA", F8; ADS-06 (weekly) |
| Employee, Performance ads | Complete the change log of your ad accounts | Every Thursday | Their Team Lead | docs/02 F12 "Change log"; ADS-07 (weekly) |
| Employee, SEO | Go through the SEO content that is due | Every Wednesday | Their Team Lead | SEO-05 (weekly) |
| Employee, SEO | Technical audit of your websites | Day 5 of the month | Their Team Lead | docs/02 F13 "SEO"; docs/06 sheet seo_issues (audit monthly); SEO-01 |
| Employee, SEO | Prepare the monthly SEO report | Day 25 of the month | Their Team Lead | docs/02 F8 "Recurring work" (the monthly SEO report on the 25th); SEO-06 (monthly) |
| Employee, Influencers | Follow up creators who have not answered | Every Tuesday | Their Team Lead | docs/02 F13 "Influencer" (outreach log); INF-02 (weekly) |
| Employee, Influencers | Check usage rights and disclosure | Day 9 of the month | Their Team Lead | docs/02 F13 "Influencer"; INF-04, INF-06 |
| Employee, Influencers | Bring the creator database up to date | Day 23 of the month | Their Team Lead | docs/02 F13 "Influencer"; docs/06 sheet creators |
| Employee, Studio | Get this week's shoots ready | Every Monday | Their Team Lead | docs/02 F13 "Studio" (brief before the shoot); STU-01 (weekly), STU-02 |
| Employee, Studio | Compare the packages with what is delivered | Day 14 of the month | Their Team Lead | docs/02 F13 "Studio" (packages by brand); STU-07 |
| Employee, Studio | Check the files of delivered items | Day 28 of the month | Their Team Lead | docs/02 F13 "Studio" (handover); STU-06 |
| Employee, Kiganto AI | Bring the open defects up to date | Every Friday | Their Team Lead | docs/02 F26 "Tracking"; AI-04 (weekly) |
| Employee, Kiganto AI | Record the evaluation results | Day 11 of the month | Their Team Lead | docs/02 F26 "Tracking"; AI-03 (monthly) |
| Employee, Kiganto AI | Bring the project documentation up to date | Day 24 of the month | Their Team Lead | docs/02 F26 (docs_complete); AI-06 |
| Employee, Kiganto Tech | Bring the open defects up to date | Every Friday | Their Team Lead | docs/02 F26 "Tracking"; TEC-02 (weekly) |
| Employee, Kiganto Tech | Complete the releases and incidents | Day 11 of the month | Their Team Lead | docs/02 F26 "Tracking"; TEC-03, TEC-04 (monthly) |
| Employee, Kiganto Tech | Bring the project documentation up to date | Day 24 of the month | Their Team Lead | docs/02 F26 (docs_complete); TEC-06 |
