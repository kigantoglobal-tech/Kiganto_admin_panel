"use client";

import { ArrowDown, Download, FileText, RotateCw } from "lucide-react";
import { type ReactNode, useState } from "react";
import { formatTime } from "@/lib/format";
import { answerOr } from "@/lib/keep-typed";
import { cn } from "@/lib/utils";
import { signAttachment } from "./attachment-action";
import { type Attachment, attachmentsOf, type MessageRow } from "./model";

/**
 * The parts of a message that remarks (Conversation) and chats between people
 * (components/chats/ChatView) show alike: the bubble with its text, first
 * wording, files and time, the one that is still being sent, and the way down
 * to new messages.
 */

/** What a bubble shows; the rows of remarks and of chats both have it. */
export type BubbleMessage = Pick<
  MessageRow,
  "body" | "attachments" | "created_at" | "removed_at" | "original_body"
>;

export function MessageBubble({
  message,
  own,
  className,
  children,
}: {
  message: BubbleMessage;
  own: boolean;
  className?: string;
  /** Above the text: a remark's status, a quoted message. */
  children?: ReactNode;
}) {
  const files = attachmentsOf(message.attachments);
  const [firstWording, setFirstWording] = useState(false);
  const edited = !message.removed_at && !!message.original_body;
  return (
    <div
      className={cn(
        "rounded-[14px] px-[11px] py-[7px] text-sm leading-[1.45]",
        own ? "bg-primary text-primary-foreground" : "bg-card border",
        className,
      )}
    >
      {children}
      {message.removed_at ? (
        <p className="italic opacity-80">Message removed</p>
      ) : (
        <p className="break-words whitespace-pre-wrap">{message.body}</p>
      )}
      {edited && firstWording ? (
        <p
          className={cn(
            "mt-1 border-l-[3px] pl-2 text-xs break-words whitespace-pre-wrap",
            own
              ? "border-primary-foreground/70 text-primary-foreground"
              : "border-primary text-muted-foreground",
          )}
        >
          It said first: {message.original_body}
        </p>
      ) : null}
      {files.length > 0 ? (
        <ul className="mt-1.5 flex flex-col gap-1">
          {files.map((f) => (
            <li key={f.path ?? f.url}>
              <FileLink file={f} own={own} />
            </li>
          ))}
        </ul>
      ) : null}
      <p
        className={cn(
          "mt-0.5 text-[11px]",
          own ? "text-primary-foreground" : "text-tertiary",
        )}
      >
        {formatTime(message.created_at)}
        {edited ? (
          <>
            {" · "}
            <button
              type="button"
              aria-expanded={firstWording}
              onClick={() => setFirstWording((shown) => !shown)}
              className="min-h-6 underline underline-offset-2"
            >
              Edited{" "}
              <span className="sr-only">
                ({firstWording ? "hide" : "show"} what it said first)
              </span>
            </button>
          </>
        ) : null}
      </p>
    </div>
  );
}

/** One line of the message or remark this one answers. */
export function Quote({ own, children }: { own: boolean; children: string }) {
  return (
    <p
      className={cn(
        "mb-1 truncate border-l-[3px] pl-2 text-xs",
        own
          ? "border-primary-foreground/70 text-primary-foreground"
          : "border-primary text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}

/** A message that is on its way, or did not arrive: it stays, with Retry. */
export function PendingMessage({
  body,
  failed,
  onRetry,
}: {
  body: string;
  failed: boolean;
  onRetry: () => void;
}) {
  return (
    <li
      className="flex justify-end"
      data-pending={failed ? "failed" : "sending"}
    >
      <div className="max-w-[80%] text-right">
        <div className="bg-primary text-primary-foreground rounded-[14px] rounded-tr-[4px] px-[11px] py-[7px] text-left text-sm leading-[1.45] break-words whitespace-pre-wrap opacity-60">
          {body}
        </div>
        {failed ? (
          <p className="text-status-critical mt-0.5 flex items-center justify-end gap-2 text-[11px]">
            Not sent.
            <button
              type="button"
              className="inline-flex items-center gap-1 font-medium underline underline-offset-2"
              onClick={onRetry}
            >
              <RotateCw aria-hidden="true" className="size-3" />
              Retry
            </button>
          </p>
        ) : (
          <p className="text-tertiary mt-0.5 text-[11px]">Sending…</p>
        )}
      </div>
    </li>
  );
}

/** Something came in below, out of sight: nobody is pulled down to it. */
export function NewMessagesButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="bg-card text-link absolute bottom-2 left-1/2 inline-flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full border px-3 text-xs font-medium shadow-md hover:bg-[var(--s3)]"
    >
      <ArrowDown aria-hidden="true" className="size-3.5" />
      New messages
    </button>
  );
}

/**
 * A file on a message. The download link is made only when it is clicked,
 * on the server, for 60 seconds and as a download; it is opened at once and
 * never kept (BUILD_PLAN P1-T10, P1-T09 security I-5).
 */
function FileLink({ file, own }: { file: Attachment; own: boolean }) {
  const [state, setState] = useState<"idle" | "busy" | "denied">("idle");
  const cls = cn(
    "inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium",
    own
      ? "border-primary-foreground/50 text-primary-foreground"
      : "bg-surface-2",
  );
  if (file.url) {
    return (
      <a
        href={file.url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className={cls}
      >
        <FileText aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="truncate">{file.name}</span>
      </a>
    );
  }
  return (
    <button
      type="button"
      className={cls}
      disabled={state === "busy"}
      onClick={async () => {
        setState("busy");
        const result = await answerOr(signAttachment(file.path), () => ({
          status: "error" as const,
        }));
        if (result.status !== "ok") {
          setState("denied");
          return;
        }
        const a = document.createElement("a");
        a.href = result.url;
        a.rel = "noopener noreferrer";
        a.click();
        setState("idle");
      }}
    >
      <Download aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="truncate">
        {state === "denied" ? `${file.name} (not available)` : file.name}
      </span>
    </button>
  );
}
