# P1-T08a QA report, round 1

Tester: qa-tester (independent). Date: 2026-12-22. Worktree `C:\Users\ADMIN\Downloads\admin_panel-p1`, branch `p1-foundation`. Commit under test: `16aba06` ("Shell helpers: format, deeplink, nav (P1-T08a)"), diffed against `b43dfba`.

Task row (verbatim):

> | P1-T08a ∥ | Pure helpers for the shell, no database: `format.ts` (paise ↔ rupees, Indian grouping ₹1,25,000, IST dates and times, relative time), `deeplink.ts` (build and parse `?thread=`, `?alert=`, `?tab=`), `nav.ts` (sidebar items per role, UI only, from docs/04 and docs/09) | frontend-engineer | P0-T04 | `web/src/lib/{format,deeplink,nav}.ts`, `web/src/lib/{format,deeplink,nav}.test.ts` | Vitest: paise round-trips without floats, Indian grouping, IST across UTC midnight, missing values never shown as 0, deep links round-trip and reject bad input, every role has a nav list |

Inputs read: `.claude/agents/qa-tester.md`, CLAUDE.md (G-04, G-08, G-09, G-10, G-14), BUILD_PLAN rule 7 and the task row, `orchestration/reports/P1-T08a-build.md`, the last LOG.md entry (architect's nav decisions, accepted as built), docs/04 §1 to §3, docs/09 §1 to §4, FILE_STRUCTURE.md (the `web/src/app/(app)/` block), `spec/schema.json` (`enums.app_role`), and the three source files and three test files.

Environment: Node v26.15.1, pnpm 12.30.1, Vitest 5.1.2, lucide-react 1.94.0 (installed). Node and pnpm are not on the Git Bash PATH in this shell, so every pnpm command below was run after `export PATH="/c/Program Files/nodejs:/c/Users/ADMIN/AppData/Roaming/npm:$PATH"`. The process time zone of this machine is Asia/Kolkata (`getTimezoneOffset` = -330), so I ran a separate check under other zones (§4.3).

Another builder (P1-T06a) is writing under `web/` in this worktree at the same time (`web/.env.example`, `web/e2e/smoke.spec.ts`, `web/src/app/(auth)/`, `web/src/app/auth/`, `web/src/lib/supabase/`, `web/src/proxy.ts`). I did not touch those files. They are not part of `16aba06`.

## 1. Write paths

```
$ git diff --name-only b43dfba 16aba06
LOG.md
orchestration/reports/P1-T08a-build.md
web/src/lib/deeplink.test.ts
web/src/lib/deeplink.ts
web/src/lib/format.test.ts
web/src/lib/format.ts
web/src/lib/nav.test.ts
web/src/lib/nav.ts

$ git diff --stat b43dfba 16aba06
 LOG.md                                 |   1 +
 orchestration/reports/P1-T08a-build.md | 216 +++++++++++++++
 web/src/lib/deeplink.test.ts           | 209 ++++++++++++++
 web/src/lib/deeplink.ts                | 191 +++++++++++++
 web/src/lib/format.test.ts             | 307 +++++++++++++++++++++
 web/src/lib/format.ts                  | 387 ++++++++++++++++++++++++++
 web/src/lib/nav.test.ts                | 285 +++++++++++++++++++
 web/src/lib/nav.ts                     | 490 +++++++++++++++++++++++++++++++++
 8 files changed, 2086 insertions(+)
```

The six code files are exactly the task's write paths. The other two are the build report and one LOG.md line (the architect's `P1-T08a | - | DECISION` entry). Result: **pass**.

Small inaccuracy in the build report: it says "Not committed" and "LOG.md was not written". Both were true when the builder wrote it; the commit and the LOG line came afterwards from the architect. No effect on the verdict.

## 2. BUILD_PLAN rule 7 checks (real output)

```
$ pnpm -C web lint
$ eslint
lint exit: 0

$ pnpm -C web format:check
$ prettier --check .
Checking formatting...
All matched files use Prettier code style!
format:check exit: 0

$ pnpm -C web typecheck
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
typecheck exit: 0

$ pnpm -C web test
$ vitest run

 RUN  v5.1.2 C:/Users/ADMIN/Downloads/admin_panel-p1/web


 Test Files  4 passed (4)
      Tests  83 passed (83)
   Start at  18:39:24
   Duration  15.99s (environment 77%, setup 18%, import 3%, transform 2%, tests 1%)

Environment  jsdom was created 4 times · 27.62s total, 77% of tracked time
             create it once per worker with pool: 'vmThreads' (keeps per-file isolation) or isolate: false (shares it across files)
             learn more: https://vitest.dev/guide/improving-performance#test-environments

test exit: 0
```

83 tests = 82 from this task (format 25, deeplink 17, nav 40) + 1 existing (`src/app/page.test.tsx`), as the build report says.

Not run:

- `supabase test db`: the brief forbids Supabase and Docker commands, and this task changes no database file.
- `python spec/spec.py`: it writes generated files, which I may not write. Instead I checked that the task did not touch any generated path and that those paths are clean:

```
$ git diff --name-only b43dfba 16aba06 -- spec docs templates supabase | wc -l
0
$ git diff --exit-code -- spec 'docs/*.generated.md' templates supabase/seed/reference.sql supabase/tests/schema
diff exit: 0
$ git status --porcelain --untracked-files=all -- spec 'docs/*.generated.md' templates supabase/seed/reference.sql supabase/tests/schema | wc -l
0
```

## 3. No floats for money, IST only

