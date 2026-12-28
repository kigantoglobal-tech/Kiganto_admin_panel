# P5-B1 build report: the Brands page

Branch p5-b1, from p5-design f6a7b940, 28 December 2026. Package B1 of look-pages.md (section 1), and the button on the home beside "Pitch next". Not committed. No database change, no migration, no new dependency.

## The page now, from top to bottom

1. Page bar (remarks, alerts), title, one line, **Add a brand** to the right. It opens the form on a card (`?add=1`).
2. "No passwords live in this panel".
3. **Access requests waiting for you**: brands only, with the length of access and the note, as on `/access-requests`. An employee gets **Request access to a brand** with their own requests beside it: by name or link, never from a list.
4. **Service catalogue**: four cards, each service with the number of client brands that buy it today.
5. **Cross-sell matrix** (`#cross-sell`): what each brand buys, a dashed **Pitch** button where it buys nothing, monthly fee, billing rule.
6. **Pitch log** with Accepted, Declined, Logged by mistake, Back to waiting; **Log a pitch with a note** for one service, another day or a note. Beside it the **Billing rules**.
7. Search (name, sector, Account Manager, services), the two tabs of an Account Manager, and **a card for every brand**: `BrandCard` of the homes, and under a line status, Internal, open alerts, the last health call when it is old, services, this month's delivery.

The home's button beside Pitch next now says **Cross-sell matrix** and leads to `/brands#cross-sell`.

## Who sees what

| | Matrix | Fees, rule, pitches | Logs a pitch | Billing rules |
|---|---|---|---|---|
| Founder, Business Head | every client brand | yes | yes | form |
| Head of Sales | every client brand | yes | yes | reads |
| Account Manager | brands they manage | yes | yes | reads |
| Finance | every client brand | yes | no | reads |
| Sales Operations | the four branches only | no | no | reads |
| everybody else | no block | | | |

The database decides all of it (`service_pitches`, `contracts`, `contract_services`, `settings`); the page only leaves out what would be empty. No right was changed.

## Different from the prototype on purpose

1. **Sales Operations** see Agency, Studio, AI and Tech as "On" or a dash. They read no contract lines, so the four Agency teams cannot be told apart for them, and the catalogue says that its counts are not shown.
2. **Account Managers and Finance get the matrix too.** The brief names three roles for it, but an Account Manager may log a pitch and Finance reads fees and pitches (docs/04 note 24); neither had a place for it. To take it away from one: one line in `matrixAccess` (`list-model.ts`).
3. The outcome is set by the Founder, the Business Head and whoever logged the pitch (docs/04), not by every Head of Sales.
4. Something bought that does not run today says why ("Paused", "Contract in draft", "Starts later") and offers no Pitch. A declined pitch can be made again.
5. Fees count as on the home: what runs today, each contract with the higher of its own fee and its lines. "Not recorded", "Some fees not recorded" and "Nothing runs today" are three sentences.
6. "Not sold yet" only for who sees every brand; for the others "None of your brands".
7. Service names are those of `services`, not the prototype's list. Internal brands are in the cards, not in the matrix.
8. Approve asks for the length of access.
9. The search looks at once in the page; the cards stand red, amber, not reviewed, green, as on the homes.

## Decisions

- `BrandCard` belongs to L4 and is not changed: the list puts it into its own card and takes the inner frame away (`[&>[data-card]]:contents`).
- No remark badge in the matrix: the card of the same brand on the same page has it.
- The billing rules are saved with `saveSetting` of the settings page, over the value the fields were filled from.

## Found, not mine to change

**`public.home_brands_cards` gives archived links too** (`from public.brand_links l where l.brand_id = x.id`, no `archived_at is null`). So the brand cards on the homes show buttons for links that were taken away. `/brands` leaves them out by itself (one small read). The smallest correction: that one condition, in a new migration; then the read in `loadCards` can go.

## Files outside the package's list

- New in the package's own folders: `_components/{AccessBlocks,AskForBrand,PitchForms,RulesForm}.tsx`, `_lib/list-model.ts`, tests.
- `components/home/CrossSell.tsx` (the button, as asked), `brands/_components/BrandPages.test.tsx` (its test of the list).
- e2e: `f07-brands` (pitch, answer, what an employee does not see), `n-threads` and `q-threads-review` (name of the search; the badge is brought in sight first, because the cards stand lower now), `helpers/routes.ts` (founder, form, employee for axe).
- docs/02 F3, docs/04 note 24, docs/09 §3, six training pages.

## Checks

```
pnpm test --maxWorkers=2 (all, once)
 Test Files  277 passed (277)
      Tests  4378 passed (4378)
typecheck      ✓ Types generated successfully
lint           ✖ 8 problems (0 errors, 8 warnings)
format:check   [warn] src/lib/nav.ts
```

- `format:check` **is red, and not from this package**: `src/lib/nav.ts` came that way with a merge into p5-design (last touched by 70cf44bb). `prettier --write src/lib/nav.ts` on the collecting branch corrects it. The files of this package pass.
- Two of the eight warnings were in `list-data.ts` and are corrected. After that typecheck, lint and format of the touched folders, and the tests of `brands/_lib`, the page and the client guards were run again; the full run was not.

Mutants, 4 of 4 found: Finance may log (4 tests fail); archived links shown (1); an outcome written over a newer one (1); a share of a fee that nobody recorded counted as known (1).

**Looked at**, as L4 did: the rendered page with the compiled CSS in the headless browser of this PC, made-up data: Founder 1160 and 375, Sales Operations and Employee 1160, Employee 375, Account Manager by night. No sideways scrolling. It is not the running panel: no menu, no page bar, another typeface.

## Not checked

- **The new reads and writes have not run against PostgREST.** Tables, columns and foreign keys come from the generated types. Look at `loadPitches` (four joins) and `loadCards` (brands that have left).
- The e2e steps are written, linted and type-checked, not run.
- Speed. The page asks more than before; the slowest is `access_requests_overview` (0.36 s for the Founder with 2,000 waiting requests, P5-L3).
- With hundreds of brands the matrix is as long as the list: it shows all of them, as the prototype does.
