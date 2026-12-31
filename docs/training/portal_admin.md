# Portal Admin (IT)

Read [For everyone](everyone.md) first. You keep the panel running: connections, sign-in, files. You see no clients, deals or work, on purpose, and you write no daily update. Your big book is [the runbook](../runbook.md).

**Your Overview:** **Access administration**: people with a sign-in, **Never signed in**, the connections, **Recent changes** (from the audit log) and **Alerts**. Below, **More for you**: **Sync runs**, **Open imports**, **People to set up** (also without a department) and your own tasks.

## Every day, two minutes

**1. The morning look.** **Integration health** says "All working"? **Sync runs** says "None failed in the last 24 hours"? If not: the runbook, Data is out of date.

**2. People to set up.** Somebody never signed in: is the address in **People** exactly the one in Google? Look here every day in the first weeks: somebody who worked here before the panel and never signed in shows elsewhere only as "Daily update missing", every working day. Tell HR.

## When it comes

**3. Connect a source.** Get the key at the provider (docs/08 has the steps). Put it in Supabase, **Integrations**, **Vault**, under a name that starts with `integ_`. **Never paste a key into the panel, a chat or an email.** Then **Admin**, **Integrations**, **Set up**: the account and that name, and the day it ends, if it ends.

**4. Google accounts.** A new colleague needs one before the first day. When somebody leaves, suspend it the same day.

**5. Who changed what?** **Admin**, **Audit log**: search a record, a person, a day. You see settings and people, not business records.

**6. Basic lists and settings.** **Imports** offers you units, departments, sectors, services and sign-in domains; everything else is loaded by the people it belongs to. You read **Settings** and **Alert rules**. The Founder and the Business Head change the business ones. **Role profiles**: which home page a role gets.

## Every week and quarter

**Performance** (in the menu under Management): your five KPIs. Who has signed in, requests for access that wait, connections that work, exits recorded in time; the review of access rights has no number yet.

**7.** GitHub, **Actions**, **Backup** is green. Every quarter the restore drill. Every 80 days new keys for the web host (the runbook, The calendar).

## What you cannot do, and who can

|                                               | Ask                                      |
| --------------------------------------------- | ---------------------------------------- |
| See brands, deals, tasks, updates             | nobody: this role holds no business data |
| Give somebody a role or more access           | HR, the Business Head or the Founder     |
| Anything the runbook marks "cannot be undone" | first a written yes from the Founder     |

## Alerts you may get

**Data out of date**: the runbook. **Ad account disconnected**: the key was refused; replace it in Vault. Only one client's account? Then the Account Manager asks the client.
