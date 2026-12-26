"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { Button } from "@/components/ui/button";
import { roleLabel } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { handOver } from "../actions";
import {
  assign,
  countText,
  type HandoverSection,
  keyOf,
  type KindResult,
  type Move,
  movesOf,
  type Plan,
  planText,
  type Receiver,
  sentence,
  SHOWN_LIMIT,
  stop,
} from "../_lib/model";
import { FIRST_PART, howFar, inParts, movableOf } from "../_lib/parts";

/**
 * Everything one person holds, by kind (docs/02 F24). Tick records, choose
 * who takes them, check, then hand over. Only what was checked is handed
 * over: any change to the plan asks for a new check. The database runs the
 * same rules both times and answers for each record.
 */
export function HandoverBoard({
  person,
  sections,
  receivers,
}: {
  person: { id: string; name: string };
  sections: HandoverSection[];
  receivers: Receiver[];
}) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [plan, setPlan] = useState<Plan>({});
  const [receiverId, setReceiverId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState<{
    kinds: KindResult[];
    check: boolean;
    stopped: boolean;
    moves: string;
  } | null>(null);
  const [progress, setProgress] = useState("");
  // Not a transition: that would hold back the progress until the end.
  const [busy, setBusy] = useState(false);
  const result = useRef<HTMLHeadingElement>(null);

  const moves = movesOf(plan, sections);
  const movesKey = JSON.stringify(moves);
  const checked = answer?.check === true && answer.moves === movesKey;
  const canGo =
    checked && answer.kinds.some((k) => k.moved > 0) && moves.length > 0;
  const movable = sections.filter((s) => s.how !== "follow");
  const everything = movable.flatMap((s) =>
    s.records.map((r) => keyOf(s.kind, r.id)),
  );
  const word = (kind: string) => sections.find((s) => s.kind === kind);
  // A reason stays while the record still goes to the same person.
  const asked = new Map(
    ((answer ? JSON.parse(answer.moves) : []) as Move[]).map((m) => [
      keyOf(m.kind, m.id),
      m.to,
    ]),
  );
  const problems = new Map(
    (answer?.kinds ?? []).flatMap((k) =>
      k.problems
        .map((p) => [keyOf(k.kind, p.id), p.why] as const)
        .filter(([key]) => plan[key] && plan[key].to === asked.get(key)),
    ),
  );
  const chosen = receivers.find((r) => r.id === receiverId);

  function tick(keys: readonly string[], on: boolean) {
    const next = new Set(ticked);
    for (const key of keys)
      if (on) next.add(key);
      else next.delete(key);
    setTicked(next);
  }

  function give() {
    const receiver = receivers.find((r) => r.id === receiverId) ?? null;
    const done = assign(plan, ticked, sections, receiver);
    const left = done.left.flatMap(({ kind, count }) => {
      const s = word(kind);
      return s ? [countText(count, s)] : [];
    });
    setPlan(done.plan);
    setTicked(new Set());
    setError("");
    setNote(
      ticked.size === 0
        ? "Tick what to hand over first."
        : (done.set > 0 ? `${done.set} set. ` : "") +
            (left.length > 0
              ? receiver
                ? `Not set, because ${receiver.name} is ${roleLabel(receiver.role)}: ${left.join(", ")}.`
                : `Choose who takes: ${left.join(", ")}.`
              : ""),
    );
  }

  function keep(key: string) {
    setPlan((was) =>
      Object.fromEntries(Object.entries(was).filter(([k]) => k !== key)),
    );
    setNote("");
  }

  async function run(check: boolean) {
    setError("");
    setNote("");
    // Only what the check found able to move: a kind with a problem stays.
    const sent = check ? moves : movableOf(moves, answer?.kinds ?? []);
    setBusy(true);
    const next = await inParts(
      sent,
      check,
      ({ moves: part, before, last }) =>
        handOver({ person: person.id, moves: part, check, before, last }),
      (done, total) =>
        setProgress(
          total > FIRST_PART
            ? `${check ? "Checked" : "Handed over"} ${done} of ${total}`
            : "",
        ),
    );
    setProgress("");
    setBusy(false);
    if (!check) {
      const gone = new Set(next.done.map((m) => keyOf(m.kind, m.id)));
      setPlan((was) =>
        Object.fromEntries(
          Object.entries(was).filter(([key]) => !gone.has(key)),
        ),
      );
    }
    if (next.error)
      setError(
        check
          ? `${next.error} Nothing was moved.`
          : `${next.error} ${howFar(next.done, sent.length, sections)}`,
      );
    if (next.error && check) return setAnswer(null);
    setAnswer({
      kinds: next.error
        ? next.kinds.filter((k) => k.problems.length > 0)
        : next.kinds,
      check,
      stopped: next.error !== undefined,
      moves: JSON.stringify(sent),
    });
    if (next.error) return;
    // The answer replaces what was pressed; focus goes to it.
    setTimeout(() => result.current?.focus(), 0);
  }

  const goes = (move: Move) =>
    move.to
      ? `Goes to ${receivers.find((r) => r.id === move.to)?.name ?? "someone else"}`
      : move.kind === "interview"
        ? "Will be called off"
        : "Will end";

  return (
    <div className="flex flex-col gap-5">
      {movable.some((s) => s.records.length > 0) ? (
        <section
          aria-labelledby="handover-plan"
          className="bg-card flex flex-col gap-4 rounded-xl border p-4"
        >
          <h2 id="handover-plan" className="text-base font-semibold">
            Hand over
          </h2>
          <p className="text-muted-foreground max-w-prose text-sm">
            Tick things in the lists below, choose who takes them and press Set.
            Do it again for another person. Then check, and hand over.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex w-full min-w-0 flex-col gap-1 text-sm font-medium sm:w-72">
              Give the ticked ones to
              <select
                value={receiverId}
                onChange={(e) => setReceiverId(e.target.value)}
                className={`${INPUT} w-full font-normal`}
              >
                <option value="">Choose a person</option>
                {receivers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {`${r.name} (${roleLabel(r.role)}${r.awayUntil ? `, on leave until ${formatDate(r.awayUntil)}` : ""})`}
                  </option>
                ))}
              </select>
            </label>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={give}
            >
              {`Set (${ticked.size} ticked)`}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => tick(everything, ticked.size < everything.length)}
            >
              {ticked.size < everything.length
                ? "Tick everything"
                : "Untick everything"}
            </Button>
          </div>
          {chosen?.awayUntil ? (
            <p className="text-sm">
              {`${chosen.name} is on leave until ${formatDate(chosen.awayUntil)}, so this would wait until then.`}
            </p>
          ) : null}
          <p role="status" className="text-sm empty:hidden">
            {progress || note}
          </p>

          {moves.length > 0 ? (
            <div className="flex flex-col gap-3 border-t pt-4">
              <ul aria-label="The plan" className="flex flex-col gap-1 text-sm">
                {planText(moves, sections, receivers).map((line) => (
                  <li key={line.who} className="break-words">
                    <span className="font-medium">{line.who}</span>: {line.what}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  variant={checked ? "outline" : "default"}
                  disabled={busy}
                  onClick={() => run(true)}
                >
                  {busy ? "Working" : "Check"}
                </Button>
                <Button
                  type="button"
                  variant={checked ? "default" : "outline"}
                  disabled={busy || !canGo}
                  onClick={() => run(false)}
                >
                  Hand over
                </Button>
              </div>
              {!checked ? (
                <p className="text-muted-foreground text-xs">
                  Check first. Nothing moves until you press Hand over.
                </p>
              ) : null}
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="text-status-critical text-sm">
              {error}
            </p>
          ) : null}
          {answer ? (
            <Answer
              answer={answer}
              word={word}
              headingRef={result}
              old={answer.check && !checked}
            />
          ) : null}
        </section>
      ) : null}

      {sections.map((section) => (
        <Section
          key={section.kind}
          section={section}
          ticked={ticked}
          tick={tick}
          plan={plan}
          goes={goes}
          keep={keep}
          problems={problems}
          busy={busy}
        />
      ))}
    </div>
  );
}

