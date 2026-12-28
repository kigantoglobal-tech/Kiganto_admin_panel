"use client";

import { useState, useTransition } from "react";
import { Field } from "@/app/(app)/tasks/_components/BlockerForms";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { requestAccess } from "@/components/access/actions";
import { Button } from "@/components/ui/button";
import { answerOr, asMessage } from "@/lib/keep-typed";
import { cn } from "@/lib/utils";
import { brandReference } from "../_lib/list-model";

/**
 * Asks for a brand by its name or link. The answer is the same whether or not
 * there is such a brand (security L-3), so the words say no more than that.
 */
export function AskForBrand() {
  const [brand, setBrand] = useState("");
  const [reason, setReason] = useState("");
  const [wrong, setWrong] = useState<{ brand?: string; reason?: string }>({});
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      aria-label="Request access to a brand"
      noValidate
      className="flex flex-col gap-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        const reference = brandReference(brand);
        const why = reason.trim();
        const next = {
          brand: reference ? undefined : "Type the brand's name or its link.",
          reason: why ? undefined : "Say why you need access.",
        };
        setWrong(next);
        setSaid(null);
        if (next.brand || next.reason) return;
        startTransition(async () => {
          const answer = await answerOr(
            requestAccess({ scopeType: "brand", reference, reason: why }),
            asMessage,
            "harmless",
          );
          if (!answer.ok) return setSaid({ ok: false, text: answer.message });
          setBrand("");
          setReason("");
          setSaid({
            ok: true,
            text: "Sent. If the panel has a brand by this name, your request is under All access requests, and whoever approves access for your team has been told.",
          });
        });
      }}
    >
      <Field
        id="ask-brand"
        label="Brand"
        hint="The full name, or a link to it that somebody sent you."
        error={wrong.brand}
      >
        <input
          id="ask-brand"
          value={brand}
          maxLength={300}
          onChange={(event) => setBrand(event.target.value)}
          className={cn(INPUT, "w-full")}
        />
      </Field>
      <Field id="ask-reason" label="Why you need it" error={wrong.reason}>
        <textarea
          id="ask-reason"
          rows={2}
          value={reason}
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
          className={cn(INPUT, "w-full")}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Sending" : "Send request"}
        </Button>
        <span className="text-muted-foreground text-[13px]">
          Your Team Lead decides, and for how long. You are told either way.
        </span>
      </div>
      <p
        role="status"
        aria-live="polite"
        className={
          said?.ok === false
            ? "text-status-critical text-sm"
            : "text-muted-foreground text-sm"
        }
      >
        {said?.text ?? ""}
      </p>
    </form>
  );
}
