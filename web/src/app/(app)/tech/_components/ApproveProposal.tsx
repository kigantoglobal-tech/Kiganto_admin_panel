"use client";

import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { type Proposal, shownProposal } from "../_lib/overview";
import { decideProposal } from "../actions";
import { Fact, HiddenValue, LINK } from "./parts";
import { TechForm } from "./TechForm";

/**
 * "Approve proposal" in the row of a project that waits (P:1402). An approval
 * is for what its page showed (docs/02 F26), and a row does not show the
 * scope, so the button opens the proposal and the approval is given there.
 * Returning it needs words, which is on the project's page.
 */
export function ApproveProposal({
  id,
  code,
  href,
  proposal,
  facts,
  value,
}: {
  id: string;
  code: string;
  /** Where the project's page asks for the decision. */
  href: string;
  /** Null when the person does not decide on it, or not any more. */
  proposal: Proposal | null;
  /** Kind, brand, owner and value, in words. */
  facts: readonly (readonly [string, string])[];
  /** "hidden": the approver may not read the project's value (docs/04 §6). "not_loaded": nothing is approved without it. */
  value: "shown" | "hidden" | "not_loaded";
}) {
  const [open, setOpen] = useState(false);
  const [approved, setApproved] = useState(false);
  // The button goes away with the approval; the focus stays in its place.
  const place = useRef<HTMLSpanElement>(null);
  return (
    <span ref={place} tabIndex={-1} className="empty:hidden">
      {proposal ? (
        <Dialog.Root open={open} onOpenChange={setOpen}>
          <Dialog.Trigger render={<Button size="sm" />}>
            Approve proposal <span className="sr-only">of {code}</span>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/20" />
            <Dialog.Popup
              finalFocus={place}
              className="bg-card text-card-foreground fixed inset-x-0 bottom-0 z-50 flex max-h-[90vh] flex-col overflow-hidden rounded-t-2xl border shadow-2xl outline-none sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[560px] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
            >
              <div className="flex items-start gap-3 border-b px-5 py-3">
                <div className="flex min-w-0 flex-1 flex-col">
                  <Dialog.Title className="text-lg font-semibold wrap-anywhere">
                    {proposal.name}
                  </Dialog.Title>
                  <p className="text-muted-foreground text-[13px]">
                    Proposal of {code}
                  </p>
                </div>
                <Dialog.Close className="hover:bg-accent flex size-9 shrink-0 items-center justify-center rounded-lg">
                  <X aria-hidden="true" className="size-4" />
                  <span className="sr-only">Close</span>
                </Dialog.Close>
              </div>
              <div className="flex flex-col gap-4 overflow-y-auto p-5 text-sm">
                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {facts.map(([label, value]) => (
                    <Fact key={label} label={label}>
                      {value}
                    </Fact>
                  ))}
                </dl>
                <Scope text={proposal.description} />
                {value === "hidden" ? <HiddenValue /> : null}
                {value === "not_loaded" ? (
                  <p role="alert">
                    The value could not be loaded. Reload the page before you
                    approve this.
                  </p>
                ) : (
                  <>
                    <p className="text-muted-foreground">
                      You approve what stands here. If any of it changes before
                      it is sent, it needs a new approval.
                    </p>
                    <TechForm
                      action={decideProposal}
                      label={`Approve the proposal of ${code}`}
                      hidden={{ id, decision: "approve" }}
                      version={shownProposal(proposal)}
                      changedText="The proposal changed after you opened it. Read it above again before you approve it."
                      loadLabel="I have read it"
                      submit="Approve"
                      fields={[]}
                      onSaved={() => {
                        setApproved(true);
                        setOpen(false);
                      }}
                    />
                  </>
                )}
                <p>
                  Something to change?{" "}
                  <Link href={href} className={`${LINK} underline`}>
                    Return it on the project&apos;s page
                  </Link>
                </p>
              </div>
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
      ) : approved ? (
        <span role="status" className="text-status-ok text-sm">
          Approved
        </span>
      ) : null}
    </span>
  );
}

function Scope({ text }: { text: string | null }): ReactNode {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-muted-foreground text-xs">Scope</p>
      <p className="wrap-anywhere whitespace-pre-line">
        {text ?? "Not written down"}
      </p>
    </div>
  );
}
