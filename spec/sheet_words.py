# What to write in every column of every sheet, in plain words (Q-49). Part of the spec: spec.py makes from it the notes that
# the panel writes on the headings (supabase/functions/sync-sheets/help.gen.ts), the workbooks (templates/sheets/*.xlsx), the
# table in templates/sheets/README.md, and a database test that saves every example (supabase/tests/schema).
#
# One block for each kind: when it is filled (once, monthly, daily), how often, what it is for; then one line for each column:
#   heading | what to write | example
# "!" before a heading: needed, although the database could do without. What a value may be, its format and what an empty cell
# means are not written here: spec.py takes them from the column. "=" as the text takes the words of COMMON.
# An example that begins with @ is a day counted from today: @-5, @3 17:00, @month (its first day), @week (its Monday).
# Everybody and everything in the examples is made up.

COMMON = {
    "brand_slug": ("The client or brand, by its short name in the panel. It stands in the sheet brands, column slug", "urban-threads"),
    "unit_code": ("The branch, by its code from the sheet business_units", "agency"),
    "department_code": ("The team, by its code from the sheet departments", "social_media"),
    "sector_code": ("The kind of business, by its code from the sheet sectors", "fashion"),
    "service_code": ("The service, by its code from the sheet services", "social_media"),
    "project_code": ("The project, by the code the panel gave it", "PRJ-0001"),
    "opportunity_code": ("The deal, by the code the panel gave it", "OPP-0001"),
    "contract_number": ("The number of the contract, as in the sheet contracts", "KG/2026/001"),
    "start_on": ("The first day", "@-60"), "end_on": ("The last day. Leave it empty when there is none", ""),
    "city": ("The city", "Pune"), "notes": ("Anything a new colleague should know", "Prefers calls before noon"),
}

