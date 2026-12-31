# P5-BACK: independent review

Commit 4a3c8ab0 (merged in p5-design 0b8f2fa1). Read: the diff of `web` and `docs`. Tried: trial panel on port 3000 (preview 4b915ac9, contains 0b8f2fa1), Edge through Playwright, as Founder (arjun) and Employee, performance ads (farhan). No build, no test suite run, nothing fixed.

**Result: FAIL.** The main wish works: page, tab, filter, height and focus were right in every normal way tried. Three faults should be closed first (B-1, B-2, B-3); each is a small change.

## Findings

### B-1, High: Back without a connection throws the whole panel away a few seconds later
- **See it:** open Tasks, then Brands from the menu; cut the connection; Back. Tasks stands there, right, for a few seconds; within 10 s the tab shows the browser's own "not connected to the internet" page (`chrome-error://chromewebdata/`). 15 s after the connection was back it was still there. Seen twice, from two kinds of pages. The same page left alone for 12 s without a connection stays.
- **Same cause, session ended in another tab:** sign out in tab 2, Back in tab 1: the page is shown, then tab 1 goes to `/login?next=...`. The banner promises the opposite ("Keep this page open: what you typed stays here").
- **Why:** `LiveUpdates.tsx` `opened()` calls `engine.hint()`, which reads without asking for a connection or a session. The engine has the asking kind (`owe("check")`, `canRead`) and says why: "without one a read would throw the page away". Before this change Back read nothing, so this is new.
- **Typed text:** a form that holds text, also on a kept page behind, stops the reading, so the text I typed survived. Everything else in the tab is lost.
- **Smallest fix:** give the engine a `catchUp: () => owe("check")` and call that in `opened()` instead of `hint()`. One unit test: a copy from before, `canRead` false, `refresh` not called.

### B-2, Medium: the next person in the same tab gets the former person's search
- **See it:** Founder opens `/tasks?q=Meridian`; the session ends without the Sign out button (I cleared the cookies; expiry or revoking should do the same if no sign-out event reaches the tab); the Employee signs in in the same tab and opens a task from the home. The path "Tasks" above it leads to `/tasks?q=Meridian`, the Founder's search.
- **What is kept:** `sessionStorage["kiganto.places"]`: addresses with their searches, and up to 80 characters of the link pressed last. At the login page it still held "Ananya G." and the id of that person's page. No page content, and RLS still decides what is read.
- **Why:** the key has no owner. The docks beside it have one ("kept per person", review L-1) and are dropped for somebody else.
- **Fine:** with the Sign out button everything is gone.
- **Smallest fix:** store the person's id with the places; `loadPlaces(personId)` removes and ignores those of anybody else. `AppShell` has `viewer.personId`.

### B-3, Medium: browsers without the Navigation API get wrong filters and a wrong "just now"
Tried in Edge with `window.navigation` taken away; not in a real old Firefox or Safari.
- **Wrong list:** open `/tasks?q=audit`, reload, press Tasks in the menu (plain list), open a task: the path "Tasks" leads to `/tasks?q=audit`. With the API it leads to `/tasks`. Why: `begun` is never set there, so `WayBack` runs `loadPlaces()` at every page and puts the old lists over the new ones. Fix: a flag of its own, set after the first load.
- **Old copy said to be new:** after Back the live line says the page was read 0.8 s ago; it was the copy of before, and it was not read again. That is the fault this change set out to close. Fix: on `popstate` without the API, take the time that address was last read as `copyFrom`. If it is not fixed, docs/09 must say so; it now says only that the focus is missing.

### B-4, Low: Cancel in the two-step Tech form leads to its first step
- **See it:** `/tech?tab=defects`, new defect, choose a project, Next, Cancel: "Choose the project" again, not the defects. A second Cancel leaves. By the code, releases, incidents and evaluations do the same, and Back after saving leads to the first step too.
- **Fix:** let step 1 replace its address when it goes to step 2 (`router.replace` instead of a plain GET form).

### B-5, Low: text left on another page stops the reading after Back
- **See it:** type in New blocker, go to Tasks, then Brands, Back: Tasks says "changes show when you are done" though nothing is typed there, and is not read again. `busy.ts` also counts the forms of hidden, kept pages. The rule is older than this change, but "read again a few seconds later" is not true then.
- **Fix:** decide on purpose. Counting only visible forms needs a check that a reading leaves the hidden form alone. Until then, a line in docs/09.

### B-6, Low, from the code only: places are not kept after signing in again in another tab
A sign-out event sets `gone = true` for good. If the person signs in again in a new tab and goes on here, as the banner tells them, the next reload starts at the top. Fix with B-2: set `gone` back when a person is known again.

## Tried in the browser

