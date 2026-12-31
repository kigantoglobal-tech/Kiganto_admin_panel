"use client";

import { X } from "lucide-react";
import {
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { ThreadsError, uploadAttachment } from "@/components/threads/data";
import { clearDraft, readDraft, writeDraft } from "@/components/threads/drafts";
import {
  type FindPeople,
  useMentionPicker,
} from "@/components/threads/mention-picker";
import { LengthCounter, MessageField } from "@/components/threads/MessageField";
import { MAX_ATTACHMENTS } from "@/components/threads/mime";
import { type Attachment, HARD_LIMIT } from "@/components/threads/model";
import { chatRowId } from "./model";

export interface NewMessage {
  body: string;
  mentions: string[];
  attachments: Attachment[];
}

/**
 * Where a message to a chat is written: as on a remark (Enter sends,
 * Shift+Enter adds a line, "@" names somebody, up to 3 files, the draft is
 * kept), without an owner, a reply-by or a status.
 */
export function ChatComposer({
  chatId,
  meId,
  find,
  replyTo,
  onForgetReply,
  onSend,
  inputRef,
}: {
  chatId: string;
  meId: string;
  /** Who "@" offers: the others in the group. */
  find: FindPeople;
  /** The message this one answers, in a line. */
  replyTo: string | null;
  onForgetReply: () => void;
  onSend: (message: NewMessage) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const id = useId();
  const draftKey = chatRowId(chatId);
  const [text, setText] = useState(() => readDraft(meId, draftKey));
  const [error, setError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const textarea = useRef<HTMLTextAreaElement | null>(null);
  const picker = useMentionPicker({
    find,
    text,
    setText,
    textarea,
    onError: setError,
  });

  useEffect(() => {
    writeDraft(meId, draftKey, text);
  }, [meId, draftKey, text]);
  const setInput = useCallback(
    (el: HTMLTextAreaElement | null) => {
      textarea.current = el;
      inputRef.current = el;
    },
    [inputRef],
  );

  function send() {
    const body = text.trim();
    if (!body) return;
    if (uploading) {
      setError("The file is still being uploaded.");
      return;
    }
    if (body.length > HARD_LIMIT) {
      setError(
        `Keep it under ${HARD_LIMIT.toLocaleString("en-IN")} characters.`,
      );
      return;
    }
    onSend({ body, mentions: picker.mentions, attachments });
    setText("");
    clearDraft(meId, draftKey);
    picker.forget();
    setAttachments([]);
    setError(null);
  }

  async function addFiles(files: File[]) {
    if (files.length === 0) return;
    if (attachments.length + files.length > MAX_ATTACHMENTS) {
      setError(`Up to ${MAX_ATTACHMENTS} files on one message.`);
      return;
    }
    setUploading(true);
    setError(null);
    try {
      for (const file of files) {
        const added = await uploadAttachment(chatId, file, "chat");
        setAttachments((list) => [...list, added]);
      }
    } catch (e) {
      setError(
        e instanceof ThreadsError
          ? e.message
          : "The file could not be attached.",
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="bg-card border-t px-3 pt-2 pb-3">
      {replyTo ? (
        <div className="mb-2 flex items-center gap-2">
          <p className="border-primary text-muted-foreground min-w-0 flex-1 truncate border-l-[3px] pl-2 text-xs">
            Answering {replyTo}
          </p>
          <button
            type="button"
            onClick={onForgetReply}
            className="hover:bg-accent flex size-7 shrink-0 items-center justify-center rounded-md"
          >
            <X aria-hidden="true" className="size-3.5" />
            <span className="sr-only">Do not answer this message</span>
          </button>
        </div>
      ) : null}
      <MessageField
        text={text}
        onChange={(event) => {
          setText(event.target.value);
          setError(null);
          picker.follow(event.target.value, event.target.selectionStart);
        }}
        onKeyDown={(event) => {
          if (picker.onKeyDown(event)) return;
          if (event.key === "Escape" && replyTo) {
            event.preventDefault();
            event.stopPropagation();
            onForgetReply();
          } else if (
            event.key === "Enter" &&
            !event.shiftKey &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault();
            send();
          }
        }}
        inputRef={setInput}
        picker={picker}
        label="Message"
        placeholder="Message. Enter sends, Shift+Enter adds a line."
        describedBy={`${id}-hint`}
        sending={false}
        sendLabel="Send"
        onSend={send}
        attachments={attachments}
        onAttachments={setAttachments}
        uploading={uploading}
        onFiles={(files) => void addFiles(files)}
      />
      <div id={`${id}-hint`} className="mt-1.5 flex items-center gap-x-3">
        {error ? (
          <p role="alert" className="text-status-critical text-xs font-medium">
            {error}
          </p>
        ) : null}
        <LengthCounter length={text.length} />
      </div>
    </div>
  );
}
