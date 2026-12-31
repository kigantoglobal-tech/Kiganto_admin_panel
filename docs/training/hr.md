# HR

Read [For everyone](everyone.md) first. You look after people: joining, details, leave, questions, reviews, leaving. You alone read the private details.

**Your Overview:** your numbers, **Alerts**, **My work, soonest first**, **Coming up** and your scorecard. Below, **More for you**: **People changes**, **Joiners**, **Leave waiting for an answer**, **HR requests**, **Appraisals**, **Daily updates today** (submitted or missing, never the content) and your remarks.

## Every day

**1. Requests.** **People**, **HR requests**: **Start**, then **Mark answered**. The Business Head and the Founder can read them too. A request about the Business Head goes to the Founder only; you see it only if the Founder gives it to you. **People**, **Leave**: the manager decides. What waits also stands beside the **Employee master**. While a Team Lead is away, you or the Business Head decide their team's leave and, if nobody covers for them, its **Access requests**: whoever is first. You see who asks, for which client and why; the client itself stays closed to you. If you made the change that leaves somebody without a Team Lead (leave, access, a cover, a department or a manager), the Business Head or somebody else in HR decides theirs; the page tells you so. Never for somebody in HR. Balances are in HRMS. If a Team Lead phones in sick and you record it yourself, you do not decide their team's access requests on those days, also not for somebody who joins the team meanwhile: somebody else in HR or the Business Head does.

**2. Joiners.** **People**, **Joiners**: who has not signed in. **Record** in the **Employee master**: whose papers are missing. People who worked here before the panel are not joiners: if one of them never signs in, you get no alert, but their daily updates count as missing. The Portal Admin's Overview lists them. As soon as you add somebody with a role, their updates count from the next working day (not before the joining date).

## When it comes

**3. A new colleague.** IT makes the Google account first. **New joiner**: address, name, role, department, manager, first week. It saves as a draft, but for the private details. The last step shows what will happen: checklist, KPIs, messages. **Create**, or **Send for approval** when the role needs the Business Head or the Founder. Welcome email, first steps and checklist come by themselves. Later: the person, **Private details**, tick **All joining documents are received**.

**4. A change of role, department or manager.** **Admin**, **Access mapping**, **Save role and place**. Access follows at once. One exception: **somebody becomes HR only when the Founder has approved**, whoever asks for it, because HR reads everyone's private details. Until then they keep the role they had (somebody new is an Employee). The page says that they wait.

**5. Somebody leaves.** **Handover** first: tick, choose who takes it, **Check**, **Hand over**. Then **Access mapping**, **Set the last working day**: access ends that night. Already gone: **They have already left: end their access now**. Tell IT to close the Google account. They come back: **They work here again**. **Who leads what** shows departments without a lead; the Business Head or the Founder sets it.

**6. Files.** `people_private.csv` is loaded by HR only. Set phone numbers to text before you type, dates as 2026-12-31, save as "CSV UTF-8". How to, and what the check says: [docs/12](../12-production-setup.md), part 10. HR cannot be anybody's manager in the panel: a second person in HR reports to the Business Head.

**Check the work of Talent.** Their regular work comes to them as tasks, and you check it: **Tasks**, **Team tasks**, **In review** (or **Waiting for my review** on Overview). **Approve**, or **Request changes** with a note. The line under a task says until when it counts as closed in time: check it before that, or the person loses the point. Your own tasks go to the Business Head.

## Every quarter and year

**7. Reviews.** **People**, **Reviews**, **Start reviews**: the quarter, the day, everyone or one person. The panel names the nearest manager as reviewer and tells you who was left out. **No reminder is sent**, so look at **Appraisals** on Overview and ask. You can change the reviewer.

**Performance.** **KPIs** shows everybody in one table: tasks closed and in time, daily updates, first reviews passed, the review. Overdue tasks are not visible to you: HR reads only the tasks of Talent. Click a person for their KPIs. The **score** is worked out from these four; nobody types it. You see it for everybody but HR and the Business Head. **The person does not see it, nor does their manager: do not pass it on.** "No score yet" means too little to go by, not a bad result.

**8. Holidays.** **People**, **Holidays**, **Add a holiday**, or the whole year with `holidays.csv` in **Imports**. Do this before the year begins: without it, due times count those days as working days.

**9. Policies.** **People**, **Policies**, **Assign a policy**. **Who has acknowledged** shows what is missing. A new version needs a new name.

**Never enter** salary, bank, PAN or Aadhaar numbers. They belong in payroll.

## What you cannot do, and who can

|                                                | Ask                                       |
| ---------------------------------------------- | ----------------------------------------- |
| Give a role with more reach, such as Team Lead | the Business Head or the Founder approves |
| Read what is in a daily update                 | the person's managers                     |
| See KPIs made of money                         | the Business Head                         |
| Change your own record                         | another HR person or the Business Head    |

## Alerts you may get

**Joining documents due**: ask for them. **New joiner has not signed in**: does the Google account exist, did the email arrive? **Joiner sheet still a draft**: finish or cancel it.