| # | Way | Who | Result |
|---|---|---|---|
| 1 | Sorted list, last row with Enter, Back, Forward | Founder | right: height 5342, focus on the row |
| 2 | Path above a record | Founder | right; no extra step in the history |
| 3 | Offline, then Back | Founder, Employee | **B-1** |
| 4 | Search open, Back, Back | Founder | closes, then leaves |
| 5 | Record in a new tab, its path | Founder | plain list; first tab unmoved |
| 6 | Text in a form, session gone, Back | Founder | text kept |
| 7 | Sign out, Back twice, with the browser's page cache allowed | Founder | login both times, nothing of the former page; storage empty |
| 8 | Another person signs in in that tab, Back twice | Employee | only sign-in pages |
| 9 | Session ends without sign-out, another person signs in | both | **B-2** |
| 10 | Two tabs, sign-out in one, Back in the other | Founder | copy for a moment, then login (B-1) |
| 11 | Two quick Backs, two quick Forwards | Employee | right |
| 12 | Reload on a record, Back | Employee | right, focus on the row |
| 13 | Alert link opened by its address, Back, Forward | Employee | Back leaves with the window |
| 14 | Alert pressed on a page, Back, Back, Forward | Founder | closes, leaves, returns; focus right |
| 15 | 375 px: list, record, Back | Employee | right, height 820, no sideways scrolling |
| 16 | 375 px: Inbox chat, Back, Back | Employee | list, then the page before |
| 17 | Search after a reload, Back | Employee | closes, page stays |
| 18 | Two-step Tech form, Cancel | Founder | **B-4** |
| 19 | Text in 6 forms, away, Back, 9 s | Founder | kept in all 6, page not read over it |
| 20 | No Navigation API | Founder | **B-3** |
| 21 | A menu link pressed 5 ms after Back | Founder | right page, at its top |

Overlap: I looked at pictures of Tasks at 1024 px and a task at 375 px. The live line has its own row and touches nothing. The builder's measurement of all pages was not repeated.

## Not proven
- **Alt+← and Alt+→ as real keys.** Keys sent by Playwright do not reach the browser's own shortcuts, also in a visible window. Keys sent through Windows did not arrive either, not even on an empty test page, so this says nothing about the panel. What is shown: the page does not take these keys (home, search, keys window, Inbox, chat field, form field, account menu: never prevented), and the browser's Back works. Somebody should press them once by hand.
- Real Firefox and Safari, a screen reader, a remark link (`?thread=`), a dialog over a dialog, a record that may no longer be read (by the code: the old copy shows until the reading after Back), saving a form (nothing was to be saved).

## Did I change data?
Most runs had a filter that stopped writes to the database and server actions; it stopped "mark as read" and a change to `notifications`. Ways 7, 8 and 10 ran without the filter: opening pages there may have marked a notification of the Founder as seen. Sign-ins and sign-outs were real. The panel was not stopped and answers (200).

FAIL

# Second look (commit 2c2ad6dc)

Read: the whole change. Tried: the production build in `wt/p5-eyes`, on port 3001 against the trial database. I did **not** build again: that build (12:21) is newer than every source file, and the tree is the same as the commit. Every run had the filter that stops writes. My server is stopped; port 3000 was not touched. The unit tests were not repeated.

| | Way | Seen |
|---|---|---|
| B-1 | Seven pages, offline, Back five times, 9 s each | closed: right page each time, "Not live" with the old time, focus on the link; no error page |
| B-1 | Connection returns | read again by itself, Back works on |
| B-1 | Signed out in another tab, Back | closed: page stays, banner says signed out. One more Back, to a page from a full load, leads to the sign-in; the browser does not let that be stopped |
| B-2 | Founder searches "Meridian", session ends, Employee signs in in that tab | closed: the path leads to `/tasks`; no search and no name in the storage. At the sign-in page the search is still in the storage, the name is not |
| B-3 | No Navigation API (taken away in Edge) | closed: plain list, true time after Back and Forward, read again; offline the page stays |
| B-4 | Tech form, step 2, Cancel | closed: the defects |
| B-5 | Text in New blocker and New task, away, Back (read again), Back | closed: the text is there |
| New | `?thread=` link opened by its address, Back, Forward | leaves with the window; Forward opens it again |
| New | Search over a remark with half a text, Back three times | search, then remark, then page; focus right each time |
| New | Another person signs in in another tab, Back to a page they may not read (Founder's New invoice, then Employee) | the Founder's copy stands for 2 to 5 s, then "You do not have access to this", with the Employee's name above |
| Again | 375 px: list, record, reload, Back | right height and row |

B-6 was read, not tried: it asks for the session first, and keeps places only when signed in.

**Left, all Low, none blocks:**
- **L-1:** a page opened from outside (an email link) with a window over a window: the first Back leaves the page with both. The browser allows nothing else there. docs/09 names only old browsers and two quick Backs as the exception; add this one.
- **L-2, from the code only:** a reading no longer waits for text on a hidden page. The forms of Studio with `key={seen}` are filled again when their record changed. Text left there could go if somebody else changes that record meanwhile and the page is read on Back. Not tried, because it needs a change of data. Worth one test.
- **L-3:** the copy of the former person for 2 to 5 s when somebody else signs in in another tab. That tab showed the Founder's pages before Back too.

Still not proven: Alt+← and Alt+→ as real keys, real Firefox and Safari, a screen reader, saving a form.

PASS
