import Link from "next/link";
import {
  type FieldSpec,
  RecordForm,
} from "@/app/(app)/sales/_components/RecordForm";
import { StatusChip } from "@/components/data/StatusChip";
import type { EnumValue } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { moveContract } from "../life-actions";
import {
  deliverablesText,
  eventText,
  type LifeContract,
  type LifeEvent,
  type Move,
  movesOf,
  stateText,
} from "../_lib/life";

const REASON: FieldSpec = {
  name: "reason",
  label: "Reason",
  type: "textarea",
  required: true,
  hint: "Whoever reads the contract reads it. No amounts, card or account numbers.",
};
const UNTIL: FieldSpec = {
  name: "day",
  label: "End date",
  type: "date",
  hint: "Empty means it keeps running.",
};
const FORMS: Record<
  Move,
  { words: string; submit: string; fields: FieldSpec[] }
> = {
  end: {
    words: "End contract",
    submit: "End the contract",
    fields: [
      {
        name: "day",
        label: "Last day",
        type: "date",
        required: true,
        hint: "With a later day it runs until that day is over. With today or an earlier day it ends at once.",
      },
      REASON,
      {
        name: "confirmed",
        label: "Only for a last day that has passed",
        type: "checks",
        options: [{ value: "yes", label: "Yes, end it from that day" }],
      },
    ],
  },
  keep: {
    words: "Take back the end of contract",
    submit: "Take the end back",
    fields: [UNTIL, REASON],
  },
  pause: {
    words: "Pause contract",
    submit: "Pause the contract",
    fields: [
      {
        name: "day",
        label: "Paused from",
        type: "date",
        required: true,
        hint: "Today or earlier.",
      },
      REASON,
    ],
  },
  resume: {
    words: "Resume contract",
    submit: "Resume the contract",
    fields: [
      {
        name: "day",
        label: "Runs again from",
        type: "date",
        required: true,
        hint: "Today or earlier, not before the pause.",
      },
      REASON,
    ],
  },
  reopen: {
    words: "Reopen contract",
    submit: "Reopen the contract",
    fields: [UNTIL, REASON],
  },
};

/**
 * Ending, pausing and reopening a brand's contracts, and what happened to them
 * (docs/02 F20). Whoever reads the contracts reads this; `canMove` is whoever
 * may change their status.
 */
export function ContractLife({
  slug,
  brandStatus,
  contracts,
  events,
  canMove,
  today,
  now,
}: {
  slug: string;
  brandStatus: EnumValue<"brand_status">;
  contracts: LifeContract[];
  events: LifeEvent[];
  canMove: boolean;
  /** Today in India, YYYY-MM-DD. */
  today: string;
  now: Date;
}) {
  if (contracts.length === 0) return null;
  return (
    <section
      aria-labelledby="contract-life"
      className="flex flex-col gap-3 text-sm"
      data-contract-life=""
    >
      <h3 id="contract-life" className="text-base font-semibold">
        Running, paused and ended contracts
      </h3>
      {canMove ? <Effects slug={slug} brandStatus={brandStatus} /> : null}
      {contracts.map((row) => {
        const name = row.number ?? "without a number";
        const lines = events.filter((event) => event.contract_id === row.id);
        return (
          <div
            key={row.id}
            data-life={row.id}
            data-status={row.status}
            className="flex min-w-0 flex-col gap-3 rounded-lg border p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-semibold break-words">Contract {name}</h4>
              <StatusChip enumName="contract_status" value={row.status} />
            </div>
            <p className="break-words">{stateText(row)}</p>
            {canMove
              ? movesOf(row, now.getTime()).map((move) => {
                  const form = FORMS[move];
                  const title = `${form.words} ${name}`;
                  return (
                    <RecordForm
                      key={move}
                      title={title}
                      openLabel={title}
                      fields={form.fields}
                      initial={
                        move === "pause" || move === "resume"
                          ? { day: today }
                          : {}
                      }
                      base={row.updated_at}
                      action={moveContract.bind(null, slug, row.id, move)}
                      submitLabel={form.submit}
                    />
                  );
                })
              : null}
            {lines.length > 0 ? (
              <ul
                aria-label={`History of contract ${name}`}
                className="text-muted-foreground flex flex-col gap-1"
              >
                {lines.map((event) => (
                  <li key={`${event.at} ${event.what}`} className="break-words">
                    {eventText(event)}.
                    {event.reason ? ` Reason: ${event.reason}` : ""} (
                    {event.who}, {formatDateTime(event.at, { now })})
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

function Effects({
  slug,
  brandStatus,
}: {
  slug: string;
  brandStatus: EnumValue<"brand_status">;
}) {
  return (
    <div className="grid max-w-4xl gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-1">
        <p className="font-medium">When a contract ends</p>
        <ul className="flex list-disc flex-col gap-1 pl-5">
          <li>
            The invoice for the month of the last day is still asked for,
            whatever the client&apos;s own status is, unless the contract was
            paused. After that month none is. Invoices that are added, sent or
            paid stay as they are.
          </li>
          <li>
            Its monthly fees count on the home until the last day. Its services
            stop with it. No renewal is asked for once an end is planned.
            Another end date typed on a form takes a planned end back.
          </li>
          <li>
            Team Leads and heads who open this client only because of its
            services can no longer open it.
          </li>
          <li>{deliverablesText(brandStatus)}</li>
          <li>
            What the client signed before the panel, loaded from a file with
            this contract, ends on the contract&apos;s last day.
          </li>
          <li>
            The client&apos;s own status does not change. That is a decision of
            its own:{" "}
            <Link
              href={`/brands/${encodeURIComponent(slug)}?tab=overview#brand-about`}
              className="text-link underline underline-offset-4"
            >
              edit the brand to change its status
            </Link>
            .
          </li>
          <li>
            Ended by mistake, it can be reopened for 7 days. Later a new
            contract is needed.
          </li>
        </ul>
      </div>
      <div className="flex flex-col gap-1">
        <p className="font-medium">While a contract is paused</p>
        <ul className="flex list-disc flex-col gap-1 pl-5">
          <li>
            No invoice is asked for, also not this month&apos;s when it was not
            sent yet. Its monthly fees do not count on the home, and no renewal
            is asked for.
          </li>
          <li>
            Everyone who opens the client still does. Deliverables and client
            reports go on: they follow the signed SOW and the client&apos;s own
            status, not the pause. Only what the client signed before the panel,
            loaded from a file with this contract, rests meanwhile.
          </li>
          <li>
            When it is resumed, this month&apos;s invoice is asked for again, at
            once when its day has passed.
          </li>
        </ul>
      </div>
      <p className="text-muted-foreground md:col-span-2">
        Nobody is sent a message. Tell Finance and the Account Manager yourself;
        they see it here.
      </p>
    </div>
  );
}
