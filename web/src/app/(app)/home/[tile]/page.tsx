import { BackLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { loadRecords, RECORDS_PER_PAGE } from "@/components/home/data";
import { plural } from "@/components/home/model";
import { RecordRows } from "@/components/home/parts";
import {
  amountText,
  isTile,
  keyWords,
  readKey,
  tileHref,
  wordsOf,
} from "@/components/home/tiles";
import { PageName } from "@/components/layout/page-name";
import { requireMe } from "@/lib/auth/require-me";

type Params = Promise<{ tile: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const one = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  await requireMe();
  const { tile } = await params;
  return {
    title: `${isTile(tile) ? wordsOf(tile).title : "Home"} · Kiganto OS`,
  };
}

/**
 * /home/<number>?key=<part>: exactly the records a number of the home counted
 * (P4-T10, docs/02 "every number can be traced"). The same database rule
 * counts and lists, as the signed-in person; a number of another role opens
 * the no-access panel, by its address too.
 */
export default async function HomeRecordsPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  await requireMe();
  const { tile } = await params;
  if (!isTile(tile)) notFound();
  const query = await searchParams;
  const asked = one(query.key);
  const key = readKey(asked);
  if (asked && !key) notFound();
  // The database counts to a million; a higher number in the address is still "this far down".
  const from = Math.min(
    1_000_000,
    Math.max(0, Number.parseInt(one(query.from) ?? "0", 10) || 0),
  );
  const words = wordsOf(tile);
  const answer = await loadRecords(tile, key, from);
  const part = key ? keyWords(tile, key).label : null;
  const now = new Date();
  const more = from + RECORDS_PER_PAGE;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <BackLink
          href="/"
          className="text-link w-fit text-sm underline underline-offset-4"
        >
          Back to home
        </BackLink>
        <PageName name={words.title} />
        <h1 className="text-2xl font-semibold">
          {words.title}
          {part ? `: ${part}` : ""}
        </h1>
        <p className="text-muted-foreground max-w-3xl text-sm">
          {words.counts}
        </p>
      </div>
      {answer === null ? (
        <ErrorState title="These records could not be loaded" />
      ) : answer === "none" ? (
        <NoAccess>
          This number is not part of your home. Your role does not count these
          records.
        </NoAccess>
      ) : answer.total === 0 ? (
        <EmptyState title="Nothing is counted here now">
          The number on your home is 0, or it changed since you opened it.
        </EmptyState>
      ) : (
        <>
          <p className="text-sm" data-total={answer.total}>
            {plural(answer.total, "record")}
            {answer.total > RECORDS_PER_PAGE && answer.rows.length > 0
              ? `, ${from + 1} to ${from + answer.rows.length} shown`
              : ""}
            {words.amount === "inr" && answer.amount !== null
              ? `. ${amountText(answer.amount, "inr")} in all${answer.missing > 0 ? `, without the ${answer.missing} that have no amount` : ""}`
              : ""}
            .
          </p>
          {answer.rows.length === 0 ? (
            <p className="text-sm">There are no records this far down.</p>
          ) : (
            <RecordRows
              tile={tile}
              rows={answer.rows}
              now={now}
              label={part ? `${words.title}: ${part}` : words.title}
              showKey={!key || !answer.rows.every((row) => row.key === key)}
            />
          )}
          {from > 0 || more < answer.total ? (
            <nav aria-label="More records" className="flex gap-4 text-sm">
              {from > 0 ? (
                <Link
                  href={tileHref(
                    tile,
                    key,
                    Math.max(0, from - RECORDS_PER_PAGE),
                  )}
                  className="text-link underline underline-offset-4"
                >
                  Earlier records
                </Link>
              ) : null}
              {more < answer.total ? (
                <Link
                  href={tileHref(tile, key, more)}
                  className="text-link underline underline-offset-4"
                >
                  More records
                </Link>
              ) : null}
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
