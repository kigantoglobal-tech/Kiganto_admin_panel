# Portal Admin (IT)

Read [For everyone](everyone.md) first. You keep the panel running: connections, sign-in, files. You see no clients, deals or work of others, on purpose. The big book for you is [the runbook](../runbook.md).

## Your home page

**My tasks**, **My open alerts**, and **Portal tools** with **Integration health**, **Sync runs** and **Open imports**.

## Your five jobs

**1. The morning look, two minutes**
**Integration health** says "All working"? **Sync runs**: "None failed in the last 24 hours"? If not: the runbook, Data is out of date.

**2. Connect a source**
1. Get the key at the provider (docs/08 has the steps).
2. Put it in Supabase, **Integrations**, **Vault**, under a name that starts with `integ_`. **Never paste a key into the panel, a chat or an email.**
3. **Admin**, **Integrations**, **Set up**: the account number and that name. Enter the day it ends, if it ends.

**3. Google accounts**
A new colleague needs a company Google account before their first day; HR's checklist asks you for it. When somebody leaves, you suspend it the same day. **Tell nobody "just try another address":** sign-in goes by the exact address.

**4. Sign-in problems**
Is the person in the panel, active, with the right address? HR looks in **People**. The rest is in the runbook, Sign-in does not work.

**5. Reference lists**
**Admin**, **Imports**: units, departments, sectors, services, allowed email domains. **Admin**, **Role profiles**: which home page a role gets.

Once a week: the backup of last night is green (GitHub, **Actions**, **Backup**). Once a quarter: the restore drill. Every 80 days: new keys for the web host (the runbook, The calendar).

## What you cannot do, and who can

| | Ask |
|---|---|
| See brands, deals, tasks, daily updates | nobody: this role holds no business data |
| Give somebody a role or more access | HR, the Business Head or the Founder |
| Anything the runbook marks "cannot be undone" | first a written yes from the Founder |

You write no daily update in the panel.

## Alerts you may get

| Alert | Do this |
|---|---|
| Data out of date | the runbook, Data is out of date |
| Ad account disconnected | the key was refused: replace it in Vault. Only one client's account? Then the Account Manager asks the client |

**To check before handing out**
- The menu shows **Settings**, **Alert rules**, **Audit log** and **People and roles** under **Admin**. **People and roles** comes with P4-T09; no page was found for the other three on any branch.
- The role's setting asks for a daily update, but the page refuses it for this role. TODO(user question): switch it off in **Role profiles**? Until then "Daily update missing" may be raised for you.
