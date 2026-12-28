import { requireMe } from "@/lib/auth/require-me";
import { daysWaiting, type HomeContext } from "./model";
import {
  CountTile,
  HomeSection,
  NotLoaded,
  RecordRows,
  TileRow,
} from "./parts";
import { loadSection, type TileAnswer, type TileNumbers } from "./data";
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

/** The parts of a tile that are not 0, in order; one it does not know yet (a new enum value) too, so nothing counted is left out. */
export function partsOf(
  tile: TileId,
  answer: TileAnswer,
): { key: string; value: TileNumbers }[] {
  const known = Object.keys(wordsOf(tile).keys ?? {});
  return [
    ...known,
    ...Object.keys(answer.keys).filter((key) => !known.includes(key)),
  ].flatMap((key) => {
    const value = answer.keys[key];
    return value && value.n > 0 ? [{ key, value }] : [];
  });
}

/**
 * A section that stands in full (P4-T10): what waits for the person's
 * decision, a number for each kind, and the first records. Every other
 * section is a line of MoreForYou. One call to the database, which answers
 * only the numbers of the person's role; without any it is left out.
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
  const [tile] = words.tiles;
  const answer = await loadSection([tile], { tile });
  if (!answer)
    return words.onlyWhenSome ? null : (
      <HomeSection id={id} title={words.title}>
        <NotLoaded what="These numbers" />
      </HomeSection>
    );
  const numbers = answer.tiles[tile];
  if (!numbers || (numbers.n === 0 && words.onlyWhenSome)) return null;
  if (numbers.n === 0)
    return (
      <HomeSection id={id} title={words.title}>
        <p className="text-muted-foreground text-[13px]" data-empty={id}>
          {words.empty}
        </p>
      </HomeSection>
    );
  return (
    <HomeSection
      id={id}
      title={words.title}
      description={words.description}
      card={false}
    >
      <TileRow label={words.title}>
        {partsOf(tile, numbers).map(({ key, value }) => {
          const { label, tone } = keyWords(tile, key);
          return (
            <CountTile
              key={key}
              label={label}
              value={value.n}
              href={tileHref(tile, key)}
              countKey={`${tile}:${key}`}
              tone={tone}
              note={tileNote(tile, value, ctx.now)}
            />
          );
        })}
      </TileRow>
      {answer.rows.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-sm font-medium">{words.listTitle}</h3>
          <RecordRows
            tile={tile}
            rows={answer.rows}
            now={ctx.now}
            label={`${words.title}: ${words.listTitle?.toLowerCase()}`}
          />
        </div>
      ) : null}
    </HomeSection>
  );
}