```
$ grep -n "parseFloat\|\* 100\|/ 100" web/src/lib/format.ts
grep exit: 1          (no match)

$ grep -n "toFixed\|Math.round\|parseInt\|Number(\|/ HUNDRED\|% HUNDRED\|toLocaleString\|getHours\|getDate()\|getDay()\|getMonth()\|getFullYear()\|Date.parse\|timeZone" web/src/lib/format.ts
84:  let rupees = abs / HUNDRED;
85:  let paise = abs % HUNDRED;
112:  let hundredths = divRound(abs, LAKH_PAISE / HUNDRED);
115:    hundredths = divRound(abs, CRORE_PAISE / HUNDRED);
118:  const whole = groupIndian((hundredths / HUNDRED).toString());
119:  const fraction = (hundredths % HUNDRED)
135:  const paise = abs % HUNDRED;
136:  const text = `${abs / HUNDRED}${
167:  return minus && abs !== ZERO ? -Number(abs) : Number(abs);
207:  const hours = Number(digits.slice(0, 2));
...
233:  const ms = Number(frac.slice(0, 3).padEnd(3, "0"));
253:  timeZone: IST_TIME_ZONE,
278:    if (part.type !== "literal") parts[part.type] = Number(part.value);
```

Reading the code:

- Every `/ HUNDRED` and `% HUNDRED` is `bigint` arithmetic (`HUNDRED = BigInt(100)`, format.ts:34).
- The only `Number(...)` on money is format.ts:167, after the `abs > MAX_SAFE` guard, so it is an exact integer.
- No `toFixed`, `Math.round`, `parseFloat` or `toLocaleString` anywhere.
- Times: the only zone used is `IST_TIME_ZONE = "Asia/Kolkata"` (format.ts:172, 253). There are no local-time getters (`getHours`, `getDate`, ...), and no `Date.parse`. The weekday comes from `getUTCDay()` on a UTC-built date (format.ts:287).
- deeplink.ts and nav.ts handle no money or time.

Result: **pass**.

## 4. My own probes

I wrote four scratch Vitest files under `web/src/lib/__qa__/`, ran them, then deleted the folder:

```
$ rm -rf web/src/lib/__qa__ && ls web/src/lib
deeplink.test.ts  deeplink.ts  format.test.ts  format.ts  nav.test.ts  nav.ts  supabase  utils.ts
```

`supabase/` belongs to the P1-T06a builder. `utils.ts` is tracked from earlier. Nothing of mine is left under `web/src`.

Main run (`pnpm -C web exec vitest run src/lib/__qa__ --silent=false --reporter=verbose`), final state:

```
 × src/lib/__qa__/qa-deeplink.test.ts > QA parseDeepLink probes > never throws, whatever string it is given (documented contract)
 ✓ (25 others: money, compact, refusals, missing, parseRupees, round-trip, Intl grouping, IST boundaries,
    IST year rule, DST-free oracle, missing times, bad time input, relative boundaries, deep-link parse
    probes, object inputs, builder round-trip, unsafe hrefs, 7 nav probes)
 Test Files  1 failed | 2 passed (3)
      Tests  1 failed | 25 passed (26)
```

Honesty note: on the first two runs, two of my own expectations were wrong; the code was right. I expected `formatRupees(Number.MAX_SAFE_INTEGER)` to be "₹90,07,…" and 10^20 paise to be "₹1,00,…". The correct Indian groupings are "₹9,00,71,99,25,47,409.91" and "₹10,00,00,00,00,00,00,00,000". The Intl en-IN comparison in §4.2 confirms them. The DST oracle also hit Vitest's 5 s default timeout before I gave it 180 s; it had already finished with 0 mismatches. The only real failure is the deep-link probe (Defect 1).

### 4.1 Money (G-08)

| Probe | Output |
|---|---|
| `formatRupees(0)`, `(-0)`, `(0n)` | `₹0`, `₹0`, `₹0` |
| 1 paisa / 99 paise / 100 / 101 | `₹0.01` / `₹0.99` / `₹1` / `₹1.01` |
| ₹1,00,00,000 (1e9 paise) | `₹1,00,00,000` |
| `Number.MAX_SAFE_INTEGER`, and negative | `₹9,00,71,99,25,47,409.91`, `-₹9,00,71,99,25,47,409.91` |
| bigint 10^20 paise | `₹10,00,00,00,00,00,00,00,000` |
| refunds: -1, -99, -12,500,000, `BigInt(-1)` | `-₹0.01`, `-₹0.99`, `-₹1,25,000`, `-₹0.01` |
| `paise:"never"`: 49 / 50 / 99 / -49 / -50 | `₹0` / `₹1` / `₹1` / `₹0` (no "-₹0") / `-₹1` |
| `paise:"always"`: 0 / 1 / -1 | `₹0.00` / `₹0.01` / `-₹0.01` |
| compact: 0, -5,000, ±1e7, 1.25 L, 1.255 L, 99,99,500 ₹, 1 Cr, ±2.5 Cr, 10^20 | `₹0`, `-₹50`, `±₹1L`, `₹1.25L`, `₹1.26L`, `₹1Cr`, `₹1Cr`, `₹2.5Cr` / `-₹2.5Cr`, `₹1,00,00,00,00,000Cr` |
| NaN, ±Infinity, 0.5, 12.5, 2^53, `"125000"`, `"1,25,000"` (strings at runtime) | all `RangeError: Money must be whole paise, got …` from `formatRupees`, `formatRupeesCompact` and `toRupeesString`; never ₹0 |
| `toRupeesString(null)`, `(undefined)` | `RangeError` (not "0") |

**`parseRupees`, 56 inputs.**

- Accepted, with the paise returned:
  - "0" → 0; "-0" and "-0.00" → 0 (not -0); "0.01" → 1; "0.5" → 50
  - "1,25,000", "125,000", " 1,25,000 ", "₹ 1,25,000" and "₹\u00a01,25,000" (no-break space) → 12500000
  - "₹1,25,000.50" → 12500050
  - "Rs. 500" and "rs500" → 50000; "RS 500.5" → 50050
  - "-500", "-₹500" and "- 500" → -50000
  - "1,00,00,000" → 1000000000; "12,34,56,789" → 12345678900; "1,234,567" → 123456700
  - "90071992547409.91" → 9007199254740991, and the negative form
- Rejected with `null`:
  - "90071992547409.92" (one paisa past the safe-integer limit)
  - exponents and number words: "1e5", "1E5", "0x10", "Infinity", "NaN"
  - letters and empty text: "abc", "", "   ", "-", "."
  - incomplete or extra decimals: ".5", "1.", "1.234", "1,25,000.5.0"
  - misplaced commas: "1,2,3", "12,345,67", "1,00,000,000", "12,50", ",125", "125,"
  - spaces as separators: "1 25 000"
  - signs in the wrong place: "+500", "--500", "₹-500"
  - other currency forms: "INR 500", "500 INR", "500₹"
  - non-ASCII digits: full-width "１２３" and Arabic-Indic "١٢٣"
  - units: "12500000paise"
- Every non-null result is a safe integer.

**Round-trip.** 13,001 paise values: -2000…2000, the 2,000 values below ±`MAX_SAFE_INTEGER`, and 5,000 pseudo-random values across the safe range. Each went through three paths:

- `toRupeesString` → `parseRupees`;
- `formatRupees(always)` → `parseRupees`;
- `formatRupees(auto)` → `parseRupees`.

Result: `round-trip failures => 0`.

### 4.2 Indian grouping compared with `Intl` en-IN

`formatRupees(rupees × 100)`, with the ₹ removed, was compared with `new Intl.NumberFormat("en-IN").format(BigInt)` for 90 values: every length from 1 to 30 digits, with three leading digits. All equal.

I also compared the full currency string with `Intl.NumberFormat("en-IN", {style:"currency", currency:"INR"})` given exact decimal strings:

```
currency 125000.50     => {"ours":"₹1,25,000.50","intl":"₹1,25,000.50"}
currency 1234567890.05 => {"ours":"₹1,23,45,67,890.05","intl":"₹1,23,45,67,890.05"}
currency 0.01          => {"ours":"₹0.01","intl":"₹0.01"}
currency 99999.99      => {"ours":"₹99,999.99","intl":"₹99,999.99"}
```

Result: **pass**.

### 4.3 IST across UTC midnight and the year boundary, no DST (G-09)

`now` = 2026-12-22T06:30Z. Each row gives `formatDate`, `formatTime`, `istDateKey` and `formatDateTime(zone)`:

```
IST 2026-12-31T18:29:59Z        => ["Thu 31 Dec","11:59 pm","2026-12-31","Thu 31 Dec, 11:59 pm IST"]
IST 2026-12-31T18:30:00Z        => ["Fri 1 Jan 2027","12:00 am","2027-01-01","Fri 1 Jan 2027, 12:00 am IST"]
IST 2026-12-31T23:59:59Z        => ["Fri 1 Jan 2027","5:29 am","2027-01-01","Fri 1 Jan 2027, 5:29 am IST"]
IST 2027-01-01T00:00:00Z        => ["Fri 1 Jan 2027","5:30 am","2027-01-01","Fri 1 Jan 2027, 5:30 am IST"]
IST 2026-12-31T00:00:00Z        => ["Thu 31 Dec","5:30 am","2026-12-31","Thu 31 Dec, 5:30 am IST"]
IST 2026-12-30T18:30:00.000001Z => ["Thu 31 Dec","12:00 am","2026-12-31","Thu 31 Dec, 12:00 am IST"]
IST 2026-12-31 18:30:00+00      => ["Fri 1 Jan 2027","12:00 am","2027-01-01","Fri 1 Jan 2027, 12:00 am IST"]
IST 2027-01-01T00:00:00+05:30   => ["Fri 1 Jan 2027","12:00 am","2027-01-01","Fri 1 Jan 2027, 12:00 am IST"]
IST 2027-01-01T00:00:00+0530    => ["Fri 1 Jan 2027","12:00 am","2027-01-01","Fri 1 Jan 2027, 12:00 am IST"]
IST 2026-12-31T13:00:00-05:30   => ["Fri 1 Jan 2027","12:00 am","2027-01-01","Fri 1 Jan 2027, 12:00 am IST"]
IST 2026-12-31T18:30:00z        => ["Fri 1 Jan 2027","12:00 am","2027-01-01","Fri 1 Jan 2027, 12:00 am IST"]
IST 2027-01-01                  => ["Fri 1 Jan 2027","12:00 am","2027-01-01","Fri 1 Jan 2027, 12:00 am IST"]
IST 2026-12-31                  => ["Thu 31 Dec","12:00 am","2026-12-31","Thu 31 Dec, 12:00 am IST"]
IST 2028-02-29T12:00:00Z        => ["Tue 29 Feb 2028","5:30 pm","2028-02-29","Tue 29 Feb 2028, 5:30 pm IST"]
```

**Year rule.** With `now` = 2026-12-31T19:00Z, which is already 1 Jan 2027 in IST:

- 2027-01-01T10:00Z gives "Fri 1 Jan", with no year.
- 2026-12-31T10:00Z gives "Thu 31 Dec 2026".

So the year is judged by the IST year, not the UTC year. Pass.

**Fixed-offset oracle (DST-free).** I computed the expected values independently, as UTC + 05:30. For every instant from 2026-01-01 to 2029-01-01 in steps of 7 min 13 s, I compared `istDateKey(Date)`, `istDateKey(iso)`, `formatTime` and `formatDate(year:"always")` with the oracle:

```
QA oracle instants checked => 218694
QA oracle mismatches => 0
```

**Process time-zone independence.** Setting `TZ=` on the pnpm command line did not reach the Vitest worker: it still reported Asia/Calcutta and offset -330. So the probe set `process.env.TZ` inside the test, which does change the offsets:

```
QA per-zone offsets => {"Asia/Kolkata":-330,"UTC":0,"America/New_York":300,"Pacific/Kiritimati":-840,"Pacific/Pago_Pago":660,"Europe/London":0}
```

Eight inputs were formatted five ways under each of the six zones, including the US and EU DST change days in 2027. The output was byte-identical in all six zones. Result: **pass**.

**Bad time input.** All 18 malformed inputs throw `RangeError`; none shows a wrong date:

- no zone: "2027-01-04T19:00:00", "2027-01-04 19:00"
- impossible dates: "2027-02-29", month 13, month 00, day 32
- impossible times: 24:00, minute 60, second 60
- bad offsets: +24:00, +05:60, +5:30, +053
- not ISO dates: epoch digits, "Tue 5 Jan 2027", "2027/01/04", "NaN", ""

`new Date(NaN)` also throws.

### 4.4 Relative time boundaries

`now` = 2027-01-10T06:30Z:

```
now+0 "just now" | -1ms "just now" | -59999ms "just now" | -60000ms "1 min ago" | -3599999ms "59 min ago"
-1h "1 h ago" | -(24h-1ms) "23 h ago" | -24h "1 day ago" | -48h "2 days ago" | -(7d-1ms) "6 days ago"
-7d "Sun 3 Jan" | +1ms "in under a minute" | +59999ms "in under a minute" | +1min "in 1 min" | +1h "in 1 h"
+1d "in 1 day" | +(7d-1ms) "in 6 days" | +7d "Sun 17 Jan" | -400d "Sat 6 Dec 2025"
```

The boundaries match the documented rules. Result: **pass**. There is a wording note in O-5.

### 4.5 Missing values never shown as 0 (G-10)

- These all return `—` (`MISSING`), which contains no digit:
  - `formatRupees` (auto, always and never) for `null` and `undefined`;
  - `formatRupeesCompact`, `formatDate`, `formatTime`, `formatDateTime` and `formatRelative` for `null` and `undefined`.
- Caller labels work: "Update not submitted" and "not reviewed".
- `parseRupees("")` and `parseRupees("   ")` return `null`, never 0.
- Malformed values throw `RangeError` rather than rendering ₹0, 0 or the epoch. The LOG entry accepts this design.

Result: **pass**.

### 4.6 Deep links

**Parser probes: 40 inputs, all as intended.**

- Accepted:
  - an encoded `%2D` hyphen;
  - upper-case UUIDs, which are lower-cased;
  - `msg` in upper case;
  - an href with a hash and a tab;
  - an absolute URL;
  - a bare `thread=…` with no `?`;
  - `?tab=%62illing`, which reads as "billing".
- Nothing opens (`overlay: null`) for:
  - a leading `%20` or a trailing `%00`;
  - a repeated `thread` (the same value or different values) or a repeated `alert`;
  - both `thread` and `alert`, in either order;
  - `thread=bad&alert=<valid>`, and `thread=&alert=<valid>`;
  - `?msg=` alone;
  - `?thread=../../x` and `..%2F..%2Fx`;
  - `javascript:alert(1)` and `javascript%3A…`;
  - `<script>`, `' or 1=1--`, `{uuid}`, and a UUID without hyphens;
  - the upper-case parameter name `?THREAD=`;
  - `/x#?thread=` (the id is in the hash).
- Tab rejected (`tab: null`) for: `Billing`, `../x`, `javascript:…`, a repeated tab, and 41 characters. Forty characters is accepted.
- A repeated `msg` drops only the message; the thread still opens.

Object and `URLSearchParams` inputs behave the same. A page's `tabs` list rejects a tab not in it, and an empty list rejects all.

**Builder round-trip.** I took 7 base hrefs:

- `/`
- `/tasks/KG-1091`
- `/brands/urban-threads?tab=billing#sow`
- `/sales/OPP-7?q=a%20b&filter=stage%3Dwon&empty=#c2`
- `/people?joiner=<uuid>`
- `https://kiganto.example/agency/ads?from=email`
- an href that already has repeated `thread` and `alert` parameters

Each went through this chain: `withThread(upper-case ids, msg)` → `withTab("ads")` → parse → `withAlert` → `withoutOverlay` → `withTab(null)`. The checks:

- Every parse returned the expected overlay and tab.
- Every other parameter kept its decoded values.
- The hash was kept.

One harmless change: `%20` is rewritten as `+` (`URLSearchParams` serialisation; the decoded value is the same).

**Builders reject unsafe hrefs and bad ids.** These 13 hrefs throw `TypeError`:

- `javascript:alert(1)`, `JAVASCRIPT:…` and ` javascript:…` (leading space)
- `data:text/html,…`
- `//evil.test/x`, `/\evil.test` and `\\evil.test`
- `https:evil.test` and `evil.test/x`
- `""` and `../../x`
- `ftp://…` and `mailto:…`

Eight bad ids throw for `withThread`, `withAlert` and `messageId`. Seven bad tabs throw for `withTab`.

Two notes on builder hrefs (O-3):

- An href with a tab or newline after the first slash, such as `"/\t/evil.test/x"`, returns `"/x?thread=…"`. The URL parser drops the tab and reads `evil.test` as a host, and the builder keeps only the path. It stays on the same site, but the path changes silently.
- Absolute URLs on any host are accepted.

**Parser: does it ever throw? It does: Defect 1.** The JSDoc (deeplink.ts:11-12) and the build report both say the parser never throws. Five of 11 malformed strings throw instead:

```
QA inputs that threw => ["http://[::1","https://","http://exa mple.com/?thread=8f2c…","//[","//exa mple.com/?thread=8f2c…"]
```

### 4.7 Nav

- **Roles.** The `spec/schema.json` `enums.app_role` values are founder, business_head, digital_marketing_head, operations_head, sales_head, sales_exec, sales_ops, account_manager, team_lead, employee, hr, talent, finance and portal_admin. `APP_ROLES` is the same set, and every role gets a non-empty list. The sidebars I printed match the table in the build report exactly; for example, `portal_admin` gets "Home, Inbox, Work (Calendar), People, Admin (Settings, Alert rules, Role profiles, People and roles, Integrations, Sync runs, Imports, Audit log)".
- **Routes.** I parsed the route list myself from the FILE_STRUCTURE.md `(app)/` block: `/`, `/inbox`, `/brands`, `/sales`, `/tasks`, `/projects`, `/updates`, `/updates/weekly`, `/calendar`, `/agency/{content,ads,seo,influencers}`, `/studio`, `/tech`, `/billing`, `/reports`, `/kpis`, `/people`, `/hiring`, `/decisions`, `/handover`, `/settings` and `/admin/{8 pages}`. I checked every href for 14 roles × 12 department options (none, null, the 7 delivery codes, sales, hr, unknown). Every href is in the list.
  - There are no duplicate hrefs and no duplicate ids per role and department, and no empty groups.
  - FILE_STRUCTURE routes with no nav link: `/settings` (the LOG decision: avatar menu), plus the `/admin` and `/agency` parents.
- **Departments.** The department option changes nothing for the 12 roles other than team lead and employee. For team leads and employees, it adds only that department's page (Studio adds Content calendar and Studio).
- **Labels (G-14).** The 33 labels are all printable ASCII, with no emoji (`\p{Extended_Pictographic}` and `\p{Emoji_Presentation}`) and no trailing punctuation. They are sentence case, except the acronyms KPIs, SEO and AI, and the unit name "Tech" in "AI and Tech", which is the docs/09 §2 wording.
- **Icons.** All 33 icon names are exported by the installed lucide-react 1.94.0. I checked them two ways: `require("lucide-react")[name]` gives an object with that `displayName`, and the `…Icon` alias exists. ReceiptIndianRupee is marked `@deprecated` in the package (O-2).
- **Matrix.** I compared the nav with the docs/04 §3 matrix for every "—" cell. The only differences are the ones the architect accepted in LOG.md:
  - Tasks and Updates for HR, Talent and Finance;
  - Calendar for every role;
  - Client reports for Founder and Business Head;
  - the Admin pages for HR and Finance.
  - KPIs is correctly hidden from Portal Admin (docs/04 "—").
- **`activeHref`.** These are correct:
  - `/updates/weekly/x` → `/updates/weekly`;
  - `/updatesx` → null, `/inboxes` → null;
  - `/admin` → null;
  - `/brands/urban-threads` → `/brands`;
  - `/admin/audit` gives null for business_head.
- **G-04.** The header comment says the nav is UI only and that access is enforced by RLS (nav.ts:4-6).

Result: **pass**.

## 5. Acceptance criteria

| Criterion | Result | Evidence |
|---|---|---|
| Paise round-trips without floats | Pass | §3: grep is clean and all maths is bigint. §4.1: 13,001 values × 3 paths, 0 failures, exact at ±2^53−1. Floats, NaN, Infinity and strings are refused. |
| Indian grouping | Pass | §4.2: equal to `Intl` en-IN for 90 lengths (1 to 30 digits) and 4 currency strings. ₹1,25,000 and ₹1,00,00,000. |
| IST across UTC midnight | Pass | §4.3: 18:29:59Z / 18:30Z boundary, 2026→2027 year boundary, year rule by IST year, 218,694-instant fixed-offset oracle with 0 mismatches, identical output under 6 process time zones. |
| Missing values never shown as 0 | Pass | §4.5. |
| Deep links round-trip and reject bad input | **Fail** | Round-trip passes (§4.6), and bad ids, tabs and hrefs are rejected by the builders and by the parser for query input. But `parseDeepLink` throws on malformed href strings, against its own "never throws" contract (Defect 1). |
| Every role has a nav list | Pass | §4.7. |

## 6. Defects

1. **`parseDeepLink` throws on malformed href strings; its contract says it never throws.**
   - Severity: low to medium. Today's likely callers pass Next `searchParams` or `useSearchParams()`, which cannot hit this. A caller that parses a stored or received link string, such as a notification `link` or an email or push URL, can crash the component instead of "the page simply loads".
   - File: `web/src/lib/deeplink.ts:58-64` (`toParams`). Line 62 calls `new URL(input, BASE)` with no guard whenever the string starts with "/" or "http(s)://". The contract is at deeplink.ts:11-12: "The parser never throws: anything malformed reads as 'nothing to open', so the page simply loads." The build report repeats it.
   - Steps (plain Node, no test file):

     ```
     $ node --input-type=module -e 'const m = await import("file:///C:/Users/ADMIN/Downloads/admin_panel-p1/web/src/lib/deeplink.ts"); ...'
     "//[" -> THREW TypeError: Invalid URL
     "https://" -> THREW TypeError: Invalid URL
     "http://[::1" -> THREW TypeError: Invalid URL
     "//exa mple.com/?thread=8f2c6a1e-3b4d-4c5e-9f60-7a8b9c0d1e2f" -> THREW TypeError: Invalid URL
     "http://exa mple.com/?thread=8f2c6a1e-3b4d-4c5e-9f60-7a8b9c0d1e2f" -> THREW TypeError: Invalid URL
     "?thread=8f2c6a1e-3b4d-4c5e-9f60-7a8b9c0d1e2f" -> {"overlay":{"kind":"thread","id":"8f2c6a1e-3b4d-4c5e-9f60-7a8b9c0d1e2f","messageId":null},"tab":null}
     ```

   - Expected: `{ overlay: null, tab: null }` for each malformed string (bad input rejected, page loads).
   - Actual: an uncaught `TypeError: Invalid URL`.
   - Suggested fix (builder's call): wrap the `new URL(...)` in `toParams` in try/catch and return an empty `URLSearchParams` on failure. Add these five inputs to `deeplink.test.ts`.

## 7. Observations (not defects; no change required for PASS)

- **O-1. Compact money at the lakh boundary.** `formatRupeesCompact` shows "₹1,00,000" for 9,999,950 to 9,999,999 paise (₹99,999.50 to ₹99,999.99) instead of "₹1L" (format.ts:109). The crore boundary does handle the same roll-over (format.ts:114). This is cosmetic, and consistent with the function's own doc ("below 1 lakh it is the whole-rupee form").
- **O-2. Deprecated icon.** `ReceiptIndianRupee` (nav.ts:70, 177) still exports in lucide-react 1.94.0, but its typings say `@deprecated Removed because the depicted concept became obsolete…`. It may vanish in a future lucide major; consider another icon when convenient.
- **O-3. Builders and absolute hrefs.** The builders accept absolute http(s) URLs on any host (`withThread("https://evil.test/x", id)` returns that URL). This is fine for trusted callers; never pass a user-supplied href. A tab or newline inside a path (`"/\t/evil.test/x"`) silently becomes `"/x?thread=…"`, which is same-origin, so there is no open redirect (deeplink.ts:126-135).
- **O-4. Unknown role.** `navForRole` with a role outside the enum at runtime returns `[]` (an empty sidebar). P1-T08 (`getMe()`) should send a missing or unknown role to `/no-access` rather than render an empty shell.
- **O-5. Wording.** Relative time uses the abbreviation "h" ("3 h ago", "in 1 h"). G-14 asks for plain words. docs/09 and the prototype give no wording, so this is for the architect to decide (for example "3 hours ago").
- **O-6. Test environment.** The `format`, `deeplink` and `nav` tests run in jsdom, though they need only Node (`vitest.config.mts` is outside this task's paths). This only costs time.
- **O-7. The `/updates` route.** FILE_STRUCTURE.md lists `updates/weekly/`, not `/updates` on its own line, the same way `brands/[slug]/` stands for `/brands`. docs/09 §4 lists `/updates`, so I counted it as a listed route.

## 8. Verdict

One defect (1), in `deeplink.ts`: the parser throws on malformed href strings, against its documented "never throws" contract and the "reject bad input" criterion. The fix is a small, local change. Everything else, the format and nav helpers included, met its criterion under my own probes, and lint, format, typecheck and unit tests are green.

FAIL

---

# Round 2

Tester: qa-tester (independent). Date: 2026-12-22. Commit under test: `a2edf06` ("P1-T08a round 2: deep-link parser never throws; compact and wording fixes"). `HEAD` = `a2edf064fcfd106089bc4b3b1a5b067c6bd451c1`.

Input: the coordinator's round 2 list and the "round 2" section of `orchestration/reports/P1-T08a-build.md`. It covers four changes:

- (1) Defect 1 fixed;
- (2) compact money picks the unit after rounding (my O-1);
- (3) Billing icon `Receipt`, plus a test against deprecated icons (my O-2);
- (4) relative time in full words, per the architect's decision (my O-5).

I did not trust the report: every item below was re-run or re-probed by me.

## R2-1. What changed

```
$ git diff --name-only 16aba06 1f46697 -- web/src/lib/{format,deeplink,nav}{,.test}.ts | wc -l
0                      (the six files were untouched by the merge and plan commits in between)

$ git log --format='%h %p %s' 16aba06..a2edf06
a2edf06 1f46697 P1-T08a round 2: deep-link parser never throws; compact and wording fixes
1f46697 c2da922 Plan: correct the P1-T02 working-hours example; P1-T05 audit scope
c2da922 16aba06 1c3b0ca Merge p0-setup into p1-foundation; P1-T01 security follow-ups
...

$ git diff --name-only 1f46697 a2edf06
orchestration/reports/P1-T08a-build.md
orchestration/reports/P1-T08a-qa.md
web/src/lib/deeplink.test.ts
web/src/lib/deeplink.ts
web/src/lib/format.test.ts
web/src/lib/format.ts
web/src/lib/nav.test.ts
web/src/lib/nav.ts

$ git diff --stat 16aba06 a2edf06 -- <six files> orchestration/reports/P1-T08a-build.md
 orchestration/reports/P1-T08a-build.md | 167 +++++++++++++++++++++++++++++++++
 web/src/lib/deeplink.test.ts           |  12 +++
 web/src/lib/deeplink.ts                |  15 ++-
 web/src/lib/format.test.ts             |  61 ++++++++++--
 web/src/lib/format.ts                  |  31 +++---
 web/src/lib/nav.test.ts                |  70 ++++++++++++--
 web/src/lib/nav.ts                     |   9 +-
```

The round 2 commit changes only the six task files and the two P1-T08a reports. The QA report is my round 1 text, committed by the coordinator: `git diff --exit-code a2edf06 -- orchestration/reports/P1-T08a-qa.md` exited 0 before I appended this section.

Source changes, read in the diff:

- **`deeplink.ts`.** `toParams` now wraps `new URL(input, BASE)` in `try/catch` and returns empty `URLSearchParams` on failure. The JSDoc says "Never throws".
- **`format.ts`, compact money.** `formatRupeesCompact` keeps the whole-rupee form only while `divRound(abs, 100) * 100 < 1 lakh`. It switches to crore once the hundredths of a lakh round to 100 L or more. The old `abs >= CRORE_PAISE ||` test is gone; it is implied, since every amount of ₹1 crore or more rounds to at least 100 L.
- **`format.ts`, relative time.** `formatRelative` now writes "N minute(s) / hour(s) / day(s)".
- **`nav.ts`.** `ReceiptIndianRupee` becomes `Receipt`; that is the only nav change.

Environment check: the build report says another process briefly re-linked `web/node_modules`. I confirmed the links point back into this worktree and the versions are the expected ones:

```
$ readlink -f web/node_modules/lucide-react
/c/Users/ADMIN/Downloads/admin_panel-p1/web/node_modules/.pnpm/lucide-react@1.94.0_@types+react@19.3.4_react@19.3.1/node_modules/lucide-react
$ grep '"version"' web/node_modules/lucide-react/package.json
  "version": "1.94.0",
```

## R2-2. Checks (real output)

```
$ pnpm -C web lint
$ eslint
lint exit: 0

$ pnpm -C web format:check
$ prettier --check .
Checking formatting...
All matched files use Prettier code style!
format:check exit: 0

$ pnpm -C web typecheck
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
typecheck exit: 0

$ pnpm -C web test
$ vitest run
 RUN  v5.1.2 C:/Users/ADMIN/Downloads/admin_panel-p1/web
 Test Files  14 passed (14)
      Tests  232 passed (232)
   Start at  18:59:00
   Duration  28.16s (environment 56%, setup 32%, import 8%, tests 3%, transform 1%)
test exit: 0

$ pnpm -C web exec vitest run src/lib/format.test.ts src/lib/deeplink.test.ts src/lib/nav.test.ts --reporter=verbose
 Test Files  3 passed (3)
      Tests  87 passed (87)
task tests exit: 0
format: 28   deeplink: 18   nav: 41      (counted from the ✓ lines per file)
```

The full run has 14 files because other agents' untracked test files are in the worktree. Judged on this task's files alone: 87 of 87 pass (format 28, deeplink 18, nav 41), as the build report says.

`supabase test db` and `python spec/spec.py` were not run, for the same reasons as round 1. No database, spec or generated path changed.

No floats, and IST only (re-run on the new `format.ts`):

```
$ grep -n "parseFloat\|\* 100\|/ 100" web/src/lib/format.ts
grep exit: 1          (no match)
$ grep -n "toFixed\|Math.round\|toLocaleString\|getHours\|getDate()\|getDay()\|getMonth()\|getFullYear()\|Date.parse\|timeZone:" web/src/lib/format.ts
216:/** Reads an {@link Instant} without `Date.parse`, so a string without a zone is never taken as local time. */
256:  timeZone: IST_TIME_ZONE,
```

## R2-3. My probes

I wrote three new scratch files under `web/src/lib/__qa__/`, ran them, and deleted the folder:

```
$ pnpm -C web exec vitest run src/lib/__qa__ --silent=false --reporter=verbose
 ✓ qa-r2-deeplink > round 1 Defect 1 inputs and more malformed hrefs open nothing
 ✓ qa-r2-deeplink > fuzz: 20,000 random strings with link-like prefixes never throw
 ✓ qa-r2-deeplink > valid links and round 1 rejection rules are unchanged
 ✓ qa-r2-deeplink > builders still throw on bad hrefs and ids, and round-trip
 ✓ qa-r2-nav > roles, routes, uniqueness, labels, icons
 ✓ qa-r2-nav > sidebars unchanged from round 1 (printed)
 ✓ qa-r2-format > round 1 money probes still hold
 ✓ qa-r2-format > lakh and crore boundaries, named values
 ✓ qa-r2-format > sweeps every paisa around 1 lakh and around 1 crore: no ₹1,00,000, no 100L, monotone, sign-symmetric
 ✓ qa-r2-format > compact unit transitions, printed
 ✓ qa-r2-format > relative boundaries in full words
 ✓ qa-r2-format > IST boundary and fixed-offset oracle still hold
 Test Files  3 passed (3)
      Tests  12 passed (12)

$ rm -rf web/src/lib/__qa__ && ls web/src/lib
deeplink.test.ts  deeplink.ts  format.test.ts  format.ts  nav.test.ts  nav.ts  supabase  utils.ts
```

`supabase/` and `utils.ts` are not mine (P1-T06a and earlier work). Nothing of mine is left under `web/src`.

### Defect 1 re-test: the parser never throws

My five round 1 inputs, and 16 more malformed hrefs, all return `{"overlay":null,"tab":null}`:

```
"//[", "https://", "http://[::1",
"//exa mple.com/?thread=8f2c…", "http://exa mple.com/?thread=8f2c…"      -> {"overlay":null,"tab":null}
"http://", "HTTPS://", "http://:80", "http://a:b:c/", "http://[zz]/?thread=…",
"https://exa%20mple.com/?thread=…", "//", "///", "//[::1/?thread=…",
"http://a b/?alert=…", "http://\u0000/", "http://xn--/", "/%", "/%zz", "?%"  -> {"overlay":null,"tab":null}
```

One more input, an http URL with a 300-character host label, is valid to the WHATWG parser, so it opens its thread as expected.

**Fuzz.** I generated 20,000 seeded random strings. Each starts with a link-like prefix (`""`, `/`, `//`, `http://`, `https://`, `?thread=`, …) followed by up to 24 characters drawn from `/:?#&=[]@%. \ \t \n`, NUL, `é`, letters and digits; a quarter of them end with a UUID.

```
QA fuzz => {"threw":0,"examples":[]}
```

The round 1 parser rules are unchanged:

- upper-case UUIDs are lower-cased;
- `msg` is kept;
- an absolute alert link works;
- thread plus alert opens nothing;
- a repeated thread opens nothing;
- `../../x`, `javascript:` and bad tabs are rejected;
- object and `URLSearchParams` inputs work.

The builders still throw `TypeError` on bad hrefs, now including `"https://"` and `"http://[::1"`, and on bad ids and tabs. The builder round-trip still holds:

```
"/sales/OPP-7?q=a+b&thread=8f2c…&msg=0b1c…&tab=ads#c2"
```

**Defect 1: fixed.**

### Compact money: lakh and crore boundaries

Named values:

```
QA compact named values => {"49":"₹0","9999900":"₹99,999","9999949":"₹99,999","9999950":"₹1L","9999999":"₹1L",
 "10000000":"₹1L","10000499":"₹1L","10000500":"₹1L","10049999":"₹1L","10050000":"₹1.01L","12500000":"₹1.25L",
 "12550000":"₹1.26L","999949999":"₹99.99L","999950000":"₹1Cr","999999999":"₹1Cr","1000000000":"₹1Cr",
 "1004999999":"₹1Cr","1005000000":"₹1.01Cr","2500000000":"₹2.5Cr","-9999949":"-₹99,999","-9999950":"-₹1L",
 "-999949999":"-₹99.99L","-999950000":"-₹1Cr","-49":"₹0","-50":"-₹1"}
QA compact unit transitions => ["9999949:₹99,999 -> 9999950:₹1L", "999949999:₹99.99L -> 999950000:₹1Cr"]
```

The first entry the probe logged was an artefact of its own start-up and is left out above.

The unit now changes at exactly the rounding points: ₹99,999.50 gives ₹1L, and ₹99,99,500 gives ₹1Cr.

Exhaustive sweep, every paisa in three ranges: 9,980,000 to 10,020,000; 999,800,000 to 1,000,200,000; and 0 to 200,000. That is 640,003 values. For each one I checked four things:

- the output is never "₹1,00,000", "₹100…L" or "₹0.xL/Cr";
- the value shown, read back exactly with bigint, never decreases;
- `compact(-p)` is `"-" + compact(p)`, or "₹0" when `compact(p)` is "₹0".

```
QA compact sweep checked => 640003
QA compact sweep problems => {"bad":0,"samples":[]}
```

O-1 from round 1 is resolved.

### Relative time in full words

```
QA relative rows => {"0":"just now","-59999":"just now","-60000":"1 minute ago","-119999":"1 minute ago",
 "-120000":"2 minutes ago","-3599999":"59 minutes ago","-3600000":"1 hour ago","-7199999":"1 hour ago",
 "-7200000":"2 hours ago","-86399999":"23 hours ago","-86400000":"1 day ago","-172799999":"1 day ago",
 "-172800000":"2 days ago","-604799999":"6 days ago","-604800000":"Sun 3 Jan","1":"in under a minute",
 "59999":"in under a minute","60000":"in 1 minute","120000":"in 2 minutes","3600000":"in 1 hour",
 "7200000":"in 2 hours","86400000":"in 1 day","172800000":"in 2 days","604799999":"in 6 days",
 "604800000":"Sun 17 Jan","-34560000000":"Sat 6 Dec 2025"}
QA relative wording sweep problems => 0
```

The sweep covers 1 minute to 7 days in steps of 61.001 s, in both directions. Every output matches `^(in )?N (minute|hour|day)s?( ago)?$`. The "s" appears exactly when N ≠ 1, and there is no "min", "h" or "hr". Missing values still show "—" or the caller's label. O-5 from round 1 is resolved.

### Icons

I read the installed `lucide-react/dist/lucide-react.d.ts` myself, taking the JSDoc block directly above each `declare const X: LucideIcon;`. This is independent of the builder's regex:

```
QA deprecated icons in installed lucide (independent parse) => {"count":19,"names":["BadgeCent","BadgeEuro",
 "BadgeIndianRupee","BadgeJapaneseYen","BadgePoundSterling","BadgeRussianRuble","BadgeSwissFranc",
 "BadgeTurkishLira","CircleEuro","CirclePoundSterling","ReceiptCent","ReceiptEuro","ReceiptIndianRupee",
 "ReceiptJapaneseYen","ReceiptPoundSterling","ReceiptRussianRuble","ReceiptSwissFranc","ReceiptTurkishLira","SwissFranc"]}
QA nav icon status => {"ArrowLeftRight":"ok", … ,"Receipt":"ok", … ,"Users":"ok"}   (all 33 "ok": exported with matching displayName, not deprecated)
QA billing link => {"id":"billing","label":"Billing","href":"/billing","icon":"Receipt"}
```

My count of 19 matches the builder's. `ReceiptIndianRupee` no longer appears in `nav.ts` (`grep` exit 1). O-2 from round 1 is resolved.

### Unchanged areas re-checked

- **Money.** The round 1 named values still hold, including ±1 paisa, 99 paise, ₹1,00,00,000, ±2^53−1 and 10^20 paise. Floats, NaN, Infinity and strings still throw `RangeError`. Missing values show "—".
- **Round-trips.** 6,001 small values and ±3,000 values near 2^53−1, through text: 0 failures.
- **Grouping.** Equal to `Intl` en-IN for lengths 1 to 30.
- **IST.** The boundary values still hold: "Thu 31 Dec, 11:59 pm" and "Fri 1 Jan 2027, 12:00 am IST". The fixed +05:30 oracle over 93,480 instants (2026 to 2028) found 0 mismatches. The time-parsing and IST code did not change in round 2.
- **Nav.** All 14 `spec/schema.json` roles still have lists, every href is a FILE_STRUCTURE route, there are no duplicates for any department, and the labels are sentence case without emoji. The 14 printed sidebars are byte-identical to round 1 (`diff` of the two runs' output: no differences).

## R2-4. Acceptance criteria

| Criterion | Result | Evidence |
|---|---|---|
| Paise round-trips without floats | Pass | R2-2 grep; R2-3 round-trips, 0 failures |
| Indian grouping | Pass | R2-3, `Intl` en-IN equality; compact boundaries consistent |
| IST across UTC midnight | Pass | R2-3 boundary values and oracle; the IST code is unchanged since round 1 §4.3 |
| Missing values never shown as 0 | Pass | R2-3 (money, times, relative) |
| Deep links round-trip and reject bad input | Pass | Defect 1 fixed: 21 malformed hrefs and 20,000 fuzzed strings, none throw; round-trip and rejection rules unchanged |
| Every role has a nav list | Pass | R2-3 nav |

## R2-5. Defects

None open. Defect 1 from round 1 is fixed and verified.

Round 1 observations still standing; none blocks a pass:

- **O-3.** The builders accept absolute URLs on any host; callers must pass trusted hrefs.
- **O-4.** An unknown role gives an empty sidebar; P1-T08 should send it to `/no-access`.
- **O-6.** The tests run in jsdom although they need only Node.
- **O-7.** `/updates` is read from FILE_STRUCTURE.md's `updates/weekly/`.

O-1, O-2 and O-5 are resolved in round 2.

## R2-6. Verdict

Round 2 changes only the six task files and the P1-T08a reports. Lint, format:check and typecheck exit 0. Unit tests pass: 232 of 232 overall, and 87 of 87 for this task's files. Defect 1 is fixed, and the compact, icon and wording changes behave as described under my own probes.

PASS