function Answer({
  answer,
  word,
  headingRef,
  old,
}: {
  answer: { kinds: KindResult[]; check: boolean; stopped: boolean };
  word: (kind: string) => HandoverSection | undefined;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  old: boolean;
}) {
  if (old || answer.kinds.length === 0) return null;
  const line = (k: KindResult) => {
    const s = word(k.kind) ?? { one: k.kind, many: k.kind };
    if (k.problems.length === 0)
      return `${countText(k.moved, s)}: ${answer.check ? "can move" : "handed over"}.`;
    const rest =
      k.moved > 0
        ? `${countText(k.moved, s)}: handed over. The others did not move`
        : `${sentence(s.many)}: none ${answer.check ? "can move" : "moved"}`;
    return `${rest}, because ${countText(k.problems.length, s)} cannot. The reason is beside each one below. Change or take back those, then check again.`;
  };
  const stopped = answer.kinds.some((k) => k.problems.length > 0);
  return (
    <div className="flex flex-col gap-2 border-t pt-4 text-sm">
      <h3 ref={headingRef} tabIndex={-1} className="font-semibold outline-none">
        {answer.check
          ? stopped
            ? "Checked: some of it cannot move"
            : "Checked: all of it can move"
          : stopped
            ? answer.stopped
              ? "What could not move"
              : "Handed over, except what is named here"
            : "Handed over"}
      </h3>
      <ul className="flex list-disc flex-col gap-1 pl-5">
        {answer.kinds.map((k) => (
          <li
            key={k.kind}
            className={k.problems.length > 0 ? "text-status-critical" : ""}
          >
            {line(k)}
          </li>
        ))}
      </ul>
      {!answer.check && !answer.stopped ? (
        <p>Each person who took something over gets one message about it.</p>
      ) : null}
    </div>
  );
}

