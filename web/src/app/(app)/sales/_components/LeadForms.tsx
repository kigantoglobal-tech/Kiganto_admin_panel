"use client";

import {
  createContext,
  type ReactNode,
  startTransition,
  useContext,
  useEffect,
  useRef,
} from "react";
import { answerOr, asError } from "@/lib/keep-typed";
import { useKeptNotice } from "@/lib/kept-notice";
import { FilledNotice, useFilled } from "../../brands/_components/Filled";
import type { Option } from "../_lib/data";
import type { Saved, Values } from "../_lib/errors";
import type { DealRef } from "../actions";
import {
  assignLead,
  closeMetaLeads,
  disqualifyLead,
  markDuplicate,
} from "../lead-actions";
import { ActionButton } from "./ActionButton";
import { RecordForm } from "./RecordForm";

const Notice = createContext<((text: string) => void) | null>(null);
/** Says it above the list; null outside of one. */
export const useNotice = () => useContext(Notice);

/**
 * Says what was done with a lead. An assigned lead leaves the queue and takes
 * its forms along, so this is said, and gets the keyboard focus, above the list.
 */
export function LeadNotices({
  place: name = "leads",
  children,
}: {
  /** Which list says it, when a page has several. */
  place?: string;
  children: ReactNode;
}) {
  const [notice, say] = useKeptNotice(name);
  const place = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (notice.text) place.current?.focus();
  }, [notice]);
  return (
    <Notice value={say}>
      <p
        ref={place}
        role="status"
        tabIndex={-1}
        data-lead-notice={name}
        className={notice.text ? "text-status-ok text-sm" : "sr-only"}
      >
        {notice.text}
      </p>
      {children}
    </Notice>
  );
}

/** "I added them by hand": the count and time are the ones on the page, so nothing unseen is closed. */
export function MetaAdded({
  count,
  newest,
}: {
  count: number;
  newest: string;
}) {
  const say = useContext(Notice);
  return (
    <ActionButton
      label="They are all added"
      name="They are all added: stop listing these leads from Meta"
      action={async () => {
        const result = await answerOr(
          closeMetaLeads(count, newest),
          asError,
          "harmless",
        );
        // The button goes with the line above it.
        if (result.ok && result.message) say?.(result.message);
        return result;
      }}
    />
  );
}

type LeadAction = (
  ref: DealRef,
  values: Values,
  seen: string | null,
) => Promise<Saved>;

/**
 * The decisions about a lead. They share one row, so its version is what
 * routing decides (leadVersion), kept from the moment the fields were filled:
 * an old form never overwrites somebody else's decision.
 */
export function LeadForms({
  dealRef,
  version,
  owners,
  suggested,
  routes,
}: {
  dealRef: DealRef;
  version: string;
  /** Null leaves the owner to the details form (the deal page). */
  owners: Option[] | null;
  /** The code of the most likely duplicate, or empty. */
  suggested: string;
  /** Assigns and marks duplicates; without it only disqualifying is left. */
  routes: boolean;
}) {
  const say = useContext(Notice);
  const filled = useFilled({ version, suggested }, "version");
  const bind =
    (action: LeadAction) =>
    async (values: Values): Promise<Saved> => {
      const result = await answerOr(
        action(dealRef, values, filled.start.version),
        asError,
        "harmless",
      );
      if (result.ok) {
        const { base, message } = result;
        if (base) startTransition(() => filled.stored({ version: base }));
        if (message) say?.(message);
      }
      return result;
    };
  const { code } = dealRef;
  return (
    <div key={filled.round} className="flex flex-col gap-3">
      {routes && owners ? (
        <RecordForm
          title={`Assign ${code}`}
          fields={[
            {
              name: "owner_id",
              label: "Lead owner",
              type: "select",
              required: true,
              options: [{ value: "", label: "Choose who gets it" }, ...owners],
            },
          ]}
          action={bind(assignLead)}
          submitLabel="Assign"
        />
      ) : null}
      <div className="flex flex-wrap items-start gap-2">
        {routes ? (
          <RecordForm
            title={`Mark ${code} as a duplicate`}
            openLabel="Mark as duplicate"
            fields={[
              {
                name: "code",
                label: "The deal it repeats",
                required: true,
                hint: "Both deals are kept as they are. This one leaves the queue and the open deals.",
              },
            ]}
            initial={{ code: filled.start.suggested }}
            action={bind(markDuplicate)}
            submitLabel="Save the mark"
          />
        ) : null}
        <RecordForm
          title={`Disqualify ${code}`}
          openLabel="Disqualify"
          fields={[
            {
              name: "reason",
              label: "Reason",
              type: "textarea",
              required: true,
              hint: "The lead is closed as lost with this reason.",
            },
          ]}
          action={bind(disqualifyLead)}
          submitLabel="Disqualify the lead"
        />
      </div>
      <FilledNotice filled={filled} state={{}} />
    </div>
  );
}
