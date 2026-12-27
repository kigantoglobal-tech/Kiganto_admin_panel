"use client";

import { Dialog } from "@base-ui/react/dialog";
import { ArrowLeft, LockKeyhole, X } from "lucide-react";
import { type RefObject, useRef } from "react";
import { Conversation } from "./Conversation";
import type { ChatTarget } from "./PopoverProvider";
import { RemarksList } from "./RemarksList";

interface WindowState {
  view: "chat" | "list" | "no-access";
  chat: ChatTarget | null;
  threadId: string | null;
  messageId: string | null;
  fromList: boolean;
  requestHref?: string | null;
}

/**
 * The centred window (docs/03 §2, docs/09 §5, G-15): 540 px wide and up to
 * 700 px tall over a light backdrop; on a phone a sheet at 90% of the height.
 * The page behind keeps its scroll position and typed input: focus is trapped
 * in the window but the page's scroll is not locked or moved, and nothing
 * navigates. Esc, the close button or a click on the backdrop closes it, and
 * focus goes back to what opened it (N1).
 */
export function RemarkWindow({
  state,
  opener,
  onClose,
  onBackToList,
  onOpenFromList,
}: {
  state: WindowState | null;
  opener: RefObject<HTMLElement | null>;
  onClose: () => void;
  onBackToList: () => void;
  onOpenFromList: (threadId: string) => void;
}) {
  const open = state !== null;
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const title =
    state?.view === "list"
      ? "Remarks"
      : state?.view === "no-access"
        ? "No access to this remark"
        : (state?.chat?.meta.label ?? "Remarks");

  return (
    <Dialog.Root
      open={open}
      modal="trap-focus"
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/20 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup
          ref={popupRef}
          data-remark-window=""
          finalFocus={opener}
          initialFocus={
            state?.view === "chat"
              ? () => {
                  // Focus starts in the composer (docs/03 §2). While it is
                  // still loading or disabled, the popup holds focus and the
                  // composer takes it as soon as it is enabled.
                  const input = composerRef.current;
                  return input && !input.disabled ? input : popupRef.current;
                }
              : true
          }
          className="bg-card text-card-foreground fixed inset-x-0 bottom-0 z-50 flex h-[90vh] flex-col overflow-hidden rounded-t-2xl border shadow-2xl transition-[opacity,translate] outline-none data-ending-style:opacity-0 data-starting-style:opacity-0 sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:h-[min(700px,calc(100vh-2rem))] sm:w-[540px] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
        >
          {state?.view === "chat" && state.chat ? (
            <Conversation
              key={`${state.chat.meta.label}|${state.threadId ?? ""}`}
              chat={state.chat}
              variant="window"
              focusThreadId={state.threadId}
              messageId={state.messageId}
              onBack={state.fromList ? onBackToList : undefined}
              onClose={onClose}
              TitleAs={Dialog.Title}
              composerRef={composerRef}
            />
          ) : state?.view === "list" ? (
            <RemarksList
              onOpen={onOpenFromList}
              onClose={onClose}
              TitleAs={Dialog.Title}
            />
          ) : state?.view === "no-access" ? (
            <div className="flex h-full flex-col">
              <div className="flex items-center gap-2 border-b px-3 py-2">
                {state.fromList ? (
                  <button
                    type="button"
                    onClick={onBackToList}
                    className="hover:bg-accent flex size-9 items-center justify-center rounded-lg"
                  >
                    <ArrowLeft aria-hidden="true" className="size-4" />
                    <span className="sr-only">Back to remarks</span>
                  </button>
                ) : null}
                <Dialog.Title className="flex-1 truncate text-sm font-semibold">
                  {title}
                </Dialog.Title>
                <Dialog.Close className="hover:bg-accent flex size-9 items-center justify-center rounded-lg">
                  <X aria-hidden="true" className="size-4" />
                  <span className="sr-only">Close</span>
                </Dialog.Close>
              </div>
              <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                <span className="bg-selected text-link flex size-11 items-center justify-center rounded-full">
                  <LockKeyhole aria-hidden="true" className="size-5" />
                </span>
                <p className="text-base font-semibold">
                  You don&apos;t have access to this remark
                </p>
                <p className="text-muted-foreground max-w-sm text-sm">
                  It is on a record that is not shared with you, or it no longer
                  exists. Ask your team lead for access to the record if you
                  need it.
                </p>
                {state.requestHref ? (
                  <a
                    href={state.requestHref}
                    className="text-link text-sm font-medium underline underline-offset-4"
                  >
                    Request access
                  </a>
                ) : null}
              </div>
            </div>
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
