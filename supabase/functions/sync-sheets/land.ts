// Writing into a tab in which people work at the same moment (P5 sheets, W-1 and W-2, docs/08 "Lines that move").
//
// Google takes a cell by the number of its line, and lines move. So a cell of ours is never just sent off:
//   before   the whole tab is read once more, and only a line that still says what it said at the first reading gets anything.
//            The rest stays owed and comes with the next look.
//   noted    the database is told what is about to be written, and what every line said in those columns (sheet_writing).
//   after    Google answers the same writing with the lines as they stand then. If every cell is where it belongs, that is all.
//   settle   if not, the tab is read again: a line that has one of our values, and neither had it before nor was to get it, gets
//            back what it said. Again, until a reading finds none. What anybody typed since is no value of ours, and stays.
//   next     a run that broke off leaves the note. The next one settles by it before it takes anything: what the panel wrote
//            into the wrong line is never read as something a person typed.
// Pure but for the calls passed in.

import type { Cell, Grid, Requests } from "./google.ts";
import { blank, cellData, heading, ID, put, putColumn, STATE, type Want } from "./sheet.ts";

/** An id we made: anything else in that column is no id. */
export const isKey = (value: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const text = (value: Cell | undefined): string => (value === null || value === undefined ? "" : String(value));

/** As the database keeps it (private.sheet_writings). Empty: only that every state is to be said again. */
export interface Noted {
  /** Values on their way: for which row, its line then (from 0), under which heading, what. */
  cells?: [id: string, line: number, head: string, value: Cell][];
  /** Ids on their way, each with the mark of the line that is to get it. */
  ids?: [id: string, mark: string][];
  /** Where every row stood (a mark). */
  order?: string;
  heads?: string[];
  /** What every line said just before: its id, the mark of its other cells, and its cells under `heads`. */
  rows?: [id: string, mark: string, ...cells: Cell[]][];
  /** What the lines of `cells` said besides, cell by cell (marks). */
  besides?: [id: string, ...cells: [head: string, mark: string][]][];
  /** What was put back since, by heading. */
  back?: [head: string, value: Cell][];
}
/** One cell to write. id: of its row, or "" for a line that has none yet. n: its line (from 0) at the first reading. */
export interface Put {
  id: string;
  n: number;
  h: string;
  want: Want;
}
export interface Sheet {
  gid: number;
  /** The headings the panel knows. What stands in other columns may change by itself (=NOW()), and says nothing. */
  known: ReadonlySet<string>;
  read(): Promise<Grid>;
  write(requests: Requests, rows: number[]): Promise<Map<number, Cell[]> | null>;
  /** Tells the database what is being written; throws when it is not our turn any more. */
  note(cells: Noted | null): Promise<void>;
  /** Nothing was written at all: Google said no. */
  refused(error: unknown): boolean;
}
interface Aim {
  row: number;
  col: number;
  h: string;
  v: Cell;
  want?: Want;
  id: string;
  own: string;
}
/** What a run knows besides its note: the reading before, and the words for the last column. */
interface Known {
  before: View;
  aims: Aim[];
}
const MOST_LINES = 1000;
const MOST_ROUNDS = 6;

const same = (a: Cell | undefined, b: Cell | undefined): boolean =>
  typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-6 : text(a).trim() === text(b).trim();
const rawOf = (want: Want): Cell => (Object.values(cellData(want).value)[0] as Cell | undefined) ?? null;
const cellOf = (value: Cell | undefined): Cell => (blank(value) ? null : value!);

/** A short hash, only to tell the same from another. */
function mark(words: string): string {
  let [a, b] = [5381, 52711];
  for (let i = 0; i < words.length; i += 1) {
    const code = words.charCodeAt(i);
    a = (Math.imul(a, 33) ^ code) | 0;
    b = (Math.imul(b, 31) + code) | 0;
  }
  return `${a >>> 0}.${b >>> 0}`;
}
/** The cells of a line under the headings we know, whatever the order of the columns; without `but`. */
function cellsOf(known: ReadonlySet<string>, heads: readonly string[], row: readonly Cell[], but: readonly string[] = []): [string, string][] {
  const out: [string, string][] = [];
  heads.forEach((h, at) => {
    if (!known.has(h) || but.includes(h) || blank(row[at]) || heads.indexOf(h) !== at) return;
    const cell = text(row[at]);
    out.push([h, /^#[A-Z0-9/]+[!?]?$/.test(cell) ? "#" : cell]); // Google names its errors in two ways
  });
  return out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
const wordsOf = (cells: [string, string][]): string => (cells.length === 0 ? "" : JSON.stringify(cells));
/** What a line says, for the panel. "": nothing. */
const said = (known: ReadonlySet<string>, heads: readonly string[], row: readonly Cell[], but: readonly string[] = []): string => wordsOf(cellsOf(known, heads, row, but));
/** The same for a line that is to get an id: one with only a note in a column of one's own is not an empty one. */
function whole(known: ReadonlySet<string>, heads: readonly string[], row: readonly Cell[]): string {
  const words = said(known, heads, row);
  return words !== "" || !row.some((cell, at) => heads[at] !== STATE && heads[at] !== ID && !blank(cell)) ? words : "only other columns";
}
/**
 * Our value stands in its line, and the line says something else than at the last reading. One other cell: somebody corrected
 * it, and both count. Two or more: somebody pasted or typed something else over the line in that moment, and our value has no
 * business in it. (That the line says now what another one said is seen by `was`.)
 */
const PASTED = 2;
const differing = (a: readonly [string, string][], b: readonly [string, string][]): number => {
  const [x, y] = [new Map(a), new Map(b)];
  return [...new Set([...x.keys(), ...y.keys()])].filter((h) => x.get(h) !== y.get(h)).length;
};

class View {
  readonly grid: Grid;
  readonly known: ReadonlySet<string>;
  readonly heads: string[];
  readonly id: number;
  readonly state: number;
  /** Lines by id; an id may stand twice for a moment. */
  readonly byKey = new Map<string, number[]>();
  constructor(grid: Grid, known: ReadonlySet<string>) {
    this.grid = grid;
    this.known = known;
    this.heads = (grid[0] ?? []).map(heading);
    this.id = this.heads.indexOf(ID);
    this.state = this.heads.indexOf(STATE);
    for (const row of this.lines()) {
      const key = this.key(row);
      if (key !== "") this.byKey.set(key, [...(this.byKey.get(key) ?? []), row]);
    }
  }
  key(row: number): string {
    const key = text(this.grid[row]?.[this.id]).trim();
    return isKey(key) ? key : "";
  }
  own(row: number, but: readonly string[] = []): string {
    return said(this.known, this.heads, this.grid[row] ?? [], but);
  }
  /** For ids: see `whole`. */
  whole(row: number): string {
    return whole(this.known, this.heads, this.grid[row] ?? []);
  }
  /** Cell by cell, as marks. */
  marks(row: number, but: readonly string[]): [string, string][] {
    return cellsOf(this.known, this.heads, this.grid[row] ?? [], but).map(([h, cell]) => [h, mark(cell)]);
  }
  at(row: number, h: string): Cell {
    const col = this.heads.indexOf(h);
    return col < 0 ? null : cellOf(this.grid[row]?.[col]);
  }
  /** Tells whether any row stands on another line than before. */
  order(): string {
    return mark([...this.byKey].map(([key, rows]) => `${key}${rows.join()}`).join());
  }
  lines(): number[] {
    return this.grid.flatMap((_, at) => (at === 0 ? [] : [at]));
  }
}

function requestsOf(gid: number, aims: readonly Aim[]): Requests {
  const out: Requests = [];
  const columns = new Map<number, Map<number, string>>();
  for (const a of aims) {
    if (a.h === STATE || a.h === ID) columns.set(a.col, (columns.get(a.col) ?? new Map()).set(a.row, text(a.v)));
    else if (a.want !== undefined) out.push(put(gid, a.row, a.col, a.want));
    else out.push(put(gid, a.row, a.col, blank(a.v) ? { v: null, t: "text" } : { v: String(a.v), t: typeof a.v === "number" ? "number" : typeof a.v === "boolean" ? "yes" : "text" }));
  }
  for (const [col, texts] of columns) out.push(...putColumn(gid, col, texts));
  return out;
}

const isValue = (a: Aim): boolean => a.h !== STATE && a.h !== ID;
function noteOf(before: View, aims: readonly Aim[]): Noted {
  const heads = [...new Set(aims.filter(isValue).map((a) => a.h))];
  const ids = aims.filter((a) => a.h === ID && !blank(a.v));
  if (heads.length === 0 && ids.length === 0) return {};
  return {
    cells: aims.filter(isValue).map((a) => [a.id, a.row, a.h, cellOf(a.v)]),
    ids: ids.map((a) => [text(a.v), mark(a.own)]),
    order: before.order(),
    heads,
    besides: [...new Map(aims.filter((a) => isValue(a) && a.id !== "").map((a) => [a.id, a.row]))].map(([id, row]) => [id, ...before.marks(row, heads)] as [string, ...[string, string][]]),
    rows: before.lines().flatMap((r) => {
      const own = heads.length === 0 ? before.whole(r) : before.own(r, heads);
      const [key, cells] = [before.key(r), heads.map((h) => before.at(r, h))];
      // (A line without an id has nothing to lose when ids are written.)
      return (own === "" && cells.every((c) => c === null)) || (heads.length === 0 && key === "") ? [] : [[key, mark(own), ...cells] as [string, string, ...Cell[]]];
    }),
  };
}

/** Whether every cell of a writing stands where it belongs, by Google's answer to it. */
function landed(after: ReadonlyMap<number, Cell[]>, before: View, aims: readonly Aim[]): boolean {
  const heads = (after.get(0) ?? []).map(heading);
  const id = heads.indexOf(ID);
  const wrote = new Map<number, string[]>();
  for (const a of aims) if (isValue(a)) wrote.set(a.row, [...(wrote.get(a.row) ?? []), a.h]);
  return aims.every((a) => {
    const line = after.get(a.row) ?? [];
    if ((heads[a.col] ?? "") !== a.h || !same(line[a.col], a.v)) return false;
    if (a.id === "") return whole(before.known, heads, line) === a.own;
    if (text(line[id]).trim() !== a.id) return false;
    // The right line; but did somebody cut its cells out at that moment, or change them? Then a second look.
    const but = wrote.get(a.row) ?? [];
    return but.length === 0 || said(before.known, heads, line, but) === before.own(a.row, but);
  });
}

/** What is to be put right in the tab as it stands now. (What people typed since goes into `note`.) */
function astray(now: View, note: Noted, known: Known | null): Aim[] {
  const out = new Map<string, Aim>();
  const fix = (row: number, col: number, h: string, v: Cell) => out.set(`${row} ${col}`, { row, col, h, v, id: now.key(row), own: now.own(row) });
  const heads = note.heads ?? [];
  const rows = note.rows ?? [];
  const byKey = new Map(rows.map((r) => [r[0], r]));
  const byMark = new Map<string, typeof rows>();
  for (const r of rows) byMark.set(r[1], [...(byMark.get(r[1]) ?? []), r]);
  /** Which line of before it is: by what it says, for cells move without their id too; else by its id. */
  const was = (row: number, own: string) => {
    const alike = own === "" ? [] : byMark.get(mark(own)) ?? [];
    const key = now.key(row);
    return alike.find((r) => r[0] === key) ?? alike.find((r) => r[0] === "" || !now.byKey.has(r[0]) || now.byKey.get(r[0])!.every((k) => now.own(k, heads) === "")) ?? alike[0] ?? (key === "" ? undefined : byKey.get(key));
  };
  const besides = new Map((note.besides ?? []).map((b) => [b[0], b]));
  const wanted = (id: string, h: string) => (note.cells ?? []).filter((c) => c[0] === id && c[2] === h).map((c) => c[3]);
  // Nothing has moved since: then only a line beside the right one can have got a cell, with an undo afterwards.
  const still = known === null && note.order === now.order();
  const near = (row: number) => (note.cells ?? []).some((c) => Math.abs(c[1] - row) <= 1);

  heads.forEach((h, at) => {
    const col = now.heads.indexOf(h);
    if (col < 0) return;
    const all = [...(note.cells ?? []).filter((c) => c[2] === h).map((c) => c[3]), ...(note.back ?? []).filter((c) => c[0] === h).map((c) => c[1])];
    const ours = [...new Map(all.map((v) => [text(v).trim(), v])).values()];
    for (const row of now.lines()) {
      const cell = cellOf(now.grid[row][col]);
      const own = now.own(row, heads);
      if (!ours.some((v) => same(v, cell))) {
        // Typed since the reading before: from now on that is what the line says.
        const old = own === "" ? undefined : was(row, own);
        if (old !== undefined) old[at + 2] = cell;
        continue;
      }
      if (still && !near(row)) continue;
      if (own === "") {
        // Everything else was cut out of it, or there never was anything.
        if (cell !== null) fix(row, col, h, null);
        continue;
      }
      const old = was(row, own);
      if (old === undefined) {
        // Typed since, and nobody knows what stood there: empty, so that the row says so.
        if (cell !== null) fix(row, col, h, null);
      } else if (same(old[at + 2] as Cell, cell)) {
        continue;
      } else if (old[0] === "" || !wanted(old[0], h).some((v) => same(v, cell))) {
        fix(row, col, h, old[at + 2] as Cell);
      } else if (mark(own) !== old[1]) {
        // The right line, and our value. But is it still the row it was for? Else the cell is emptied, and the line asks.
        const [, ...then] = besides.get(old[0]) ?? [""];
        if (differing(then, now.marks(row, heads)) >= PASTED) {
          old[at + 2] = null; // and it is to stay empty
          fix(row, col, h, null);
        }
      }
    }
  });

  // Ids: each to the line that was to get it, all in one writing (lines inserted above take every one of them along).
  const right = new Map<number, string>();
  const wrong: number[] = [];
  const mine = new Set((note.ids ?? []).map(([key]) => key));
  for (const [key, target] of note.ids ?? []) {
    const at = now.byKey.get(key) ?? [];
    const astrayAt = at.filter((r) => mark(now.whole(r)) !== target);
    if (astrayAt.length < at.length || at.length === 0) continue;
    // (A line that has an id of its own, none of these, only looks like it.)
    const to = now.lines().find((r) => !right.has(r) && now.whole(r) !== "" && mark(now.whole(r)) === target && (now.key(r) === "" || mine.has(now.key(r))));
    if (to === undefined) continue;
    right.set(to, key);
    wrong.push(...astrayAt);
  }
  for (const row of wrong) {
    if (right.has(row)) continue;
    const old = (byMark.get(mark(now.whole(row))) ?? []).find((r) => r[0] !== "" && !now.byKey.has(r[0]));
    fix(row, now.id, ID, old?.[0] ?? null);
  }
  for (const [row, key] of right) fix(row, now.id, ID, key);

  if (known !== null) {
    const { before, aims } = known;
    // A column was inserted: our value stands in the right line, under another heading.
    if (now.heads.join() !== before.heads.join()) {
      for (const a of aims) {
        if (!isValue(a) || blank(a.v)) continue;
        for (const row of now.byKey.get(a.id) ?? []) {
          const h = now.heads[a.col] ?? "";
          if (h === a.h || h === STATE || h === ID || !same(now.grid[row][a.col], a.v)) continue;
          const from = (before.byKey.get(a.id) ?? [])[0];
          const old = h === "" || from === undefined ? null : before.at(from, h);
          if (!same(old, a.v)) fix(row, a.col, h, old);
        }
      }
    }
    // The last column: each row its own words, and no line those of another.
    const words = new Map(aims.filter((a) => a.h === STATE).map((a) => [a.id === "" ? `${a.row}` : a.id, a]));
    const texts = new Set([...words.values()].map((a) => text(a.v)));
    const owed = new Set(aims.filter((a) => isValue(a) && !(now.byKey.get(a.id) ?? []).some((r) => same(now.at(r, a.h), a.v))).map((a) => a.id));
    for (const row of now.lines()) {
      const key = now.key(row);
      const its = key === "" ? undefined : words.get(key);
      const cell = text(now.grid[row][now.state]);
      const unchanged = its !== undefined && now.own(row, heads) === before.own(its.row, heads);
      if (its !== undefined && !owed.has(key) && (unchanged || cell === text(its.v))) {
        // (Its line was corrected meanwhile: the words stand until the next look, which is at hand.)
        if (cell !== text(its.v)) fix(row, now.state, STATE, its.v);
      } else if (cell !== "" && texts.has(cell)) {
        const from = key === "" ? before.lines().find((r) => before.key(r) === "" && before.whole(r) === now.whole(row)) : (before.byKey.get(key) ?? [])[0];
        const old = from === undefined || now.whole(row) === "" ? "" : text(before.grid[from][before.state]);
        if (old !== cell) fix(row, now.state, STATE, old);
      }
    }
  }
  return [...out.values()];
}

/** Puts right what landed elsewhere, until a reading finds nothing. Null: it did not come to rest; the note stays for the next run. */
async function settle(sheet: Sheet, note: Noted, known: Known | null): Promise<{ now: View; fixed: boolean } | null> {
  let fixed = false;
  for (let round = 0; round < MOST_ROUNDS; round += 1) {
    const now = new View(await sheet.read(), sheet.known);
    if (now.id < 0 || now.state < 0) return null;
    const aims = astray(now, note, known);
    if (aims.length === 0) return { now, fixed };
    fixed = true;
    note.back = [...(note.back ?? []), ...aims.filter(isValue).map((a): [string, Cell] => [a.h, cellOf(a.v)])];
    await sheet.note(note);
    await sheet.write(requestsOf(sheet.gid, aims), []);
  }
  return null;
}

/**
 * Writes cells into the rows they are for. `grid`: the first reading. arrived: rows that got all of theirs (a line without an id
 * by its number). strayed: something landed elsewhere, settled: and was put right. moved: our columns are not where they were,
 * nothing was written.
 */
export async function land(sheet: Sheet, grid: Grid, puts: readonly Put[]): Promise<{ arrived: Set<string>; strayed: boolean; settled: boolean; moved: boolean }> {
  const arrived = new Set<string>();
  const out = { arrived, strayed: false, settled: true, moved: false };
  if (puts.length === 0) return out;
  const first = new View(grid, sheet.known);
  const before = new View(await sheet.read(), sheet.known);
  if (before.id < 0 || before.state < 0) return { ...out, moved: true };
  const lines = new Map<number, Aim[]>();
  for (const p of puts) {
    const own = p.id !== "" ? first.own(p.n) : first.whole(p.n);
    const row = p.id !== "" ? (before.byKey.get(p.id) ?? []).find((r) => before.own(r) === own) ?? -1
      : before.whole(p.n) === own && text(before.grid[p.n]?.[before.id]) === text(grid[p.n]?.[first.id]) ? p.n : -1;
    const col = before.heads.indexOf(p.h);
    if (row < 0 || col < 0) continue;
    lines.set(row, [...(lines.get(row) ?? []), { row, col, h: p.h, v: rawOf(p.want), want: p.want, id: p.id, own }]);
  }
  const rows = [...lines.keys()].sort((a, b) => a - b);
  for (let at = 0; at < rows.length; at += MOST_LINES) {
    const part = rows.slice(at, at + MOST_LINES);
    const aims = part.flatMap((row) => lines.get(row)!);
    const note = noteOf(before, aims);
    await sheet.note(note);
    let after: Map<number, Cell[]> | null;
    try {
      after = await sheet.write(requestsOf(sheet.gid, aims), part);
    } catch (error) {
      if (sheet.refused(error)) await sheet.note(null);
      throw error;
    }
    const name = (row: number) => lines.get(row)![0].id || String(row);
    if (after !== null && landed(after, before, aims)) {
      for (const row of part) arrived.add(name(row));
      continue;
    }
    // A second look. It may find that all is well: Google moved our writing along with the line, or says a value in two ways.
    const rest = await settle(sheet, note, { before, aims });
    if (rest === null) return { ...out, strayed: true, settled: false };
    const { now, fixed } = rest;
    for (const row of part) {
      const [a] = lines.get(row)!;
      const there = a.id === "" ? lines.get(row)!.every((x) => x.h !== ID || (blank(x.v) ? now.key(row) === "" : (now.byKey.get(text(x.v)) ?? []).some((r) => now.whole(r) === x.own)))
        : (now.byKey.get(a.id) ?? []).some((r) => lines.get(row)!.every((x) => same(now.at(r, x.h), x.v)));
      if (there) arrived.add(name(row));
    }
    if (fixed || part.some((row) => !arrived.has(name(row)))) return { ...out, strayed: true };
  }
  return out;
}

/**
 * A run broke off while it was writing. Before anything is taken: does one of its cells stand in a line that is not its own?
 * fixed: something was put right. arrived: rows that have all of theirs, so that their own change is not read as one of a person.
 * Null: not yet.
 */
export async function recover(sheet: Sheet, note: Noted): Promise<{ fixed: boolean; arrived: string[] } | null> {
  const cells = note.cells ?? [];
  if (cells.length === 0 && !note.ids?.length) return { fixed: false, arrived: [] };
  const rest = await settle(sheet, note, null);
  if (rest === null) return null;
  const { now, fixed } = rest;
  const there = ([id, , h, v]: [string, number, string, Cell]) => (now.byKey.get(id) ?? []).some((r) => same(now.at(r, h), v) && now.own(r, note.heads) !== "");
  const ids = [...new Set(cells.map((c) => c[0]))].filter((id) => id !== "");
  return { fixed, arrived: ids.filter((id) => cells.filter((c) => c[0] === id).every(there)) };
}
