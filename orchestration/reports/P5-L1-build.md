# P5-L1 build report: the foundation of the new look

Branch p5-l1, from p5-design (four branches and A0 in it), 2026-12-28. Package L1 of look-home-kpis.md (§1a, 1b, 1d). Not committed. No database, no migration, no new dependency.

## Open: two files need the user's yes

**CLAUDE.md and `.claude/agents/frontend-engineer.md` are not changed.** They are standing instructions for agents, and a brief from another agent is not the user's approval to change them. Everything else that called the prototype a reference is changed. The text, ready to paste:

CLAUDE.md, line 12:

> 6. `prototype/index.html`: the **target for design and KPIs** (user decision, 28 Dec 2026): a page should look and read like it. It stands below everything above: `QUESTIONS.md`, `docs/04` (who sees what) and the rules below win. So: no invented numbers, nobody sees more, contrast, keyboard and 375 px stay, and its sample data and its "switch user" control are never copied. How its look is built: `docs/09` §1 and §5.

CLAUDE.md, end of G-11:

> **One exception** (user decision, 28 Dec 2026): one total score per person, seen only by the Founder, the Business Head and HR. The person does not see their own, and nobody else sees one; the database closes it (package L5). Never for a team, a department, a brand or a unit.

frontend-engineer.md, line 7, instead of "Look at `prototype/index.html` for wording and layout.":

> `prototype/index.html` is the target for design and KPIs (below `QUESTIONS.md`, `docs/04` and the rules); build it with the shared parts of `docs/09` §5.

Until then a reviewer who reads CLAUDE.md finds "wording and layout reference only" there, and docs/09 says otherwise.

## How to build a page

All in `web/src/components/data/`, none is a client component.

```tsx
import { Page, PageHead } from "@/components/data/Page";
import { Figure, Figures } from "@/components/data/Figures";
import { Section } from "@/components/data/Section";
import { Table, Td, Th } from "@/components/data/Table";
import { Chip } from "@/components/data/Chip";

<Page>
  <PageHead
    above={<PageRemarksBar pageKey="brands" />}
    title="Brands"
    lede="Every client brand, its health and who looks after it."
    actions={<Link href="/brands/new" className={buttonVariants()}>New brand</Link>}
  />
  <Figures label="Brands in numbers">
    <Figure value={12} label="Active brands" href="/brands" />
    <Figure value={late} label="Overdue" href="/tasks?view=overdue" tone="critical" />
    <Figure value={formatRupeesCompact(fees)} label="Monthly billing" note="1 without an amount" />
    <Figure words="Not measured yet" label="On time" />
  </Figures>
  <Section id="gaps" title="Department gaps" card={false} action={<Link …>Departments</Link>}>
    <Table label="Departments and their open work" stack>
      <thead><tr><Th>Department</Th><Th num>Overdue</Th></tr></thead>
      <tbody>
        <tr><Td l="Department">SEO</Td><Td l="Overdue" num>1</Td></tr>
      </tbody>
    </Table>
  </Section>
  <Section id="notes" title="Notes">…text, a list, a form: gets a white card…</Section>
</Page>
```

- `Page`: 36 px between its children. `PageHead` first (22 px below). Its `lede` is required. `children` of PageHead: chips and facts of a record.
- `Figure`: `value` a number or a written amount; `null` says "Not loaded"; `words` instead of a number. `tone` `critical`, `attention` or `ok`; never coloured at 0. `countKey` writes `data-count` and `data-value`. Compact amounts only: a cell is about 135 px wide on a phone.
- `Section`: heading above, white card below. `card={false}` when what is inside has its own card (Table, Figures, CardGrid, EmptyState); `card="tight"` for rows. `headingLevel` 3 inside another section.
- `Table`: give it another name than its section, or `getByRole("region", { name })` in e2e finds two. A plain `<table>` in a `ScrollRegion` gets the same look. In a card it has no second frame.
- `Chip tone="ok"` for a word that is no database enum, `StatusChip` for one that is. `pillClass(active)` for tabs and filters. `Bar`, `BarLine`: the number beside it in words.
- Do not write sizes for h1, h2, tables, cards or fields: `#main` in `globals.css` sets them. `data-plain` on a table or a block keeps it out.
- For a page not rebuilt yet: `data-section` on a section in a `flex-col gap-4/5/6` stack gives it the 36 px above.

