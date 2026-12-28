"use client";

import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import Link from "next/link";
import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import { buttonVariants } from "@/components/ui/button";
import { LogOutreachForm } from "./forms";

/**
 * Log outreach from the list: the form of the creator's page, in a window.
 * Closing it saves nothing.
 */
export function LogOutreachButton({
  creatorId,
  name,
  about,
}: {
  creatorId: string;
  name: string;
  about: Option[] | "failed";
}) {
  return (
    <Dialog.Root>
      <Dialog.Trigger
        className={buttonVariants({
          variant: "outline",
          size: "sm",
          className: "mt-1",
        })}
      >
        Log outreach
        <span className="sr-only">: {name}</span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/20 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup className="bg-card text-card-foreground fixed inset-x-0 bottom-0 z-50 flex max-h-[90vh] flex-col overflow-hidden rounded-t-2xl border shadow-2xl outline-none sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[540px] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl">
          <div className="flex items-start gap-3 border-b px-5 py-3">
            <Dialog.Title className="min-w-0 flex-1 text-lg font-semibold wrap-anywhere">
              Log outreach to {name}
            </Dialog.Title>
            <Dialog.Close className="hover:bg-accent flex size-9 shrink-0 items-center justify-center rounded-lg">
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">Close</span>
            </Dialog.Close>
          </div>
          <div className="flex flex-col gap-4 overflow-y-auto p-5">
            {about === "failed" ? (
              <p role="alert" className="text-sm">
                The form could not be loaded. Reload the page to try again.
              </p>
            ) : (
              <LogOutreachForm creatorId={creatorId} about={about} />
            )}
            <p className="text-muted-foreground text-[13px]">
              A reply, a new follow-up or the outcome is written on{" "}
              <Link
                href={`/agency/influencers/creators/${creatorId}#creator-outreach`}
                className="text-link underline underline-offset-4"
              >
                the creator&apos;s page
              </Link>
              .
            </p>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
