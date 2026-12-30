// Writing into a tab in which people work at the same moment (P5 sheets, W-1 and W-2, docs/08 "Known limit").
//
// Google takes a cell by the number of its line, and lines move. So a cell of ours is never just sent off:
//   before   the whole tab is read once more, and only a line that still says what it said at the first reading gets anything.
//            The rest stays owed and comes with the next look.
//   noted    what is about to be written is told to the database first (sheet_writing). A run that breaks off leaves it there.
//   after    Google answers the same writing with the lines as they stand then. Where another line has our cell, that line
//            gets back what it said before, unless somebody typed into it since: their words stay.
//   next     a run that finds such a note looks for the cells of it before it takes anything (recover): what the panel wrote
//            into the wrong line is never read as something a person typed.
// Pure but for the calls passed in.

import type { Cell, Grid, Requests } from "./google.ts";
import { blank, cellData, heading, ID, put, putColumn, STATE, type Want } from "./sheet.ts";

/** An id we made: anything else in that column is no id. */
export const isKey = (value: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const text = (value: Cell | undefined): string => (value === null || value === undefined ? "" : String(value));
/**
 * As the database notes them (private.sheet_writings). was: of an id, what the line said that was to get it. back: it puts right what
 * that cell did (for which row, and what). order: where every row stood then. line: what the line of the
 * row said besides our cells. The last two are hashes: no text of the sheet is kept with them.
 */
export interface Noted {
  id: string;
  n: number;
  h: string;
  v: Cell;
  was?: string;
  back?: { id: string; v: Cell };
  order?: string;
  line?: string;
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
  read(): Promise<Grid>;
  write(requests: Requests, rows: number[]): Promise<Map<number, Cell[]> | null>;
  /** Tells the database what is being written; throws when it is not our turn any more. */
  note(cells: Noted[] | null): Promise<void>;
  /** Nothing was written at all: Google said no. */
  refused(error: unknown): boolean;
}
interface Aim {
  row: number;
  col: number;
  h: string;
  v: Cell;
  want?: Want;
  /** The row it is for; "": the line that says `own`. */
  id: string;
  own: string;
  /** It puts right what this cell did. */
  back?: { id: string; v: Cell };
  /** The line (from 0) at the first reading, for a state that is said again where it belongs. */
  from?: number;
}
interface Stray {
  aim: Aim;
  /** The line in which it landed, right after the writing, and its headings. */
  line: Cell[];
  heads: string[];
  before: View;
  /** The headings of ours in that line. */
  wrote: string[];
  /** It is the right line, and somebody cut everything else out of it at that moment. */
  cut: boolean;
}
const MOST_LINES = 1000;

const same = (a: Cell | undefined, b: Cell | undefined): boolean =>
  typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-6 : text(a).trim() === text(b).trim();
const rawOf = (want: Want): Cell => (Object.values(cellData(want).value)[0] as Cell | undefined) ?? null;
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
/** A date may stand in a cell as a day or as a text. */
const says = (cell: Cell | undefined, want: Want): boolean => same(cell, rawOf(want)) || text(cell).trim() === (want.v ?? "");

/** What a line says under its headings, whatever the order of the columns; without our two, and without `but`. */
function said(heads: readonly string[], row: readonly Cell[], ...but: string[]): string {
  const out: [string, string][] = [];
  heads.forEach((h, at) => {
    if (h === "" || h === STATE || h === ID || but.includes(h) || blank(row[at]) || heads.indexOf(h) !== at) return;
    const cell = text(row[at]);
    out.push([h, /^#[A-Z0-9/]+[!?]?$/.test(cell) ? "#" : cell]); // Google names its errors in two ways
  });
  return out.length === 0 ? "" : JSON.stringify(out.sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}

class View {
  readonly grid: Grid;
  readonly heads: string[];
  readonly id: number;
  readonly state: number;
  /** Lines by id; an id may stand twice for a moment. */
  readonly byKey = new Map<string, number[]>();
  constructor(grid: Grid) {
    this.grid = grid;
    this.heads = (grid[0] ?? []).map(heading);
    this.id = this.heads.indexOf(ID);
    this.state = this.heads.indexOf(STATE);
    grid.forEach((_, at) => {
      const key = at === 0 ? "" : this.key(at);
      if (key !== "") this.byKey.set(key, [...(this.byKey.get(key) ?? []), at]);
    });
  }
  key(row: number): string {
    const key = text(this.grid[row]?.[this.id]).trim();
    return isKey(key) ? key : "";
  }
  own(row: number, ...but: string[]): string {
    return said(this.heads, this.grid[row] ?? [], ...but);
  }
  /** Under a heading; a column without one by its place. */
  col(h: string, at: number): number {
    return h === "" ? ((this.heads[at] ?? "") === "" ? at : -1) : this.heads.indexOf(h);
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
const written = (aims: readonly Aim[], row: number): string[] => aims.filter((a) => a.row === row && a.h !== STATE && a.h !== ID).map((a) => a.h);
function notes(aims: readonly Aim[], before: View): Noted[] {
  const order = before.order();
  return aims.filter((a) => a.h !== STATE).map((a) => ({
    id: a.id,
    n: a.row,
    h: a.h,
    v: blank(a.v) ? null : a.v,
    order,
    ...(a.h === ID ? { was: a.own } : { line: mark(before.own(a.row, ...written(aims, a.row))) }),
    ...(a.back === undefined ? {} : { back: a.back }),
  }));
}

/** Writes, and says which cells landed in another line, or under another heading. */
async function send(sheet: Sheet, before: View, aims: Aim[], kept: Noted[]): Promise<Stray[]> {
  if (aims.length === 0) return [];
  const rows = [...new Set(aims.map((a) => a.row))];
  await sheet.note([...kept, ...notes(aims, before)]);
  let after: Map<number, Cell[]>;
  try {
    const seen = await sheet.write(requestsOf(sheet.gid, aims), rows);
    after = seen ?? new Map((await sheet.read()).map((row, at) => [at, row]));
  } catch (error) {
    if (sheet.refused(error)) await sheet.note(kept.length > 0 ? kept : null);
    throw error;
  }
  const heads = (after.get(0) ?? []).map(heading);
  const id = heads.indexOf(ID);
  return aims.flatMap((aim): Stray[] => {
    const line = after.get(aim.row) ?? [];
    const wrote = written(aims, aim.row);
    const cut = aim.h !== STATE && aim.h !== ID && aim.id !== "" && !blank(aim.v) && said(heads, line, ...wrote) === "" && before.own(aim.row, ...wrote) !== "";
    if (cut) return [{ aim, line, heads, before, wrote, cut }];
    const key = text(line[id]).trim();
    // (Its cells cut out and pasted into that very line: the right one, only without its id.)
    const itself = () => key === aim.id || (key === "" && said(heads, line, ...wrote) !== "" && said(heads, line, ...wrote) === before.own(aim.row, ...wrote));
    const right = (heads[aim.col] ?? "") === aim.h && (aim.h !== ID && aim.id !== "" ? itself() : said(heads, line, aim.h) === aim.own);
    return right ? [] : [{ aim, line, heads, before, wrote, cut }];
  });
}

/** What stood in the cell that a stray took: from the reading just before. */
function former(s: Stray, now: View): Cell {
  const { before, line, heads, aim } = s;
  if (s.cut) return null;
  const h = heads[aim.col] ?? "";
  const key = text(line[heads.indexOf(ID)]).trim();
  const own = said(heads, line, h, ...s.wrote);
  const was = (r: number) => before.own(r, h, ...s.wrote);
  let rows = h !== ID && isKey(key) ? before.byKey.get(key) ?? [] : before.lines().filter((r) => was(r) === own && (h !== ID || !now.byKey.has(before.key(r))));
  // (A line without an id: one that had none, or one whose cells were cut out of their own line at that moment.)
  if (rows.length > 1) rows = [...rows.filter((r) => was(r) === own), ...rows];
  if (rows.length === 0 && h === ID) {
    // Somebody typed in that line as well. If one id only is nowhere any more, it is that one.
    const gone = [...before.byKey].filter(([k]) => !now.byKey.has(k));
    if (gone.length === 1) return gone[0][0];
  }
  const col = before.col(h, aim.col);
  return rows.length === 0 || col < 0 ? null : before.grid[rows[0]][col] ?? null;
}

/** Does the row it was for have it now? */
function there(aim: Aim, now: View): boolean {
  if (aim.h === ID && blank(aim.v)) return true;
  const rows = now.byKey.get(aim.h === ID ? text(aim.v) : aim.id) ?? [];
  const col = now.heads.indexOf(aim.h);
  return rows.some((r) => same(now.grid[r]?.[col], aim.v) && (aim.h !== ID || now.own(r) === aim.own));
}

/** The line that has a stray now, or -1: it is gone, or somebody typed over it. */
function victim(s: Stray, now: View): number {
  const { line, heads, aim } = s;
  const h = heads[aim.col] ?? "";
  const col = now.col(h, aim.col);
  if (col < 0) return -1;
  const key = text(line[heads.indexOf(ID)]).trim();
  const own = said(heads, line);
  const rows = h === ID && !blank(aim.v) ? (now.byKey.get(text(aim.v)) ?? []).filter((r) => now.own(r) !== aim.own)
    : h !== ID && isKey(key) ? now.byKey.get(key) ?? []
    : now.lines().filter((r) => now.key(r) === "" && now.own(r) === own);
  const row = rows.find((r) => same(now.grid[r]?.[col], aim.v) && (!s.cut || now.own(r, ...s.wrote) === ""));
  if (row !== undefined || h === ID || s.cut) return row ?? -1;
  // Its cells, ours among them, were cut out since and pasted elsewhere, where they have no id yet.
  const words = said(heads, line, h, ...s.wrote);
  return words === "" ? -1 : now.lines().find((r) => now.key(r) === "" && now.own(r, h, ...s.wrote) === words && same(now.grid[r]?.[col], aim.v)) ?? -1;
}

/**
 * Puts right what landed elsewhere. "open": it did not come to rest; the note in the database stays for the next run. "none":
 * a second look found every cell where it belongs (Google moved our writing along with the line, or says a value in two ways).
 */
async function settle(sheet: Sheet, strays: Stray[], first: View | null, kept: Noted[]): Promise<"right" | "none" | "open"> {
  let open = strays;
  const truth = new Map<string, Cell>();
  let noted = kept;
  // A state that did not reach its row is said again where the row stands now, as long as it says the same.
  // (Not when its values are still owed: "Changed in the panel" comes with them.)
  const owed = new Set(strays.filter((s) => s.aim.h !== STATE).map((s) => s.aim.id));
  let words = strays.filter((s) => s.aim.h === STATE && s.aim.id !== "" && !owed.has(s.aim.id) && s.aim.from !== undefined).map((s) => s.aim);
  for (let round = 0; round < 4; round += 1) {
    const now = new View(await sheet.read());
    if (now.id < 0 || now.state < 0) return "open";
    if (round === 0 && open.every((s) => !s.cut && there(s.aim, now) && victim(s, now) < 0)) return "none";
    const aims = new Map<string, Aim>();
    const source = new Map<Aim, Stray>();
    for (const s of open) {
      const row = victim(s, now);
      if (row < 0) continue;
      const h = s.heads[s.aim.col] ?? "";
      // What stood there before the first stray cell: later readings may have another stray in it.
      const cell = `${now.key(row) || mark(now.own(row, h))} ${h}`;
      if (!truth.has(cell)) truth.set(cell, former(s, now));
      const old = truth.get(cell)!;
      if (same(old, s.aim.v)) continue;
      const col = now.col(h, s.aim.col);
      const fix: Aim = { row, col, h, v: old, id: now.key(row), own: now.own(row, h), back: { id: s.aim.id, v: blank(s.aim.v) ? null : s.aim.v } };
      source.set(fix, s);
      aims.set(`${row} ${col}`, fix);
    }
    for (const a of words) {
      const row = (now.byKey.get(a.id) ?? []).find((r) => first !== null && now.own(r) === first.own(a.from!));
      if (row !== undefined) aims.set(`${row} ${now.state}`, { ...a, row, col: now.state });
    }
    if (aims.size === 0) return "right";
    // (Those of the last writing; send adds its own.)
    const last = new Map<View, Aim[]>();
    for (const s of open) last.set(s.before, [...(last.get(s.before) ?? []), s.aim]);
    noted = [...noted, ...[...last].flatMap(([before, sent]) => notes(sent, before))];
    const again = await send(sheet, now, [...aims.values()], noted);
    words = again.filter((s) => s.aim.from !== undefined).map((s) => s.aim);
    // What was to put a stray right went astray itself: then both are to be put right.
    open = again.flatMap((s) => (source.has(s.aim) ? [s, source.get(s.aim)!] : [s]));
    if (open.length === 0) return "right";
  }
  return "open";
}

/**
 * Writes cells into the rows they are for. `grid`: the first reading. arrived: rows that got all of theirs. strayed: something
 * landed elsewhere, settled: and was put right. moved: our columns are not where they were, nothing was written.
 */
export async function land(sheet: Sheet, grid: Grid, puts: readonly Put[]): Promise<{ arrived: Set<string>; strayed: boolean; settled: boolean; moved: boolean }> {
  const arrived = new Set<string>();
  const out = { arrived, strayed: false, settled: true, moved: false };
  if (puts.length === 0) return out;
  const first = new View(grid);
  const before = new View(await sheet.read());
  if (before.id < 0 || before.state < 0) return { ...out, moved: true };
  const lines = new Map<number, Aim[]>();
  for (const p of puts) {
    const own = first.own(p.n);
    const row = p.id !== "" ? (before.byKey.get(p.id) ?? []).find((r) => before.own(r) === own) ?? -1
      : before.own(p.n) === own && text(before.grid[p.n]?.[before.id]) === text(grid[p.n]?.[first.id]) ? p.n : -1;
    const col = before.heads.indexOf(p.h);
    if (row < 0 || col < 0) continue;
    lines.set(row, [...(lines.get(row) ?? []), { row, col, h: p.h, v: rawOf(p.want), want: p.want, id: p.id, own, from: p.n }]);
  }
  const rows = [...lines.keys()].sort((a, b) => a - b);
  for (let at = 0; at < rows.length; at += MOST_LINES) {
    const part = rows.slice(at, at + MOST_LINES);
    const aims = part.flatMap((row) => lines.get(row)!);
    const strays = await send(sheet, before, aims, []);
    const found = strays.length > 0 ? await settle(sheet, strays, first, []) : "none";
    const lost = new Set(found === "none" ? [] : strays.map((s) => s.aim.row));
    for (const row of part) if (!lost.has(row)) arrived.add(lines.get(row)![0].id || String(row));
    if (found !== "none") return { ...out, strayed: true, settled: found === "right" };
  }
  return out;
}

/**
 * A run broke off while it was writing. Before anything is taken: did one of its cells land in a line that is not its own? Then
 * that line gets back what the database last saw there (`was`; ids: all rows it knows). Returns whether something was put right, or null: not yet.
 */
export async function recover(sheet: Sheet, grid: Grid, noted: readonly Noted[], ids: readonly string[], was: (keys: string[]) => Promise<Record<string, Record<string, Want>>>): Promise<boolean | null> {
  const now = new View(grid);
  const order = now.order();
  const maybe: { cell: Noted; row: number }[] = [];
  const aims = new Map<string, Aim>();
  const aim = (row: number, h: string, v: Cell) => aims.set(`${row} ${h}`, { row, col: now.heads.indexOf(h), h, v, id: now.key(row), own: now.own(row, h) });
  for (const cell of noted) {
    const col = now.heads.indexOf(cell.h);
    if (col < 0) continue;
    if (cell.h === ID) {
      // An id in a line that says something else, and the line that was to get it stands there without one.
      const wrong = blank(cell.v) ? undefined : (now.byKey.get(text(cell.v)) ?? []).find((r) => now.own(r) !== cell.was);
      if (wrong !== undefined && now.lines().some((r) => now.key(r) === "" && now.own(r) !== "" && now.own(r) === cell.was)) aim(wrong, ID, null);
      continue;
    }
    const own = cell.id === "" ? [] : now.byKey.get(cell.id) ?? [];
    const left = noted.filter((c) => c.id === cell.id && c.h !== ID).map((c) => c.h);
    const got = own.find((r) => same(now.grid[r][col], cell.v));
    if (got !== undefined) {
      // It arrived. (In a line out of which everything else was cut at that moment: then it is no line any more.)
      if (!blank(cell.v) && now.own(got, ...left) === "") aim(got, cell.h, null);
      // Or it has the same value that was on its way to another row: then its own one may stand where it was aimed at.
      if (!noted.some((c) => c.id !== cell.id && c.h === cell.h && c.n === got && same(c.v, cell.v))) continue;
    }
    if (cell.id === "" && blank(cell.v) && cell.order === order) continue; // an empty line was being emptied again, and is where it was
    // Its cells were cut out and pasted elsewhere: that line is the row itself, only without its id.
    const itself = (r: number) => now.key(r) === "" && now.own(r, ...left) !== "" && mark(now.own(r, ...left)) === cell.line;
    if (got === undefined && now.lines().some((r) => itself(r) && same(now.grid[r][col], cell.v))) continue;
    for (const row of now.lines()) {
      if (own.includes(row) || !same(now.grid[row][col], cell.v) || (got !== undefined && row !== cell.n)) continue;
      // Every row is where it was: then nothing moved, and only a line beside it can have got the cell, with an undo since.
      if (cell.order === order && Math.abs(row - cell.n) > 1) continue;
      // Nothing else in the line: somebody emptied it, and nothing goes back into it.
      const cutOut = () => noted.some((c) => c.back !== undefined && c.h === cell.h && now.own(row, c.h) !== "" && mark(now.own(row, c.h)) === c.line);
      if (now.key(row) !== "" ? !blank(cell.v) || now.own(row) !== "" : !blank(cell.v) && (row === cell.n || cutOut())) maybe.push({ cell, row });
    }
  }
  const keys = [...new Set(maybe.map((m) => now.key(m.row)).filter((k) => k !== ""))];
  // A line without an id may be one that was cut out of its own line: then the database knows its other cells.
  const loose = maybe.some((m) => now.key(m.row) === "") ? ids.filter((k) => !(now.byKey.get(k) ?? []).some((r) => now.own(r) !== "")).slice(0, 500) : [];
  const old = keys.length + loose.length > 0 ? await was([...keys, ...loose]) : {};
  const heads = [...new Set(noted.map((c) => c.h))];
  const knownAs = (row: number): string | undefined =>
    loose.find((k) =>
      Object.entries(old[k] ?? {}).every(([h, want]) => heads.includes(h) || !now.heads.includes(h) || says(now.grid[row][now.heads.indexOf(h)], want)) &&
      Object.entries(old[k] ?? {}).some(([h, want]) => !heads.includes(h) && !blank(rawOf(want)))
    );
  for (const cell of noted) {
    // Where it had landed was seen before the run broke off: then it is nowhere else.
    const hit = noted.filter((c) => c.back?.id === cell.id && same(c.back.v, cell.v) && c.h === cell.h).map((c) => c.id);
    const mine = maybe.filter((m) => m.cell === cell && (hit.length === 0 || hit.includes(now.key(m.row)) || now.key(m.row) === ""));
    const known = mine.filter((m) => {
      const want = old[now.key(m.row)]?.[cell.h];
      return want !== undefined && !says(cell.v, want);
    });
    const there = known.filter((m) => m.row === cell.n);
    for (const m of there.length > 0 ? there : known) {
      // The run that broke off knew what stood there, or else the database does.
      const back = noted.find((c) => c.back !== undefined && c.id === now.key(m.row) && c.h === cell.h && !same(c.v, cell.v));
      aim(m.row, cell.h, now.own(m.row, cell.h) === "" ? null : back !== undefined ? back.v : rawOf(old[now.key(m.row)][cell.h]));
    }
    if (known.length === 0) for (const m of mine) {
      if (now.key(m.row) !== "") continue;
      const said = noted.find((c) => c.back !== undefined && c.h === cell.h && !same(c.v, cell.v) && now.own(m.row, cell.h) !== "" && mark(now.own(m.row, cell.h)) === c.line);
      if (said !== undefined) {
        aim(m.row, cell.h, said.v);
        continue;
      }
      const key = knownAs(m.row);
      const want = key === undefined ? { v: null, t: "text" as const } : old[key][cell.h] ?? { v: null, t: "text" as const };
      if (!says(cell.v, want)) aim(m.row, cell.h, rawOf(want));
    }
  }
  if (aims.size === 0) return false;
  const strays = await send(sheet, now, [...aims.values()], [...noted]);
  if (strays.length === 0) return true;
  // Lines moved again: the note stays, and the next look begins here.
  await settle(sheet, strays, null, [...noted]);
  return null;
}
