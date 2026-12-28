import Link from "next/link";
import {
  AccessRequestList,
  type AccessRequestRow,
} from "@/components/access/AccessRequestList";
import { Cols } from "@/components/data/Cols";
import { Card, Section } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { buttonVariants } from "@/components/ui/button";
import { SaidArea } from "@/components/forms/SaidArea";
import type { EnumValue } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { AskForBrand } from "./AskForBrand";

const ALL = (
  <Link
    href="/access-requests"
    className={buttonVariants({ variant: "outline", size: "sm" })}
  >
    All access requests
  </Link>
);

/** An employee's own requests shown beside the form; the rest is on their page. */
const OWN_SHOWN = 5;

/**
 * Access to brands (P:783, docs/02 F17): the requests that wait for this
 * person, decided here with the length of access as on /access-requests, and
 * for an employee the way to ask. A brand one cannot open is never named, so
 * nobody chooses from a list (P1-T10 N3).
 */
export function AccessBlocks({
  rows,
  asks,
}: {
  /** Of brands only. null: could not be read. */
  rows: AccessRequestRow[] | null;
  /** Offers the form. */
  asks: boolean;
}) {
  // As AccessRequestList sorts them: it shows only these under "decide".
  const waiting = (rows ?? []).filter(
    (row) =>
      !row.mine &&
      row.status === "pending" &&
      (row.can_decide || row.routed_to_me),
  );
  const mine = (rows ?? []).filter((row) => row.mine);
  return (
    <>
      <SaidArea place="brands-access">
        {waiting.length > 0 ? (
          <Section
            id="access-waiting"
            title="Access requests waiting for you"
            card={false}
            action={ALL}
          >
            <AccessRequestList rows={waiting} section="decide" />
          </Section>
        ) : null}
      </SaidArea>
      {rows === null ? (
        <p role="alert" className="text-sm">
          The access requests could not be loaded. Try again in a moment.
        </p>
      ) : null}
      {asks ? (
        <Section
          id="access-ask"
          title="Request access to a brand"
          card={false}
          action={ALL}
        >
          <Cols
            main={
              <Card>
                <AskForBrand />
              </Card>
            }
            side={
              <Card>
                {rows === null ? (
                  <p className="text-muted-foreground text-[13px]">
                    Your requests could not be loaded.
                  </p>
                ) : mine.length === 0 ? (
                  <p className="text-muted-foreground text-[13px]">
                    You see only the brands you work on, or that are shared with
                    you. Ask here when you need another one.
                  </p>
                ) : (
                  <ul className="divide-y text-sm" aria-label="Your requests">
                    {mine.slice(0, OWN_SHOWN).map((row) => (
                      <li
                        key={row.id}
                        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"
                      >
                        <span className="min-w-0">
                          {row.scope_label ?? "A brand"}{" "}
                          <span className="text-muted-foreground text-[13px]">
                            {formatDate(row.created_at)}
                          </span>
                        </span>
                        <StatusChip
                          enumName="access_status"
                          value={
                            (row.shown_status === "expired"
                              ? "expired"
                              : row.status) as EnumValue<"access_status">
                          }
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            }
          />
        </Section>
      ) : null}
    </>
  );
}