BLOCKS = '''
## business_units | once | when a branch is added | The branches of the company: Agency, Studio, AI, Tech, and the shared teams
code | A short name in small letters, without spaces. Other sheets use it, so do not change it later | events
name | The name as everybody says it | Kiganto Events
tagline | One line about the branch | Made to be remembered
head_person_work_email | Who leads the branch, by work email. Leave it empty when nobody does. After the take-over this is changed in the panel only |

## departments | once | when a team is added | The teams inside each branch
unit_code | The branch the team belongs to, by its code from the sheet business_units | agency
code | A short name in small letters, without spaces. Other sheets use it, so do not change it later | podcasts
name | The name as everybody says it | Podcasts
lead_person_work_email | The Team Lead, by work email. After the take-over this is changed in the panel only |

## holidays | once | once a year | The days the company is closed. Due dates skip them
day | The day the company is closed | 2027-11-08
name | The name of the holiday | Diwali

## sectors | once | almost never | The kinds of business your clients are in
code | A short name in small letters, without spaces | pet_care
name | The name as everybody says it | Pet care

## studio_categories | once | almost never | The kinds of work the Studio does
code | A short name in small letters, without spaces | podcast_shoot
name | The name as everybody says it | Podcast shoot

## people | once | when somebody joins, moves or leaves | Everybody who works here. Managers stand above the people who report to them
work_email | The company email address. The person signs in with it | first.person@kigantoglobal.com
full_name | First and last name | First Person
display_name | The short name shown in the panel | First P.
role | What the person may see and do in the panel | employee
unit_code | = |
department_code | = |
!manager_work_email | Who the person reports to, by work email. That person has to be in the panel already. Later it is changed in the panel only | second.person@kigantoglobal.com
designation | The job title | Social media executive
employee_code | The employee number, KG- and four digits | KG-0950
probation_ends_on | The last day of probation | @90
employment_status | Whether the person works here. Exited takes their access away the same day | active
employment_type | The kind of employment | full_time
joined_on | The first working day | @-30
exit_on | The last working day. Only when somebody leaves |
work_phone | The office phone number. Set the cell to plain text first | +91 90000 00001
location | The office or city | Pune
daily_update_required | Whether the person writes a daily update | true
capacity_points_per_week | How much work the person can take in a week. 20 is a normal week | 20
working_days | The days the person works, as numbers: Monday is 1, Sunday is 7 | 1;2;3;4;5;6

## people_private | once | when somebody joins or something changes | Private details for HR. Never salary, bank, PAN or Aadhaar numbers
!person_work_email | The person, by work email from the sheet people | first.person@kigantoglobal.com
personal_email | The private email address | first.person@home.example
personal_phone | The private phone number. Set the cell to plain text first | +91 90000 00002
date_of_birth | The birthday | 1999-04-12
emergency_contact | Name and number of somebody to call in an emergency | Emergency Contact, +91 90000 00003
documents_complete | Whether the joining documents were checked. Do not store the documents here | true

## people_costs | monthly | when a cost changes | What a person costs the company in a month. Never bank, PAN or Aadhaar numbers
person_work_email | The person, by work email from the sheet people | first.person@kigantoglobal.com
monthly_cost_inr | The whole cost of the person in a month | 45000
effective_from | The day from which this cost counts | @month

## services | once | when you sell something new | What the company sells
unit_code | The branch that sells it, by its code from the sheet business_units | agency
department_code | The team that does the work, by its code from the sheet departments | social_media
code | A short name in small letters, without spaces. Other sheets use it, so do not change it later | reel_package
name | The name as clients read it | Reel package
description | One line about it | Eight reels a month with captions
deliverable_unit | What is counted | reels
min_monthly_fee_inr | The smallest fee for a month | 35000

## brands | once | when a client is won; the health every week | Every client, and the company's own brands
slug | A short name in small letters with hyphens. Other sheets use it to say which client a row is about, so do not change it later | urban-threads
name | The name of the brand | Urban Threads
legal_name | The company name for invoices | Urban Threads Private Limited
kind | Whether it is a client or one of our own brands | client
status | Where the client stands | active
health | How the relationship is going | green
health_reason | Why it is amber or red. Needed for those two | Happy with the last campaign
sector_code | = |
industry | The business in your own words | Streetwear
city | The main city of the client | Pune
website | The website | https://urbanthreads.example
gstin | The GST number of the client |
account_manager_work_email | The Account Manager who looks after the client, by work email | third.person@kigantoglobal.com
client_since | The first day as a client | @-60
drive_folder_url | The link of the client's folder in Google Drive | https://drive.google.com/drive/folders/example
review_cadence_months | Every how many months you review the account with the client | 3
notes | = |

## brand_contacts | once | when people at the client change | The people you talk to at the client
brand_slug | = |
name | The name of the person | Client Contact
designation | What the person does at the client | Marketing manager
email | The email address of the person | client.contact@urbanthreads.example
phone | The phone number. Set the cell to plain text first | +91 90000 00004
is_primary | Whether this is the person you talk to from day to day | true
is_decision_maker | Whether the person decides about work and money | true
is_billing | Whether the person gets the invoices | false
is_approver | Whether the person approves posts and creatives | true
receives_daily_report | Whether the person gets the daily report by email. It starts at once | false
whatsapp_opt_in | Whether the person agreed to messages on WhatsApp | false

## brand_members | once | when somebody starts or stops working for a client | Who works for which client
brand_slug | = |
person_work_email | Who works for the client, by work email | first.person@kigantoglobal.com
role_on_brand | What the person does for this client | executor
department_code | The team the person does it for, by its code from the sheet departments | social_media
from_date | The first day on this client | @-20
to_date | The last day on this client. Empty while the person still works on it |

## brand_links | once | when a link changes | Links you need for a client. Never a password
brand_slug | = |
kind | What the link opens | website
label | The word on the button | Shop
url | The link. It starts with https:// | https://urbanthreads.example/shop

## contracts | once | when a contract is signed or renewed | The agreements with clients from before the panel. New ones are made from the deal in the panel
brand_slug | = |
!number | The number that stands on the contract | KG/2026/001
pricing_model | How the client pays | retainer
status | Where the contract stands today | active
start_on | The first day of the contract | @-60
end_on | The last day. Leave it empty when it goes on until somebody ends it |
term_months | For how many months it was agreed |
monthly_fee_inr | The fee for a month, without GST | 50000
one_time_fee_inr | A fee that is paid once, without GST |
performance_terms | Only when the fee depends on results. Copy the example and change the numbers |
gst_rate | GST in percent | 18
payment_terms_days | How many days the client has to pay an invoice | 7
signed_on | The day it was signed | @-65
signed_deed_url | The link to the signed contract in Google Drive | https://drive.google.com/file/d/example

## contract_services | once | together with the contract | Which services a contract contains, and the fee of each
contract_number | = |
service_code | = |
monthly_fee_inr | The part of the monthly fee for this service. All services together make the fee of the contract | 50000
one_time_fee_inr | The part of the fee that is paid once |
start_on | The first day of this service, when it is not that of the contract |
end_on | The last day of this service, when it is not that of the contract |

## sows | once | together with the contract | What clients from before the panel have signed as the scope of work
!contract_number | = |
!start_on | The first day of the work | @-60
end_on | The last day of the work. Empty when it goes on |
!signed_on | The day the client signed. Not after the contract came into the panel | @-62
signed_file_url | The link to the signed scope in Google Drive | https://drive.google.com/file/d/example-scope
client_signatory | Who signed at the client | Client Contact
reporting_cadence | Which reports the client gets, and when | Monthly review

## sow_items | once | together with the scope of work | What you deliver to a client every month, one row for each thing
sow_contract_number | The number of the contract whose scope this belongs to | KG/2026/001
service_code | The service it belongs to, by its code from the sheet services | social_media
deliverable | What you deliver | Posts
!quantity_per_month | How many in a month | 12
unit | What is counted | posts
owner_department_code | The team that delivers it, by its code | social_media
owner_person_work_email | Who is responsible for it, by work email |
timeline | By when in the month | By the 25th
exclusions | What is not included | Paid promotion
acceptance_criteria | When the client counts it as done | Approved on the content calendar
goal_metric | What it should achieve | 10 percent more followers in a quarter

## opportunities | daily | whenever a new lead comes or a deal moves | Every lead, from the first contact on
company_name | The company that might become a client | Nova Skincare
contact_name | The person you talk to there | Lead Contact
contact_email | The email address of that person | lead.contact@novaskincare.example
contact_phone | The phone number. Set the cell to plain text first | +91 90000 00005
source | Where the lead came from | referral
source_detail | Which campaign, event or person | Recommended by Urban Threads
sector_code | = |
city | = |
services_interested | What they are interested in, by the codes from the sheet services | social_media;performance_marketing
owner_work_email | Who in sales looks after the lead, by work email | fourth.person@kigantoglobal.com
account_manager_work_email | The Account Manager, from the first client call on |
qualification | Whether the lead fits you | qualified
expected_monthly_value_inr | The fee you expect for a month | 80000
expected_term_months | For how many months | 12
stage | How far the deal is. A new lead starts as lead |
next_action | What happens next | Send three examples
next_action_due_on | By when | @3
follow_up_on | When to ask again | @7
lost_reason | Why it was lost. Needed when the stage is lost |

## calls | daily | before and after every call | Calls with leads and clients
opportunity_code | The deal the call is about, by the code the panel gave it. Either this or brand_slug | 
brand_slug | The client, for a review of the account. Either this or opportunity_code | urban-threads
kind | What the call is for | account_review
scheduled_at | When the call is planned | @2 11:00
status | Whether the call was held. A new one starts as scheduled |
held_at | When it was really held |
decisions | What was agreed |
next_action | What happens next |
next_follow_up_at | When you talk again |

## growth_plans | monthly | after the second client call | The plans you present to a lead
opportunity_code | = |
prepared_by | Who wrote the plan, by work email | fourth.person@kigantoglobal.com
presented_by | Who presented it, by work email | fourth.person@kigantoglobal.com
presented_on | The day it was presented | @-2
summary | What you talked about | Where the brand stands today
proposed_actions | What you propose to do | Two campaigns and a new content calendar
file_url | The link to the plan in Google Drive | https://drive.google.com/file/d/example-plan

## proposals | monthly | when you send an offer | The offers you send to leads
opportunity_code | = |
prepared_by | Who is responsible for the offer, by work email. A Team Lead | second.person@kigantoglobal.com
value_inr | The whole value of the offer | 960000
monthly_value_inr | The part for each month | 80000
term_months | For how many months | 12
file_url | The link to the offer in Google Drive | https://drive.google.com/file/d/example-offer
valid_until | Until when the offer holds | @30
decision_due_on | When you expect an answer | @14
status | How far the offer is. A new one starts as drafting |
sent_at | When it was sent to the client |

## invoices | monthly | at the start of each month | The invoices to clients
brand_slug | = |
contract_number | The number of the contract it belongs to, as in the sheet contracts | KG/2026/001
kind | The kind of invoice | tax_invoice
!number | The number that stands on the invoice | INV/26-27/001
period_month | The month it is for, as the first day of that month | @month
issued_on | The day it was sent to the client. Empty when the client does not have it yet | @-1
due_on | The day by which it has to be paid | @14
amount_inr | The amount without GST | 50000
!gst_inr | The GST on it | 9000
!total_inr | Amount and GST together | 59000

## payments | monthly | whenever money arrives | Money that clients paid
!brand_slug | = |
invoice_number | The number of the invoice that was paid, as in the sheet invoices | INV/26-27/001
amount_inr | How much arrived, without the tax the client kept back | 54000
received_on | The day the money arrived | @0
method | How it was paid | bank_transfer
reference | The UTR or receipt number. Never a card or account number | UTR0000000001
tds_inr | The tax (TDS) the client kept back | 5000

## projects | monthly | when work is planned | Work that is larger than a task, for example a campaign or a website
brand_slug | The client, by its short name from the sheet brands. Empty for work of our own | urban-threads
unit_code | The branch that does it, by its code from the sheet business_units | agency
department_code | The team that does it, by its code from the sheet departments | social_media
name | The name of the project | Winter launch
kind | What kind of project it is | campaign
owner_work_email | Who is responsible, by work email | second.person@kigantoglobal.com
start_on | The first day | @1
target_end_on | The day it should be finished | @45
value_inr | What the project is worth |
description | What belongs to it, in a few words | Launch of the winter collection
status | How far it is. A new one starts as planning |
health | How it is going | green
health_reason | Why it is amber or red. Needed for those two |

## milestones | monthly | when work is planned | The important dates of a project
project_code | = |
name | What is finished by then | Content calendar approved
due_on | By when | @15
acceptance_criteria | When it counts as done | The client approved every post
status | How far it is. A new one starts as planned |

## tasks | daily | whenever there is something to do | What somebody has to do, by when
title | What to do, in a few words | Edit the launch reel
description | What should come out of it | One reel of 30 seconds with captions
acceptance_criteria | When it counts as done | Logo at the end, sound clear
brand_slug | The client it is for. Empty for work of our own | urban-threads
project_code | The project it belongs to, by the code the panel gave it |
department_code | The team the work belongs to, by its code from the sheet departments | social_media
assignee_work_email | Who does it, by work email | first.person@kigantoglobal.com
reviewer_work_email | Who checks it, by work email | second.person@kigantoglobal.com
priority | How urgent it is | normal
effort | How much work it is | s
due_at | By when. A day without a time means the end of that day | @4 17:00
meet_url | The link of a Google Meet call, when there is one |
status | How far it is. A new task starts as assigned |
deliverable_url | The link to the finished work |
blocked_reason | What stands in the way. Needed when the status is blocked |
blocked_needed_from | Who can help, by work email. Needed when the status is blocked |
cancelled_reason | Why it is not done any more. Needed when the status is cancelled |

## task_templates | once | when a routine changes | Tasks that come again and again
name | The name of the routine | Monthly report
department_code | The team that does it, by its code from the sheet departments | social_media
service_code | The service it belongs to, when there is one |
items | The tasks of the routine. Copy the example and change the words; offset_days is how many working days after the start each is due | [{"title": "Collect the numbers", "effort": "s", "offset_days": 2}]
recurrence | How often it comes. The example means: every month on the 25th | FREQ=MONTHLY;BYMONTHDAY=25
gives_to | Who gets the tasks | lead
person_work_email | With person in gives_to: who, by work email |
for_role | With role in gives_to: everybody who has this role |
brand_slug | The client the tasks are for, when it is one. Its short name from the sheet brands |
instructions | What to do, in a few words; every task gets a copy | Take the numbers from the ad accounts and the website
due_time | The time of day in India the tasks are due, like 15:00 or 3:00 pm. Empty means the end of the working day | 15:00
starts_on | The first day; no task is made before it |

## ad_accounts | once | when a client is won; the limits when the budget changes | The ad accounts of clients on Meta and Google
brand_slug | = |
platform | Where the account is | meta
external_id | The number of the ad account, digits only, without act_ and dashes | 900000000000001
objective | What the ads should bring | sales
daily_cap_inr | The most that may be spent in a day. The panel warns, it never stops ads | 5000
monthly_budget_inr | What the client approved for a month | 100000
roas_floor | The panel warns when each rupee of ads brings less than this many rupees of sales | 2
cpl_target_inr | What one lead should cost | 250
cpa_target_inr | What one sale should cost | 600
owner_work_email | Who runs the ads, by work email |

## social_accounts | once | when a client is won | The social media pages of clients
brand_slug | = |
platform | Which network | instagram
handle | The name of the page, with or without @ | urbanthreads
posts_per_month_target | How many posts you planned for a month | 12
owner_work_email | Who looks after the page, by work email | first.person@kigantoglobal.com

## seo_sites | once | when a client is won | The websites you do SEO for
brand_slug | = |
domain | The website without https:// and www. | urbanthreads.example
gsc_property | The property in Google Search Console, as it is written there | sc-domain:urbanthreads.example
ga4_property_id | The number of the property in Google Analytics | 300000001
owner_work_email | Who looks after the website, by work email |

## seo_keywords | monthly | when the plan changes | The words for which a website should be found
site_id | The website, as in the sheet seo_sites, column domain. When two clients have the same one: client / website, like urban-threads / urbanthreads.example | urbanthreads.example
keyword | What people type into Google, in small letters | oversized hoodies
target_position | The place you want to reach. 1 is the top | 5
url | The page that should be found | https://urbanthreads.example/hoodies
priority | Whether it is one of the most important words | true
current_position | The place today. Only for a website without Search Console: the panel reads it there |

## creators | monthly | whenever you find somebody new | Creators and influencers you can work with
name | The name of the creator | Example Creator
handle | The name of the page, with or without @ | examplecreator
platform | The main network | instagram
profile_url | The link to the page | https://instagram.com/examplecreator
sector_code | What the creator is about, by its code from the sheet sectors | fashion
categories | Words you would search for | streetwear;styling
city | = |
followers | How many followers | 48000
avg_views | How many views a post usually gets | 12000
engagement_rate | How many percent of the followers react | 4.5
rate_card | The prices, in paise: 1500000 is 15,000 rupees. Copy the example and change the numbers | {"reel": 1500000, "story": 400000}
contact_email | The email address for enquiries | hello@examplecreator.example
contact_phone | The phone number. Set the cell to plain text first |
manager_name | The agent or manager, when there is one |

## studio_items | daily | whenever something is produced | Everything the Studio makes: shoots, photos, videos, edits
brand_slug | = |
category_code | The kind of work, by its code from the sheet studio_categories |
type | What is made | video
title | What it is, in a few words | Launch film
owner_work_email | Who is responsible, by work email | first.person@kigantoglobal.com
shoot_date | The day of the shoot | @5
due_on | By when it is delivered | @12
stage | How far it is. A new one starts as brief |
delivered_on | The day it was delivered |
asset_url | The link to the finished files |

## competitors | monthly | every few months | The competitors of a client
brand_slug | = |
name | The name of the competitor | Street Loom
website | The website of the competitor | https://streetloom.example
meta_page_id | The number of the page in the Meta Ad Library, when you know it |
google_advertiser_id | The number in Google's Ads Transparency Center, when you know it. It starts with AR |
notes | What is worth watching | Many discounts in December

## kpi_targets | monthly | every quarter | What a number on the Performance page should reach
kpi_code | The code of the number, as on the page Performance | TL-02
scope_type | Whom the target is for: person, department, unit, role or company | department
scope_id | Which one: the work email of the person, or the code of the department or the unit. Empty for role and company | social_media
period_type | How often the number is measured. The page Performance says it | week
target_value | What it should reach. An amount of money is written in paise | 90
baseline_value | What it is today | 75
effective_from | From when the target counts | @week

## requisitions | monthly | when a team needs somebody | Requests to hire somebody
department_code | The team that needs somebody, by its code from the sheet departments | social_media
role_title | The job | Video editor
skills | What the person should be able to do | Premiere, captions, short formats
urgency | How urgent it is | normal
reason | Why you need somebody | Four new clients since October
status | How far it is. A new one waits for approval as draft |

## qc_templates | once | when the rules change | The checklists for checking work before it goes out
name | The name of the checklist | Ad check
applies_to | What it is for: content_item for posts, ad_creative for ads, studio_item for the Studio | ad_creative
items | The questions. Copy the example and change the words; every code only once | [{"code": "logo", "question": "Is the logo right?", "required": true}]

## client_issues | daily | the moment a client raises it: the alert goes out at once | Questions and complaints of clients
brand_slug | = |
raised_on | When the client told you | @-1 10:30
channel | How it came | email
summary | What the client asked or complained about | The price in the reel is wrong
severity | How serious it is | high
owner_work_email | Who answers the client, by work email | third.person@kigantoglobal.com
department_code | The team that has to solve it, by its code from the sheet departments | social_media
status | Whether the client was answered. A new one starts as open |
responded_at | When the client got the first answer. Empty means now, when you set the status |
resolved_at | When it was solved. Empty means now, when you set the status |

## content_items | daily | planned every week, updated every day | Posts, reels, stories and pages for clients
brand_slug | = |
social_account_id | The page it goes to: network and name of the page, or client and network | instagram:urbanthreads
format | What it is | reel
title | What it is about, in a few words | Three ways to wear a hoodie
caption | The text of the post | One hoodie, three looks.
planned_publish_at | When it should go out | @6 18:00
owner_work_email | Who is responsible, by work email | first.person@kigantoglobal.com
designer_work_email | Who designs or edits it, by work email | first.person@kigantoglobal.com
status | How far it is. A new one starts as idea |
asset_url | The link to the finished file |
published_at | When it really went out |
published_url | The link to the live post |

## blockers | daily | the moment work stops | What stops the work, and who can help
task_key | The task that stands still, by the key the panel gave it |
project_code | The project that stands still, by the code the panel gave it |
!brand_slug | The client it is about | urban-threads
!impact | What cannot go on | The reel waits for the footage
needed_from_work_email | Who can help, by work email | third.person@kigantoglobal.com
required_by | By when you need it | @2
severity | How serious it is | high
owner_work_email | Who takes care of it, by work email | third.person@kigantoglobal.com
next_action | What happens next | Ask the client again
review_on | When to look at it again | @1
status | Whether it is solved. A new one starts as open |
'''

