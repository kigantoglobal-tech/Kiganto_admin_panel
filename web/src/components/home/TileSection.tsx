import { requireMe } from "@/lib/auth/require-me";
import { daysWaiting } from "./model";
import {
  HomeSection,
  CountTile,
  NotLoaded,
  RecordRows,
  TileRow,
} from "./parts";
import { loadSection, type TileAnswer, type TileNumbers } from "./data";
import type { HomeContext } from "./sections";
import {
  amountText,
  keyWords,
  type SectionId,
  sectionOf,
  type TileId,
  tileHref,
  wordsOf,
} from "./tiles";

/** Money, what is missing from it, and the longest wait: what a number alone does not say. */
export function tileNote(
  tile: TileId,
  value: TileNumbers,
  now: Date,
): string | null {
  const words = wordsOf(tile);
  if (value.n === 0) return null;
  const parts: string[] = [];
  if (words.amount === "inr") {
    if (value.amount !== null)
      parts.push(
        `${amountText(value.amount, "inr", true)}${tile === "pipeline" || tile === "unit-pipeline" || tile === "unit-revenue" ? " a month" : ""}`,
      );
    if (value.missing > 0) parts.push(`${value.missing} without an amount`);
    if (parts.length === 0 && words.none) parts.push(words.none.toLowerCase());
  }
  if (tile === "pipeline" && value.oldest)
    parts.push(`longest ${daysWaiting(value.oldest, now)}`);
  return parts.length > 0 ? parts.join(", ") : null;
}

/** The numbers of one tile: one for each of its parts, or the whole. */
function Numbers({
  tile,
  answer,
  now,
}: {
  tile: TileId;
  answer: TileAnswer;
  now: Date;
}) {
  const words = wordsOf(tile);
  if (!words.keys)
    return (
      <CountTile
        label={words.title}
        value={answer.n}
        href={tileHref(tile)}
        countKey={tile}
        tone="attention"
        note={tileNote(tile, answer, now)}
      />
    );
  // Every part the tile knows, and any it does not know yet (a new enum value), so nothing counted is left out.
  const keys = [
    ...Object.keys(words.keys),
    ...Object.keys(answer.keys).filter((key) => !(key in words.keys!)),
  ];
  // What waits for a decision has a dozen kinds: only those that wait.
  const shown =
    tile === "approvals" || tile === "changes"
      ? keys.filter((key) => (answer.keys[key]?.n ?? 0) > 0)
      : keys;
  return shown.map((key) => {
    const { label, tone } = keyWords(tile, key);
    const value = answer.keys[key];
    return (
      <CountTile
        key={key}
        label={label}
        value={value?.n ?? 0}
        href={tileHref(tile, key)}
        countKey={`${tile}:${key}`}
        tone={tone}
        note={value ? tileNote(tile, value, now) : null}
      />
    );
  });
}

/**
 * One section of a home (P4-T10): the numbers of its tiles, each opening the
 * list of exactly those records, and the first rows of one list. One call to
 * the database, which answers only the tiles of the person's role; a section
 * without any is left out.
 */
export async function TileSection({
  ctx,
  id,
}: {
  ctx: HomeContext;
  id: SectionId;
}) {
  await requireMe();
  const words = sectionOf(id);
  const answer = await loadSection(
    words.tiles,
    words.list ? { tile: words.list, key: words.listKey } : undefined,
  );
  if (!answer) {
    if (words.onlyWhenSome) return null;
    return (
      <HomeSection id={id} title={words.title}>
        <NotLoaded what="These numbers" />
      </HomeSection>
    );
  }
  const answered = words.tiles.flatMap((tile) => {
    const numbers = answer.tiles[tile];
    return numbers ? [{ tile, numbers }] : [];
  });
  const total = answered.reduce((sum, { numbers }) => sum + numbers.n, 0);
  const parted = answered.filter(({ tile }) => wordsOf(tile).keys);
  const plain = answered.filter(({ tile }) => !wordsOf(tile).keys);
  if (answered.length === 0 || (total === 0 && words.onlyWhenSome)) return null;
  return (
    <HomeSection
      id={id}
      title={words.title}
      description={words.description}
      card={false}
    >
      {total === 0 ? (
        <p className="text-muted-foreground text-sm" data-empty={id}>
          {words.empty}
        </p>
      ) : (
        <>
          {plain.length > 0 ? (
            <TileRow label={words.title}>
              {plain.map(({ tile, numbers }) => (
                <Numbers
                  key={tile}
                  tile={tile}
                  answer={numbers}
                  now={ctx.now}
                />
              ))}
            </TileRow>
          ) : null}
          {parted.map(({ tile, numbers }) => (
            <div key={tile} className="flex flex-col gap-1.5">
              {/* A section of one tile already has its name. */}
              {answered.length > 1 ? (
                <h3 className="text-sm font-medium">{wordsOf(tile).title}</h3>
              ) : null}
              {numbers.n === 0 ? (
                <p className="text-muted-foreground text-sm">None.</p>
              ) : (
                <TileRow label={wordsOf(tile).title}>
                  <Numbers tile={tile} answer={numbers} now={ctx.now} />
                </TileRow>
              )}
            </div>
          ))}
        </>
      )}
      {words.list && answer.rows.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-sm font-medium">{words.listTitle}</h3>
          <RecordRows
            tile={words.list}
            rows={answer.rows}
            now={ctx.now}
            label={`${words.title}: ${words.listTitle?.toLowerCase()}`}
            showKey={!words.listKey}
          />
        </div>
      ) : null}
    </HomeSection>
  );
}
