"use client";

import { Loader2, Paperclip, SendHorizontal, X } from "lucide-react";
import {
  type ChangeEvent,
  type KeyboardEvent,
  type RefCallback,
  useId,
  useRef,
} from "react";
import { cn } from "@/lib/utils";
import { MentionList, type useMentionPicker } from "./mention-picker";
import { MAX_ATTACHMENTS } from "./mime";
import { type Attachment, clip, COUNTER_FROM, SOFT_LIMIT } from "./model";

/**
 * The line a message is written in, for remarks (Composer) and for chats
 * between people (components/chats/ChatComposer): the files to send, Attach,
 * the text with its list of people, and Send. What a key or Send does is
 * theirs.
 */
export function MessageField({
  text,
  onChange,
  onKeyDown,
  inputRef,
  picker,
  label,
  placeholder,
  describedBy,
  disabled = false,
  sending,
  sendLabel,
  onSend,
  attachments,
  onAttachments,
  uploading,
  onFiles,
}: {
  text: string;
  onChange: (event: ChangeEvent<HTMLTextAreaElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  inputRef: RefCallback<HTMLTextAreaElement>;
  picker: ReturnType<typeof useMentionPicker>;
  label: string;
  placeholder: string;
  describedBy: string;
  disabled?: boolean;
  sending: boolean;
  sendLabel: string;
  onSend: () => void;
  attachments: readonly Attachment[];
  onAttachments: (
    change: (list: readonly Attachment[]) => Attachment[],
  ) => void;
  uploading: boolean;
  /** Absent: no file can be attached here. */
  onFiles?: (files: File[]) => void;
}) {
  const listId = `${useId()}-mentions`;
  const fileInput = useRef<HTMLInputElement>(null);
  return (
    <>
      {attachments.length > 0 ? (
        <ul className="mb-2 flex flex-wrap gap-1.5" aria-label="Files to send">
          {attachments.map((a) => (
            <li
              key={a.path ?? a.url}
              className="bg-surface-2 flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs"
            >
              {clip(a.name, 40)}
              <button
                type="button"
                onClick={() =>
                  onAttachments((list) => list.filter((x) => x !== a))
                }
                className="hover:bg-accent rounded-full p-0.5"
              >
                <X aria-hidden="true" className="size-3" />
                <span className="sr-only">Remove {a.name}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="relative flex items-end gap-2">
        {onFiles ? (
          <>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                event.target.value = "";
                onFiles(files);
              }}
              accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.csv,.docx,.xlsx,.pptx"
            />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={uploading || attachments.length >= MAX_ATTACHMENTS}
              className="hover:bg-accent text-muted-foreground flex size-10 shrink-0 items-center justify-center rounded-full disabled:opacity-50"
            >
              {uploading ? (
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              ) : (
                <Paperclip aria-hidden="true" className="size-4" />
              )}
              <span className="sr-only">Attach a file</span>
            </button>
          </>
        ) : null}
        <textarea
          ref={inputRef}
          value={text}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onBlur={() => setTimeout(picker.close, 150)}
          disabled={disabled}
          rows={1}
          aria-label={label}
          aria-describedby={describedBy}
          aria-autocomplete="list"
          aria-controls={picker.open ? listId : undefined}
          placeholder={placeholder}
          className="bg-background max-h-40 min-h-10 flex-1 resize-none rounded-[20px] border px-4 py-2 text-sm leading-[1.45] disabled:opacity-60"
        />
        <button
          type="button"
          onClick={onSend}
          disabled={disabled || sending || text.trim().length === 0}
          className="bg-primary text-primary-foreground flex size-10 shrink-0 items-center justify-center rounded-full disabled:opacity-50"
        >
          {sending ? (
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          ) : (
            <SendHorizontal aria-hidden="true" className="size-4" />
          )}
          <span className="sr-only">{sendLabel}</span>
        </button>
        <MentionList id={listId} picker={picker} className="bottom-12" />
      </div>
    </>
  );
}

/** "640 / 1,000", from 500 characters on (docs/03 §2). */
export function LengthCounter({ length }: { length: number }) {
  if (length < COUNTER_FROM) return null;
  return (
    <p
      className={cn(
        "ml-auto text-xs tabular-nums",
        length > SOFT_LIMIT ? "text-status-attention" : "text-tertiary",
      )}
    >
      {length.toLocaleString("en-IN")} / {SOFT_LIMIT.toLocaleString("en-IN")}
    </p>
  );
}