function Section({
  section,
  ticked,
  tick,
  plan,
  goes,
  keep,
  problems,
  busy,
}: {
  section: HandoverSection;
  ticked: ReadonlySet<string>;
  tick: (keys: readonly string[], on: boolean) => void;
  plan: Plan;
  goes: (move: Move) => string;
  keep: (key: string) => void;
  problems: ReadonlyMap<string, string>;
  busy: boolean;
}) {
  const { kind, records, how, total } = section;
  const hidden = total === null ? 0 : Math.max(0, total - records.length);
  if (records.length === 0 && hidden === 0) return null;
  const keys = records.map((r) => keyOf(kind, r.id));
  const all = keys.length > 0 && keys.every((key) => ticked.has(key));
  const title = `${sentence(section.many)} (${total ?? records.length})`;
  const id = `handover-${kind}`;
  return (
    <section
      aria-labelledby={id}
      data-kind={kind}
      className="bg-card flex flex-col gap-2 rounded-xl border p-4"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={id} className="flex-1 basis-56 text-base font-semibold">
          {title}
        </h2>
        {how !== "follow" && records.length > 1 ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            aria-label={`${all ? "Untick" : "Tick"} all ${section.many}`}
            onClick={() => tick(keys, !all)}
          >
            {all ? "Untick all" : "Tick all"}
          </Button>
        ) : null}
      </div>
      <p className="text-muted-foreground text-xs">{section.who}</p>
      {hidden > 0 ? (
        <p className="text-sm">
          {records.length === 0
            ? `You cannot open ${hidden === 1 ? "it" : "them"}, so ${hidden === 1 ? "it is" : "they are"} not named here.`
            : records.length >= SHOWN_LIMIT
              ? `The first ${SHOWN_LIMIT} are shown. Hand these over and the next ones appear.`
              : `${hidden} more that you cannot open, so ${hidden === 1 ? "it is" : "they are"} not named here.`}
        </p>
      ) : null}
      {records.length > 0 ? (
        <ul className="divide-y">
          {records.map((record) => {
            const key = keyOf(kind, record.id);
            const move = plan[key];
            const why = problems.get(key);
            return (
              <li
                key={record.id}
                data-record={record.id}
                className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2 text-sm"
              >
                {how === "follow" ? (
                  <span className="min-w-0 flex-1 basis-56 break-words">
                    {record.label}
                    {record.detail ? (
                      <span className="text-muted-foreground block text-xs">
                        {record.detail}
                      </span>
                    ) : null}
                  </span>
                ) : (
                  <label className="flex min-w-0 flex-1 basis-56 items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 shrink-0"
                      checked={ticked.has(key)}
                      disabled={busy}
                      onChange={(e) => tick([key], e.target.checked)}
                    />
                    <span className="min-w-0 break-words">
                      {record.label}
                      {record.detail ? (
                        <span className="text-muted-foreground block text-xs">
                          {record.detail}
                        </span>
                      ) : null}
                    </span>
                  </label>
                )}
                {move ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{goes(move)}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      aria-label={`Take back ${record.label}`}
                      onClick={() => keep(key)}
                    >
                      Take back
                    </Button>
                  </span>
                ) : null}
                {record.link ? (
                  <Link
                    href={record.link}
                    aria-label={`Open ${record.label}`}
                    className="text-link underline underline-offset-4"
                  >
                    Open
                  </Link>
                ) : null}
                {why ? (
                  <p className="text-status-critical w-full break-words">
                    {stop(why)}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
