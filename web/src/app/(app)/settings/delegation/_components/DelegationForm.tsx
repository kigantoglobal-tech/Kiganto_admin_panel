"use client";

import { UserCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { createDelegation } from "@/components/access/actions";
import { Button } from "@/components/ui/button";
import { answerOr, asMessage } from "@/lib/keep-typed";

export interface PersonOption {
  id: string;
  name: string;
}

export const COVERS = [
  {
    value: "approvals",
    label: "Approvals",
    hint: "Access requests, submitted work and decisions. For these dates they can also see and decide what the person away can see in their team",
  },
  {
    value: "remarks",
    label: "Remarks",
    hint: "Remarks assigned to them, mentions and replies",
  },
  {
    value: "alerts",
    label: "Alerts",
    hint: "Alerts the person away owns. Their cover can acknowledge and resolve them, but cannot act on an alert once it has escalated",
  },
] as const;

type Cover = (typeof COVERS)[number]["value"];

/** Covers that only the person away, the Founder or the Business Head may hand over. */
export const OWNER_ONLY: readonly Cover[] = ["approvals", "alerts"];

/** What is sent: remarks only when the writer may not hand over the rest. */
export function coversToSend(covers: Cover[], remarksOnly: boolean): Cover[] {
  return remarksOnly ? covers.filter((c) => !OWNER_ONLY.includes(c)) : covers;
}

/** The longest cover the database allows. */
export const MAX_DAYS = 90;

/** Days from `from` to `to`, both "YYYY-MM-DD", counting both ends. */
export function spanDays(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000) + 1;
}

/** What is wrong with the form, in the database's words, or null. */
export function formProblem(input: {
  fromId: string;
  toId: string;
  startsOn: string;
  endsOn: string;
  covers: Cover[];
  today: string;
}): string | null {
  if (!input.toId) return "Pick who covers.";
  if (input.fromId === input.toId)
    return "A delegation goes from one person to another.";
  if (!input.startsOn || !input.endsOn) return "Pick the first and last day.";
  if (input.endsOn < input.startsOn)
    return "The last day comes on or after the first day.";
  if (input.endsOn < input.today) return "The last day has already passed.";
  if (spanDays(input.startsOn, input.endsOn) > MAX_DAYS)
    return "A delegation covers at most 90 days.";
  if (input.covers.length === 0) return "Pick what moves to the delegate.";
  return null;
}

/**
 * Set up cover (F17). Everyone may delegate their own work to a colleague;
 * HR, the Founder and the Business Head may also set it up for someone else
 * (HR never naming themself as the cover). Approvals and alerts are handed
 * over only by the person away, the Founder or the Business Head (security
 * H-1, M-2): for anyone else's cover HR sets remarks only. The form only
 * helps: the delegations policies and guard decide, and their refusal is
 * shown as it is.
 */
