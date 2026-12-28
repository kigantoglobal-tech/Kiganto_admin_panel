"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { enumLabel, isEnumValue } from "@/lib/enums";
import { answerOr, asError } from "@/lib/keep-typed";
import type { Saved, Values } from "../_lib/errors";
import {
  nextStage,
  nextStepFor,
  PIPELINE,
  type Stage,
  type StageCheck,
} from "../_lib/stages";
import { Outcome } from "./RecordForm";

const INPUT = "bg-background rounded-lg border px-3 py-2 text-sm";

/**
 * The stage picker. Each stage the deal cannot go to yet says why (the
 * database's own reason, from opportunity_stage_checks). The button still
 * asks the database, so a check that is out of date never decides, and a
 * refusal keeps the stage, the note and the reason as they were typed.
 * The stage on the page goes with the move: if someone else moved the deal
 * meanwhile, nothing happens, and the next stage is chosen anew.
 */
export function StageMover({
  stage,
  checks,
  action,
  at = "",
}: {
  stage: Stage;
  checks: StageCheck[];
  action: (values: Values) => Promise<Saved>;
  /** The deal's page, when this stands on the list: what a reason leads to is there. */
  at?: string;
}) {
  const router = useRouter();
  const id = useId();
  const [chosen, setChosen] = useState<Stage | "">(nextStage(stage) ?? "");
  const [from, setFrom] = useState(stage);
  const [note, setNote] = useState("");
  const [lostReason, setLostReason] = useState("");
  const [nurture, setNurture] = useState("");
  const [result, setResult] = useState<Saved | null>(null);
  const [pending, startTransition] = useTransition();
  /** The stage our own last move went to. */
  const [ownMove, setOwnMove] = useState<Stage | null>(null);
  const [movedByOther, setMovedByOther] = useState(false);

  // The deal moved. After our own move, offer the stage after it. After
  // someone else's, nothing is chosen: "Move deal" would go one stage too far.
  if (from !== stage) {
    setFrom(stage);
    setChosen(ownMove === stage ? (nextStage(stage) ?? "") : "");
    setMovedByOther(ownMove !== stage);
    setOwnMove(null);
  }

  const order = (item: StageCheck) => {
    const at = PIPELINE.indexOf(item.stage);
    return at === -1 ? PIPELINE.length : at;
  };
  const options = [...checks].sort((a, b) => order(a) - order(b));
  const blocked = checks.find((item) => item.stage === chosen)?.blocked ?? null;
  const step = blocked ? nextStepFor(blocked) : undefined;
  const refusal = result && !result.ok ? result : null;
  const fieldError = (name: string) => refusal?.fields?.[name];

  function pick(value: string) {
    setChosen(isEnumValue("opp_stage", value) ? value : "");
    setResult(null);
    setMovedByOther(false);
  }

  return (
    <form
      aria-label="Move this deal"
      noValidate
      className="flex max-w-3xl flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        // Before the answer: the page may show the new stage first.
        setOwnMove(chosen || null);
        startTransition(async () => {
          const answer = await answerOr(
            action({
              stage: chosen,
              seen_stage: stage,
              note,
              lost_reason: lostReason,
              nurture_until: nurture,
            }),
            asError,
            "harmless",
          );
          setResult(answer);
          if (answer.ok) {
            setNote("");
            setLostReason("");
            setNurture("");
            router.refresh();
          } else {
            setOwnMove(null);
          }
        });
      }}
    >
      <div className="@container">
        <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2">
          <label
            className="flex flex-col gap-1 text-sm font-medium"
            htmlFor={`${id}-stage`}
          >
            Move to
            <select
              id={`${id}-stage`}
              value={chosen}
              onChange={(event) => pick(event.target.value)}
              className={INPUT}
              aria-describedby={blocked ? `${id}-blocked` : undefined}
            >
              <option value="">Choose a stage</option>
              {options.map((item) => (
                <option key={item.stage} value={item.stage}>
                  {enumLabel("opp_stage", item.stage)}
                  {item.blocked ? " (not ready)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label
            className="flex flex-col gap-1 text-sm font-medium"
            htmlFor={`${id}-note`}
          >
            Note
            <textarea
              id={`${id}-note`}
              rows={2}
              maxLength={2000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className={INPUT}
            />
          </label>
          {chosen === "lost" ? (
            <label
              className="flex flex-col gap-1 text-sm font-medium @lg:col-span-2"
              htmlFor={`${id}-lost`}
            >
              Why was it lost? (required)
              <textarea
                id={`${id}-lost`}
                rows={2}
                maxLength={1000}
                required
                value={lostReason}
                onChange={(event) => setLostReason(event.target.value)}
                className={INPUT}
                aria-invalid={fieldError("lost_reason") ? true : undefined}
                aria-describedby={`${id}-outcome`}
              />
            </label>
          ) : null}
          {chosen === "nurture" ? (
            <label
              className="flex flex-col gap-1 text-sm font-medium"
              htmlFor={`${id}-nurture`}
            >
              Follow up on (required)
              <input
                id={`${id}-nurture`}
                type="date"
                required
                value={nurture}
                onChange={(event) => setNurture(event.target.value)}
                className={INPUT}
                aria-invalid={fieldError("nurture_until") ? true : undefined}
                aria-describedby={`${id}-outcome`}
              />
            </label>
          ) : null}
        </div>
      </div>
      {blocked && refusal?.error !== blocked ? (
        <p id={`${id}-blocked`} className="text-status-attention text-sm">
          Not ready yet: {blocked}{" "}
          {step?.href ? (
            <a href={`${at}${step.href}`} className="font-medium underline">
              {step.label}
            </a>
          ) : null}
        </p>
      ) : null}
      {movedByOther && !refusal ? (
        <p role="status" className="text-status-attention text-sm">
          Someone moved this deal to {enumLabel("opp_stage", stage)}. Choose the
          stage again.
        </p>
      ) : null}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Moving" : "Move deal"}
        </Button>
      </div>
      <div id={`${id}-outcome`}>
        <Outcome
          refusal={refusal}
          message={result?.ok ? (result.message ?? null) : null}
          onStage={pick}
          at={at}
        />
      </div>
    </form>
  );
}
