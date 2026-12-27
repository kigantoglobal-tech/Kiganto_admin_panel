import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { enumLabel } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CallWindow, loadPlannedCalls } from "../_lib/data";
import { claimCall } from "../actions";
import { ActionButton } from "./ActionButton";
import { dealHref, personText } from "./Pipeline";

const WINDOWS: readonly { id: CallWindow; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "tomorrow", label: "Tomorrow" },
  { id: "week", label: "Next 7 days" },
];

/** Planned calls and who has them (docs/02 F3). Whoever takes a call claims it here. */
export function CallsBoard({
  load,
  which,
  hrefFor,
  canClaim,
  now,
}: {
  load: Awaited<ReturnType<typeof loadPlannedCalls>>;
  which: CallWindow;
  hrefFor: (which: CallWindow) => string;
  canClaim: boolean;
  now: Date;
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
              className={cn(
                "h-8 rounded-full border px-3 text-sm leading-8",
                item.id === which
                  ? "bg-selected text-link border-transparent font-medium"
                  : "hover:bg-muted",
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
      {load?.cut ? (
        <p role="status" className="text-status-attention text-sm">
          There are more calls than this list shows. The earliest ones are left
          out: record the old calls on their deals.
        </p>
      ) : null}
      {load === null ? (
        <ErrorState description="The calls could not be loaded. Try again in a moment." />
      ) : load.calls.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No planned calls here. Plan a call from its deal.
        </p>
      ) : (
        <ScrollRegion label="Planned calls" className="rounded-xl border">
          <table className="w-full text-[13px]" aria-label="Planned calls">
            <thead className="bg-muted/40 text-muted-foreground text-left">
              <tr>
                {["When (IST)", "Call", "Client", "Taken by"].map((head) => (
                  <th key={head} scope="col" className="px-3 py-2 font-medium">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {load.calls.map((call) => {
                const past = Date.parse(call.scheduled_at) < now.getTime();
                const kind = enumLabel("call_kind", call.kind);
                return (
                  <tr key={call.id} data-call={call.id} className="border-t">
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      {formatDateTime(call.scheduled_at, { now })}
                      {past ? (
                        <span className="text-status-critical">
                          {" "}
                          · not recorded yet
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-1.5">{kind}</td>
                    <td className="px-3 py-1.5">
                      {call.deal ? (
                        <Link
                          href={dealHref(call.deal.code)}
                          className="text-link underline-offset-4 hover:underline"
                        >
                          {call.deal.company_name}
                        </Link>
                      ) : (
                        "A deal you cannot see"
                      )}
                    </td>
                    <td className="px-3 py-1.5">
                      {call.owner_id === null && canClaim && call.deal ? (
                        <ActionButton
                          label="Take this call"
                          name={`Take this call: ${kind} with ${call.deal.company_name}`}
                          action={claimCall.bind(
                            null,
                            { id: call.deal.id, code: call.deal.code },
                            call.id,
                          )}
                        />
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
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </section>
  );
}