## What changed

- **`globals.css`**: missing tokens (`--s4 --hl3 --acch --redt --ov --shd --psh --scr --icp`), body 15 px, corners 8 and 12 px, and one block for `#main`: titles, second lines 13 px, cards 20 px and a shadow, fields 40 px and 16 px text, labels, tables, `data-stack`. It stands outside the layers, so it wins over the size classes in the pages. The Inbox (`data-bleed`), windows and the menu are not touched by it.
- **Buttons** 36 and 30 px, 44 and 40 on touch; `destructive` is now outlined and passes contrast, so the guard that forbade its use is replaced by a measurement.
- **StatusChip**: grey pill, coloured dot. Only "Critical" is a red pill. Health is a dot and its word.
- **Homes**: `CountTile` and `TileRow` are the shared Figures; headings above the cards; 36 px between sections; home has a PageHead.
- **AppShell** (L2's file, one line and one attribute): 1320 px, prototype padding, `data-bleed`.
- **Docs**: docs/09 top, §1 and §5 (A0's parts too), docs/02 F19, FILE_STRUCTURE.md, README.md.

## Page files touched

| Why | Files |
|---|---|
| Hand-written chips, now `Chip` | alert-rules page, ImportHistory, SourceCard, influencers/parts, Budget, Competitors, Deliverables, BrandParts, WeekAgenda, ReportTable, Sow, DelegationList, AccessRequestList, SettingsForm |
| Hand-written tabs, now `pillClass` | people-roles page, role-profiles page, sales page, CallsBoard, tasks page, updates page, BlockerHandoffNav |
| Other | content/parts (`data-plain` on the month grid), PeopleParts (`Card` is a Section, so all People, Hiring and My profile pages), BlockerForms (`Field` may shrink), fieldStyle, `(app)/page.tsx`, `components/home/*` (spacing and `card={false}`) |

## What may look odd until its package is built

- **KPI tiles** (L5): old size and old outlined chip beside the new ones.
- **Home** (L4): figures inside the four branch cards are large; long lists of figures break into two rows.
- **Pages with their heading inside the card**: it stays there, at 16 px.
- **Pages without a line under the title**, and remarks bars under the title (L2 and the page packages).
- **Alert badges** beside chips keep their coloured outline (L2).
- **Phones**: only tables with `stack` turn into blocks; the others scroll in their frame as before.

## Checks

```
pnpm test --maxWorkers=2 (all)      Test Files  259 passed (259)   Tests  4079 passed (4079)
after the last small changes: src/components, tasks, blockers and the source guards
                                    Test Files  71 passed (71)     Tests  912 passed (912)
components/data and brands          Test Files  34 passed (34)     Tests  385 passed (385)
typecheck                           ✓ Types generated successfully
lint                                ✖ 6 problems (0 errors, 6 warnings)   (none in a file of this package)
format:check                        All matched files use Prettier code style!
```

Contrast: 117 pairs per theme are measured now (16 more: the red pill, the outlined red button at rest and under the pointer, the accent button under the pointer). All pass.

Mutants, 4 of 4 found: "Not loaded" shown as 0; a 0 in red; the prototype's lighter red for `--redt`; every red status as a red pill. (The first one was first applied to a comment by mistake and changed nothing; repeated on the code.)

`globals.css` was run through the project's Tailwind compiler: it compiles, and no class of the new parts is unknown.

## Not checked

- **Nobody has seen this in a browser** (round2-common rule 7). The cascade was read from the compiled CSS only. Pictures from GitHub (`look/**`) should come before the page packages start: home, tasks, ads, brand and people, at 1440, 390 and by night.
- **375 px** was thought through, not measured. Bigger text in fields and 4 px more padding in cards are the risk. Against it: labels, forms and `Field` may not be wider than their row, and h1 breaks anywhere. If `a11y.spec.ts` reports something, look at filter rows first.
- e2e specs were searched for class names, sizes and neighbours of elements that changed; none needed a change. They were not run.