export function DelegationForm({
  me,
  forOthers,
  noSelfCover,
  fullCoverForOthers = false,
  people,
  today,
}: {
  me: PersonOption;
  forOthers: boolean;
  noSelfCover: boolean;
  /** The Founder and the Business Head: any cover for anyone. */
  fullCoverForOthers?: boolean;
  people: PersonOption[];
  today: string;
}) {
  const router = useRouter();
  const ids = {
    from: useId(),
    to: useId(),
    starts: useId(),
    ends: useId(),
    covers: useId(),
  };
  const [fromId, setFromId] = useState(forOthers ? "" : me.id);
  const [toId, setToId] = useState("");
  const [startsOn, setStartsOn] = useState(today);
  const [endsOn, setEndsOn] = useState(today);
  const [covers, setCovers] = useState<Cover[]>([
    "approvals",
    "remarks",
    "alerts",
  ]);
  const [message, setMessage] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [busy, startTransition] = useTransition();

  const away = fromId || me.id;
  const remarksOnly = away !== me.id && !fullCoverForOthers;
  const sending = coversToSend(covers, remarksOnly);
  const delegates = people.filter(
    (p) => p.id !== away && !(noSelfCover && p.id === me.id),
  );

  return (
    <form
      aria-label="Set up cover"
      noValidate
      className="bg-card flex max-w-2xl flex-col gap-4 rounded-xl border p-4 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        const problem = formProblem({
          fromId: away,
          toId,
          startsOn,
          endsOn,
          covers: sending,
          today,
        });
        if (problem) {
          setMessage({ tone: "error", text: problem });
          return;
        }
        startTransition(async () => {
          const result = await answerOr(
            createDelegation({
              fromPersonId: away,
              toPersonId: toId,
              startsOn,
              endsOn,
              covers: sending,
            }),
            asMessage,
          );
          if (result.ok) {
            setToId("");
            setMessage({ tone: "ok", text: "Cover set up." });
            router.refresh();
          } else {
            setMessage({ tone: "error", text: result.message });
          }
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {forOthers ? (
          <label htmlFor={ids.from} className="flex flex-col gap-1">
            <span className="font-medium">Person away</span>
            <select
              id={ids.from}
              value={fromId}
              onChange={(event) => setFromId(event.target.value)}
              className="bg-background h-9 rounded-lg border px-2"
            >
              <option value="">Me ({me.name})</option>
              {people
                .filter((p) => p.id !== me.id)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
        ) : (
          <p className="flex flex-col gap-1">
            <span className="font-medium">Person away</span>
            <span>Me ({me.name})</span>
          </p>
        )}
        <label htmlFor={ids.to} className="flex flex-col gap-1">
          <span className="font-medium">Who covers</span>
          <select
            id={ids.to}
            value={toId}
            required
            onChange={(event) => setToId(event.target.value)}
            className="bg-background h-9 rounded-lg border px-2"
          >
            <option value="">Pick a colleague</option>
            {delegates.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor={ids.starts} className="flex flex-col gap-1">
          <span className="font-medium">First day</span>
          <input
            id={ids.starts}
            type="date"
            value={startsOn}
            min={today}
            required
            onChange={(event) => setStartsOn(event.target.value)}
            className="bg-background h-9 rounded-lg border px-2"
          />
        </label>
        <label htmlFor={ids.ends} className="flex flex-col gap-1">
          <span className="font-medium">Last day</span>
          <input
            id={ids.ends}
            type="date"
            value={endsOn}
            min={startsOn || today}
            required
            onChange={(event) => setEndsOn(event.target.value)}
            className="bg-background h-9 rounded-lg border px-2"
          />
        </label>
      </div>
      <fieldset className="flex flex-col gap-2" aria-describedby={ids.covers}>
        <legend className="font-medium">What moves to them</legend>
        <p id={ids.covers} className="text-muted-foreground text-xs">
          {remarksOnly
            ? "Up to 90 days. Only the person away, the Founder or the Business Head can hand over approvals or alerts, so this cover moves remarks."
            : "Up to 90 days. The person away keeps getting everything too."}
        </p>
        {COVERS.map((cover) => (
          <label key={cover.value} className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5 size-4"
              disabled={remarksOnly && OWNER_ONLY.includes(cover.value)}
              checked={sending.includes(cover.value)}
              onChange={(event) =>
                setCovers((now) =>
                  event.target.checked
                    ? [...now, cover.value]
                    : now.filter((c) => c !== cover.value),
                )
              }
            />
            <span>
              <span className="font-medium">{cover.label}</span>
              <span className="text-muted-foreground block text-xs">
                {cover.hint}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <div>
        <Button type="submit" disabled={busy}>
          <UserCheck aria-hidden="true" />
          Set up cover
        </Button>
      </div>
      <p
        role="status"
        aria-live="polite"
        className={
          message?.tone === "error"
            ? "text-status-critical"
            : "text-muted-foreground"
        }
      >
        {message?.text ?? ""}
      </p>
    </form>
  );
}
