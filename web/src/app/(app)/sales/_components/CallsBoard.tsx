import { pillClass } from "@/components/data/pill";
import Link from "next/link";
import { Chip } from "@/components/data/Chip";
import { ErrorState } from "@/components/data/ErrorState";
import { Table, Td, Th } from "@/components/data/Table";
import { dayWords } from "@/components/home/model";
import { enumLabel } from "@/lib/enums";
import { formatTime } from "@/lib/format";
import type { CallWindow, loadPlannedCalls } from "../_lib/data";
import { claimCall } from "../actions";
import { ActionButton } from "./ActionButton";
import { dealHref, personText } from "./Pipeline";

const WINDOWS: readonly { id: CallWindow; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "tomorrow", label: "Tomorrow" },
  { id: "week", label: "Next 7 days" },
];

interface CallsProps {
  load: Awaited<ReturnType<typeof loadPlannedCalls>>;
  canClaim: boolean;
  now: Date;
}

/** Planned calls and who has them (docs/02 F3). Whoever takes a call claims it here. */
export function CallsBoard({
  which,
  hrefFor,
  ...calls
}: CallsProps & {
  which: CallWindow;
  hrefFor: (which: CallWindow) => string;
}) {
  return (
    <section aria-labelledby="calls-board" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="calls-board" className="text-base font-semibold">
          Calls
        </h2>
        <nav aria-label="Call dates" className="flex flex-wrap gap-2">
          {WINDOWS.map((item) => (
            <Link
              key={item.id}
              href={hrefFor(item.id)}
              aria-current={item.id === which ? "page" : undefined}
              className={pillClass(item.id === which)}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
      <CallsTable {...calls} />
    </section>
  );
}

/** The calls alone, without a choice of days: also on the home. */
export function CallsTable({ load, canClaim, now }: CallsProps) {
  if (load === null)
    return (
      <ErrorState description="The calls could not be loaded. Try again in a moment." />
    );
  return (
    <>
      {load.cut ? (
        <p role="status" className="text-status-attention text-sm">
          There are more calls than this list shows. The earliest ones are left
          out: record the old calls on their deals.
        </p>
      ) : null}
      {load.calls.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No planned calls here. Plan a call from its deal.
        </p>
      ) : (
        <Table label="Planned calls" stack>
          <thead>
            <tr>
              {["When (IST)", "Call", "Client", "Taken by", "Services"].map(
                (head) => (
                  <Th key={head}>{head}</Th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {load.calls.map((call) => {
              const { deal } = call;
              const past = Date.parse(call.scheduled_at) < now.getTime();
              const kind = enumLabel("call_kind", call.kind);
              return (
                <tr key={call.id} data-call={call.id}>
                  <Td l="When (IST)">
                    {dayWords(call.scheduled_at, now)},{" "}
                    {formatTime(call.scheduled_at)}
                    {past ? (
                      <span className="text-status-critical">
                        {" "}
                        · not recorded yet
                      </span>
                    ) : null}
                  </Td>
                  <Td l="Call">
                    <Chip tone="info">{kind}</Chip>
                  </Td>
                  <Td l="Client">
                    {deal ? (
                      <Link
                        href={dealHref(deal.code)}
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        {deal.company_name}
                      </Link>
                    ) : (
                      "A deal you cannot see"
                    )}
                    {deal?.owner_id ? (
                      <div className="text-muted-foreground text-[13px]">
                        Lead owner{" "}
                        {personText(deal.owner_id, load.names, "not named")}
                      </div>
                    ) : null}
                  </Td>
                  <Td l="Taken by">
                    {call.owner_id === null && canClaim && deal ? (
                      <span className="flex">
                        {" "}
                        <ActionButton
                          variant="default"
                          label={`I'll take this ${kind}`}
                          name={`I'll take this ${kind}: ${deal.company_name}`}
                          action={claimCall.bind(
                            null,
                            { id: deal.id, code: deal.code },
                            call.id,
                          )}
                        />
                      </span>
                    ) : (
                      <span
                        className={
                          call.owner_id === null
                            ? "text-status-critical"
                            : undefined
                        }
                      >
                        {personText(call.owner_id, load.names, "Unclaimed")}
                      </span>
                    )}
                  </Td>
                  <Td l="Services">
                    <span className="text-muted-foreground text-[13px]">
                      {(deal?.services_interested ?? [])
                        .map((code) => load.services?.[code] ?? code)
                        .join(", ") || (deal ? "None chosen yet" : "Not shown")}
                    </span>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </>
  );
}