# Values whose name does not say what they mean. Every other choice is shown as it is.
VALUES = {
    "app_role": {"sales_exec": "sales", "sales_ops": "sales operations", "talent": "hiring", "portal_admin": "IT"},
    "brand_kind": {"internal": "our own"}, "brand_status": {"onboarding": "just starting", "notice": "is leaving", "churned": "has left"},
    "health": {"green": "fine", "amber": "needs care", "red": "in danger"},
    "member_role": {"executor": "does the work", "reviewer": "checks it", "observer": "only looks on"},
    "pricing_model": {"retainer": "every month", "project": "once", "performance": "by results", "hybrid": "a mix"},
    "opp_stage": {"c1": "first client call", "c2": "second client call", "pro_forma": "first invoice sent", "sow": "scope of work", "nurture": "maybe later"},
    "call_kind": {"c1": "first client call", "c2": "second client call"},
    "effort": {"xs": "very small", "s": "small", "m": "medium", "l": "large", "xl": "very large"},
    "severity": {"critical": "the client's business stands still", "high": "it costs the client money or trust", "medium": "it bothers the client", "low": "a small thing"},
    "invoice_kind": {"pro_forma": "before the work starts", "tax_invoice": "a normal invoice", "credit_note": "money back"},
    "project_status": {"uat": "the client is testing"},
    "studio_type": {"ugc": "made like a customer would"},
    "requisition_status": {"draft": "waits for approval"},
    "recurring_receiver": {"lead": "the lead of the team", "person": "one person", "role": "everybody with a role", "brand_managers": "the Account Manager of each client"},
    "priority": {}, "issue_status": {"open": "not answered yet", "responded": "answered", "resolved": "solved"},
}

GROUPS = {"once": "Set up once", "monthly": "Monthly", "daily": "Daily"}


def kinds():
    """{kind: {group, often, purpose, columns: {heading: (needed, sentence, example)}}}"""
    out = {}
    for block in BLOCKS.strip().split("\n## "):
        first, *lines = [l for l in block.removeprefix("## ").split("\n") if l.strip()]
        kind, group, often, purpose = [x.strip() for x in first.split(" | ")]
        columns = {}
        for line in lines:
            heading, sentence, example = [x.strip() for x in (line + " ").split(" | ", 2)] if line.count(" | ") >= 2 else [*(x.strip() for x in line.rstrip("| ").split(" | ")), ""]
            needed = heading.startswith("!"); heading = heading.lstrip("!")
            if sentence == "=":
                words = COMMON[heading]; sentence, example = words[0], example or words[1]
            assert heading not in columns, (kind, heading)
            columns[heading] = (needed, sentence, example)
        assert group in GROUPS and kind not in out, kind
        out[kind] = {"group": group, "often": often, "purpose": purpose, "columns": columns}
    return out
