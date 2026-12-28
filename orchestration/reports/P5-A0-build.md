# P5-A0 build report: extra shared parts

Branch p5-a0, from p1-foundation 20104268, 2026-12-28. Package A0 of look-pages.md. Not committed. New files only; nothing uses them yet. No database, no migration, no new dependency.

All in `web/src/components/data/`. Only `FilterBar` is a client component; the others work in server and client files.

## How to call them

### Cols, CardGrid (`Cols.tsx`)

```tsx
<Cols main={<Recommendations />} side={mayWrite ? <RecommendationCard /> : null} />
<Cols split="1:1" equal main={…} side={…} />

<CardGrid label="Brands" size="wide">
  {brands.map((b) => <BrandCard key={b.id} brand={b} />)}
</CardGrid>
```

- `Cols`: 3:2 (or `split="1:1"`), one column below 1024 px, main first. `side` null, undefined or false: main takes the whole width. A component that renders nothing is not null, so decide in the page. `equal`: the last block of each column grows.
- `CardGrid`: a named list, every child one entry. `small` (260 px at least, the prototype's `.g3`) or `wide` (340 px, `.grid`). Three brand cards in a row on a normal screen: `wide`.

### FormCard, FormGrid, FormWide, FormActions (`FormCard.tsx`)

```tsx
<FormCard title="Log a pitch" lede="The brand's team sees it." id="pitch">
  <form action={action}>
    <FormGrid>
      <Field id="service" label="Service"><FormSelect id="service" … /></Field>
      <FormWide><Field id="note" label="Note"><textarea id="note" className={INPUT} /></Field></FormWide>
      <FormActions><Button type="submit">Save the pitch</Button><FormMessage state={state} /></FormActions>
    </FormGrid>
  </form>
</FormCard>
```

- The `<form>` stays the page's, so keepTyped, useFilled and the rest do not change. `headingLevel` 3 (default) or 2.
- Label, hint and error: the existing `Field` of `tasks/_components/BlockerForms.tsx`. Not built a second time.

### LinkChips, PlatformMark (`LinkChips.tsx`)

```tsx
<LinkChips
  label={`Links of ${brand.name}`}
  links={links}                       // { id, kind, label?, url }[], the rows of brand_links
  add={mayEdit ? { href: `/brands/${slug}?edit=links` } : undefined}
/>
```

- In the order of the platforms, in a new tab. `add` shows a dashed "+ name" for each usual platform (P:497, ten of them; `add.kinds` for others) without a link. No link and nothing to add: renders nothing.
- `drive_folder_url` and `website` stand on the brand itself: pass them as links of kind `drive_folder` and `website`.
- An address that is not http or https is text, never a link (`safeHref`).
- Marks: the prototype's own two drawings for Meta and Google Ads, letters for the rest. No logo files. `<PlatformMark kind="instagram" />` alone for other places.

### BarChart, StackedBarChart (`BarChart.tsx`)

```tsx
<BarChart
  label="Spend, last 14 days"
  heads={["Day", "Spend"]}
  bars={days.map((d) => ({
    key: d.date, label: formatDate(d.date), value: d.spend ?? null,
    missing: "Not read", now: d.date === today, short: d.date === today ? "Today" : undefined,
  }))}
  format={(v) => formatRupees(v)}
  short={(v) => formatRupeesCompact(v)}
  limit={cap === null ? null : { label: "Daily cap", value: cap }}
/>

<StackedBarChart
  label="Monthly fees by branch" heads={["Month", "Total"]}
  series={[{ key: "agency", label: "Kiganto Agency", colour: "agency", note: "₹4,20,000 a month" }, …]}
  bars={[{ key: "2026-12", label: "December 2026", short: "Dec", now: true, parts: { agency: 42000000, studio: null } }]}
  format={(v) => formatRupees(v)} short={(v) => formatRupeesCompact(v)}
/>
```

- **One entry for every day or month, also the ones without a number** (`value: null`, `parts: null`). A day that is left out of `bars` cannot be shown as missing.
- Missing: a gap with a dash, and the reason in words below. A real 0: a thin line on the axis. A part of a stack that is null or left out: the sum gets a `*` (up to 7 bars) and a sentence below; the table says without which part.
- From 0 always. Up to 7 bars: name and number under each. More: an axis, the first and last name, "Highest: …".
- `now`: still running ("so far"). In `BarChart` it is the blue one and the others are grey, as in the prototype.
- The picture has a sentence for screen readers; the same numbers are in a table under "Show as a table". Hover shows the number of a bar (the browser's own tooltip, as in KpiTrend).
- No number at all, or one below zero: a sentence and the table, no picture.
- The page writes the heading. `format` is a function: a server file calls the chart itself, it cannot pass `format` through a client component.
- For one bar per line with a name (funnel, headcount) use `BarLine` of L1.

### FilterBar (`FilterBar.tsx`)

```tsx
<FilterBar
  action="/tasks" label="Filter the tasks"
  keep={{ view, layout: layout === "board" ? "board" : null, sort: sortInAddress }}
  search={{ label: "Search task, brand or person", value: q }}      // ?q=, or name: "…"
  filters={[
    { name: "brand", label: "Brand", all: "All brands", options: brands, value: filters.brand },
    { name: "period", label: "Results of", options: PERIODS, value: period, standard: "7d" },
  ]}
  found={`${rows.length} tasks`}
>
  <SavedViews page="tasks" />
  <Link href="/tasks/new" className={buttonVariants()}>New task</Link>
</FilterBar>
```

- The page reads `searchParams`, filters in the database and hands the values back, as today. **Do not give it a `key`** (the old forms have one): it would lose the focus while typing.
- Takes effect 0.3 seconds after a change, Enter at once (`router.replace`, the page does not jump). Without script: a GET form with Apply filters.
- One filter stands beside the search. Two or more are behind "Filters (n)".
- `all`: the choice that filters nothing. `standard`: for a choice that always has a value; it is not counted and stays out of the address, so the page must take the same one by itself.
- `keep`: everything else of the address that must stay. What is not named there is dropped, a page number too.
- `found` is read out after a change.
- Saved views and buttons go in as children. They stand outside the form on purpose: SavedViews has a form of its own.
- Only a search and drop-downs. Dates (audit log) stay in the page's own form.

## Decisions

1. **Colours of the stacked chart.** The branch colours of the menu (p5-round4) fail side by side: by day Studio and AI are too near each other (11.6, at least 15 is needed), by night AI and Tech are nearly the same for colour-blind readers (1.3, at least 6 to 8). The chart takes the same hues in other steps; every pair passes, by day and by night. They are fixed values in `BarChart.tsx`, because `globals.css` belongs to L1. If L1 or L2 wants them as tokens, only `BRANCH_FILL` changes.
2. Bars are HTML, not SVG: the text keeps its size at every width.
3. A single filter is not hidden behind "Filters (1)": the prototype shows one choice beside the search (P:1386).
4. Field and button sizes come from `INPUT` and `buttonVariants`, so L1's change reaches them. `FormCard` has the card classes itself; when L1's `Card` is there it can take it.

## For docs/09 §5 (L1 has that file now, so not changed here)

`FilterBar`, `FormCard`, `Cols` and `CardGrid`, `LinkChips`, `BarChart` and `StackedBarChart`: one line each, from above. `FilterSelect` can go when tasks and projects use `FilterBar`.

## Checks

Colours, `validate_palette.js --pairs all` of the dataviz skill:

```
#2f5bff,#d64a7c,#d6781c,#176325 light, on #ffffff
  [PASS] Lightness band         all 4 inside L 0.43–0.78
  [PASS] Chroma floor           all 4 >= 0.1
  [PASS] CVD separation         worst all-pairs #d6781c↔#d64a7c ΔE 12.4 (deutan) · tritan 6.9
  [PASS] Normal-vision floor    worst all-pairs #d6781c↔#d64a7c ΔE 16.4 (normal)
  [PASS] Contrast vs surface    all 4 >= 3:1
#4a6cf5,#d64a7c,#d98511,#1d7a35 dark, on #111318
  [PASS] Lightness band         all 4 inside L 0.48–0.7
  [PASS] Chroma floor           all 4 >= 0.1
  [PASS] CVD separation         worst all-pairs #1d7a35↔#d98511 ΔE 11.2 (protan) · tritan 9.7
  [PASS] Normal-vision floor    worst all-pairs #d98511↔#d64a7c ΔE 19.1 (normal)
  [PASS] Contrast vs surface    all 4 >= 3:1
```

The grey bars beside today: 3.5:1 by day, 3.8:1 by night on a card.

`pnpm test`, all files, `--maxWorkers=2` (the last change, colour values and a comment in `BarChart.tsx`, was made while it ran):

```
 Test Files  257 passed (257)
      Tests  4037 passed (4037)
```

After that change, the folder and the source guards again, with typecheck, lint and format:

```
 Test Files  8 passed (8)
      Tests  66 passed (66)
✓ Types generated successfully
✖ 6 problems (0 errors, 6 warnings)
All matched files use Prettier code style!
```

Mutants, 4 of 4 found: an unknown part counted as 0; a missing day drawn as a bar; the fields follow the address while somebody types; any address becomes a link.

The class names were run through the project's Tailwind compiler with `globals.css`: none is unknown (before the colour change).

## Not checked

- **Nobody has looked at these in a browser** (round2-common rule 7: no browser and no build here). Layout at 375 px, the look by day and night, and axe's contrast and size checks come with the first page that uses them. Look there first at: the filter panel over the list on a phone, 14 bars at 375 px, and six month amounts side by side at 375 px.
- The wait and the kept text of `FilterBar` are tested with a stand-in for the router, not with real navigation.
- No e2e step: no page shows these parts yet. B1 to B10 write it with their pages.

## Files

```
?? orchestration/reports/P5-A0-build.md
?? web/src/components/data/BarChart.test.tsx
?? web/src/components/data/BarChart.tsx
?? web/src/components/data/Cols.tsx
?? web/src/components/data/FilterBar.test.tsx
?? web/src/components/data/FilterBar.tsx
?? web/src/components/data/FormCard.tsx
?? web/src/components/data/LinkChips.tsx
?? web/src/components/data/look-parts.test.tsx
```
