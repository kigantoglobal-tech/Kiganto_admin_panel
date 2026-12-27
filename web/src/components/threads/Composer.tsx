"use client";

import { Loader2, Paperclip, Plus, SendHorizontal, X } from "lucide-react";
import {
  type ChangeEvent,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  type Defaults,
  loadDefaults,
  managerName,
  mentionCheck,
  searchPeople,
  startRemark,
  ThreadsError,
  uploadAttachment,
} from "./data";
import { clearDraft, readDraft, writeDraft } from "./drafts";
import { MAX_ATTACHMENTS } from "./mime";
import {
  type Actions,
  type Attachment,
  cannotSeeLine,
  clip,
  COUNTER_FROM,
  HARD_LIMIT,
  keyId,
  mentionQueryAt,
  mentionsInBody,
  notificationPreview,
  type ParticipantRow,
  type PersonInfo,
  replyRecipients,
  SOFT_LIMIT,
  THREAD_TYPES,
  type ThreadRow,
  type ThreadType,
  toldLine,
} from "./model";
import type { ChatTarget, Viewer } from "./PopoverProvider";
import { setTyping } from "./realtime";

export type StatusAction =
  "done_check" | "resolved" | "reopened" | "cancelled" | "watch";

const TYPING_IDLE_MS = 3_000;

interface MentionOption extends PersonInfo {
  canSee: boolean;
}

/**
 * The composer (docs/03 §2 and §3, docs/09 §5): a plain textarea with
 * @mentions of people who can see the record, Enter to send, Shift+Enter for
 * a new line, Ctrl+Enter to send and mark done. It replies to one remark (the
 * bar above it says which) or starts a new one with type chips, owner and
 * reply-by already filled, who is told, and a live preview of their
 * notification. The text is kept as a draft per conversation until it is sent
 * (N17). A mention of someone who cannot see the record is refused here with
 * the reason (N13); the database refuses it again.
 */
export function Composer({
  chat,
  viewer,
  mode,
  onMode,
  replyThread,
  participants,
  people,
  actions,
  canStartTyped,
  onSend,
  onStarted,
  onAction,
  busyAction,
  autoFocus,
  inputRef,
}: {
  chat: ChatTarget;
  viewer: Viewer;
  mode: "reply" | "new";
  onMode: (mode: "reply" | "new") => void;
  replyThread: ThreadRow | null;
  participants: readonly ParticipantRow[];
  people: ReadonlyMap<string, PersonInfo>;
  actions: Actions | null;
  /** False for roles that may start notes only (N22). */
  canStartTyped: boolean;
  onSend: (input: {
    threadId: string;
    body: string;
    mentions: string[];
    attachments: Attachment[];
  }) => void;
  onStarted: (threadId: string) => void;
  /**
   * A status move; Reopen may carry an optional reason (P1-T15). Resolves to
   * true when the move went through, so a form keeps what was typed until then.
   */
  onAction: (action: StatusAction, reason?: string) => Promise<boolean>;
  busyAction: StatusAction | null;
  autoFocus: boolean;
  /** The window's initialFocus target: focus starts in the composer (docs/03 §2). */
  inputRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  const id = useId();
  const draftKey = keyId(chat.key);
  const [text, setText] = useState(() => readDraft(viewer.personId, draftKey));
  const [picked, setPicked] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [mention, setMention] = useState<{
    query: string;
    start: number;
  } | null>(null);
  const [found, setOptions] = useState<MentionOption[]>([]);
  const [highlight, setHighlight] = useState(0);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // New remark fields.
  const [type, setType] = useState<ThreadType>("note");
  const [defaults, setDefaults] = useState<Defaults | null>(null);
  const [owner, setOwner] = useState<{ id: string; name: string } | null>(null);
  const [ownerSearch, setOwnerSearch] = useState<string | null>(null);
  const [ownerFound, setOwnerOptions] = useState<MentionOption[]>([]);
  const [due, setDue] = useState<string>("");
  const [high, setHigh] = useState(false);
  const [managerOf, setManagerOf] = useState<{
    ownerId: string;
    name: string | null;
  } | null>(null);
  const manager =
    type === "escalation" && owner && managerOf?.ownerId === owner.id
      ? managerOf.name
      : null;

  useEffect(() => {
    writeDraft(viewer.personId, draftKey, text);
  }, [viewer.personId, draftKey, text]);

  // Typing presence on the remark being replied to, never its text.
  const typingOn = mode === "reply" ? (replyThread?.id ?? null) : null;
  useEffect(() => {
    return () => {
      if (typingTimer.current) clearTimeout(typingTimer.current);
      if (typingOn) setTyping(typingOn, false);
    };
  }, [typingOn]);

  // Defaults for a typed remark: owner, reply-by, may I start it.
  useEffect(() => {
    if (mode !== "new" || type === "note") return;
    let live = true;
    void loadDefaults(chat.key, chat.meta.pageKey, type).then((d) => {
      if (!live) return;
      setDefaults(d);
      setOwner(
        (current) =>
          current ??
          (d?.assigneeId
            ? { id: d.assigneeId, name: d.assigneeName ?? "Owner" }
            : null),
      );
      setDue(d?.dueAt ? istDateInput(d.dueAt) : "");
    });
    return () => {
      live = false;
    };
  }, [mode, type, chat.key, chat.meta.pageKey]);

  useEffect(() => {
    if (type !== "escalation" || !owner) return;
    let live = true;
    void managerName(owner.id).then((name) => {
      if (live) setManagerOf({ ownerId: owner.id, name });
    });
    return () => {
      live = false;
    };
  }, [type, owner]);

  // The @mention popover: people matching the word, each checked against the record (N13).
  useEffect(() => {
    if (!mention) return;
    let live = true;
    const timer = setTimeout(async () => {
      const found = (await searchPeople(mention.query)).filter(
        (p) => p.id !== viewer.personId,
      );
      let checked: MentionOption[] = found.map((p) => ({ ...p, canSee: true }));
      try {
        const answers = await mentionCheck(
          chat.key,
          chat.meta.pageKey,
          found.map((p) => p.id),
        );
        const can = new Map(answers.map((a) => [a.id, a.canSee]));
        checked = found.map((p) => ({ ...p, canSee: can.get(p.id) ?? false }));
      } catch {
        checked = found.map((p) => ({ ...p, canSee: false }));
      }
      if (live) {
        setOptions(checked);
        setHighlight(0);
      }
    }, 150);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [mention, chat.key, chat.meta.pageKey, viewer.personId]);

  useEffect(() => {
    if (ownerSearch === null) return;
    let live = true;
    const timer = setTimeout(async () => {
      const found = await searchPeople(ownerSearch);
      try {
        const answers = await mentionCheck(
          chat.key,
          chat.meta.pageKey,
          found.map((p) => p.id),
        );
        const can = new Map(answers.map((a) => [a.id, a.canSee]));
        if (live)
          setOwnerOptions(
            found.map((p) => ({ ...p, canSee: can.get(p.id) ?? false })),
          );
      } catch {
        if (live) setOwnerOptions([]);
      }
    }, 150);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [ownerSearch, chat.key, chat.meta.pageKey]);

  const options = mention ? found : [];
  const ownerOptions = ownerSearch === null ? [] : ownerFound;
  const mentions = useMemo(() => mentionsInBody(text, picked), [text, picked]);

  const told = useMemo(() => {
    if (mode === "new") return null;
    if (!replyThread) return null;
    const ids = replyRecipients(
      replyThread,
      participants,
      viewer.personId,
      mentions,
    );
    const names = ids.map(
      (pid) => people.get(pid)?.name ?? picked.get(pid) ?? "Someone",
    );
    return toldLine(names);
  }, [
    mode,
    replyThread,
    participants,
    viewer.personId,
    mentions,
    people,
    picked,
  ]);

  const preview =
    mode === "new"
      ? notificationPreview(type, viewer.name, chat.meta.label)
      : null;

  function onChange(event: ChangeEvent<HTMLTextAreaElement>) {
    const value = event.target.value;
    setText(value);
    setError(null);
    setMention(
      mentionQueryAt(value, event.target.selectionStart ?? value.length),
    );
    if (typingOn) {
      setTyping(typingOn, value.trim().length > 0);
      if (typingTimer.current) clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(
        () => setTyping(typingOn, false),
        TYPING_IDLE_MS,
      );
    }
  }

  function pickMention(option: MentionOption) {
    if (!mention) return;
    if (!option.canSee) {
      setError(cannotSeeLine(option.name));
      return;
    }
    const before = text.slice(0, mention.start);
    const after = text.slice(mention.start + 1 + mention.query.length);
    const next = `${before}@${option.name} ${after.replace(/^\s+/, "")}`;
    setText(next);
    setPicked((map) => new Map(map).set(option.id, option.name));
    setMention(null);
    setError(null);
    requestAnimationFrame(() => {
      const caret = before.length + option.name.length + 2;
      textarea.current?.focus({ preventScroll: true });
      textarea.current?.setSelectionRange(caret, caret);
    });
  }

  async function submit(markDone = false) {
    const body = text.trim();
    if (!body || sending) return;
    if (body.length > HARD_LIMIT) {
      setError(
        `Keep it under ${HARD_LIMIT.toLocaleString("en-IN")} characters.`,
      );
      return;
    }
    setSending(true);
    setError(null);
    try {
      // Every mention is checked again just before sending (N13).
      const answers = await mentionCheck(chat.key, chat.meta.pageKey, mentions);
      const refused = answers.find((a) => !a.canSee);
      if (refused) {
        setError(
          cannotSeeLine(
            refused.name || picked.get(refused.id) || "That person",
          ),
        );
        return;
      }
      if (mode === "reply") {
        if (!replyThread) return;
        onSend({ threadId: replyThread.id, body, mentions, attachments });
        if (markDone && actions?.markDone) onAction("done_check");
      } else {
        if (type !== "note" && !owner) {
          setError("Pick who this remark is for.");
          return;
        }
        const threadId = await startRemark({
          key: chat.key,
          pageKey: chat.meta.pageKey,
          type,
          body,
          // The default owner is left to the database (settings.page_owners, the record's owner, N21).
          assigneeId:
            type === "note" || !owner || owner.id === defaults?.assigneeId
              ? null
              : owner.id,
          dueAt:
            type === "note" || !due
              ? null
              : dueChanged(due, defaults?.dueAt ?? null),
          mentions,
          high: type !== "note" && type !== "escalation" && high,
        });
        onStarted(threadId);
        setType("note");
        setOwner(null);
        setHigh(false);
      }
      setText("");
      clearDraft(viewer.personId, draftKey);
      setPicked(new Map());
      setAttachments([]);
      if (typingOn) setTyping(typingOn, false);
    } catch (e) {
      setError(
        e instanceof ThreadsError
          ? e.message
          : "That did not work. Your text is still here. Try again.",
      );
    } finally {
      setSending(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (mention && options.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setHighlight(
          (h) =>
            (h + (event.key === "ArrowDown" ? 1 : options.length - 1)) %
            options.length,
        );
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        pickMention(options[highlight]);
        return;
      }
      if (event.key === "Escape") {
        // Closes the popover only, not the window.
        event.preventDefault();
        event.stopPropagation();
        setMention(null);
        return;
      }
    }
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      void submit(event.ctrlKey || event.metaKey);
    }
  }

  async function onFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    if (!replyThread || files.length === 0) return;
    if (attachments.length + files.length > MAX_ATTACHMENTS) {
      setError(`Up to ${MAX_ATTACHMENTS} files on one message.`);
      return;
    }
    setUploading(true);
    try {
      const added: Attachment[] = [];
      for (const file of files)
        added.push(await uploadAttachment(replyThread.id, file));
      setAttachments((list) => [...list, ...added]);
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

  const closed = mode === "reply" && replyThread !== null && !actions?.reply;

  // Focus starts in the composer (docs/03 §2, review D-2). The textarea is
  // disabled until the remark's rights arrive, so focus it once it is
  // enabled, once per mode, and never pull focus back after that.
  const focusedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!autoFocus || closed || focusedFor.current === mode) return;
    focusedFor.current = mode;
    textarea.current?.focus({ preventScroll: true });
  }, [autoFocus, closed, mode]);
  const listId = `${id}-mentions`;
  const hint =
    mode === "new"
      ? "Write the remark. Enter sends, Shift+Enter adds a line."
      : "Message. Enter sends, Shift+Enter adds a line.";

  return (
    <div className="bg-card border-t px-3 pt-2 pb-3">
      {mode === "reply" && replyThread ? (
        <div className="mb-2 flex items-center gap-2">
          <p className="border-primary text-muted-foreground min-w-0 flex-1 truncate border-l-[3px] pl-2 text-xs">
            Replying to {replyLabel(replyThread, people)}
          </p>
          <button
            type="button"
            onClick={() => onMode("new")}
            className="text-link hover:bg-accent inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium"
          >
            <Plus aria-hidden="true" className="size-3.5" />
            New remark
          </button>
        </div>
      ) : null}

      {mode === "new" ? (
        <fieldset className="mb-2 space-y-2">
          <legend className="sr-only">New remark</legend>
          <div
            role="radiogroup"
            aria-label="Type"
            className="flex flex-wrap gap-1.5"
          >
            {THREAD_TYPES.map((t) => {
              const allowed = t === "note" || canStartTyped;
              return (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={type === t}
                  disabled={!allowed}
                  onClick={() => setType(t)}
                  className={cn(
                    "h-8 rounded-full border px-3 text-xs font-medium",
                    type === t
                      ? "bg-selected text-link border-transparent"
                      : "text-foreground border-[var(--hl2)]",
                    !allowed && "cursor-not-allowed opacity-50",
                  )}
                >
                  {enumLabel("thread_type", t)}
                </button>
              );
            })}
          </div>
          {!canStartTyped ? (
            <p className="text-muted-foreground text-xs">
              You can add notes and reply here. Remarks with an owner and a
              reply-by are started by managers, team leads, account managers and
              HR.
            </p>
          ) : null}
          {type !== "note" ? (
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-muted-foreground text-xs" id={`${id}-to`}>
                  To
                </span>
                {ownerSearch === null ? (
                  <div
                    className="flex items-center gap-2"
                    aria-labelledby={`${id}-to`}
                  >
                    <span
                      className="truncate font-medium"
                      data-testid="remark-owner"
                    >
                      {owner?.name ?? "No owner yet"}
                    </span>
                    <button
                      type="button"
                      className="text-link text-xs font-medium underline underline-offset-4"
                      onClick={() => setOwnerSearch("")}
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <input
                      autoFocus
                      aria-labelledby={`${id}-to`}
                      value={ownerSearch}
                      onChange={(e) => setOwnerSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          e.preventDefault();
                          e.stopPropagation();
                          setOwnerSearch(null);
                        }
                      }}
                      placeholder="Search people"
                      className="bg-background h-8 w-full rounded-md border px-2 text-sm"
                    />
                    {ownerOptions.length > 0 ? (
                      <ul className="bg-popover absolute z-10 mt-1 max-h-48 w-full overflow-auto rounded-md border shadow-lg">
                        {ownerOptions.map((p) => (
                          <li key={p.id}>
                            <button
                              type="button"
                              disabled={!p.canSee}
                              onClick={() => {
                                setOwner({ id: p.id, name: p.name });
                                setOwnerSearch(null);
                              }}
                              className="hover:bg-accent flex w-full flex-col px-2 py-1.5 text-left text-sm disabled:cursor-not-allowed"
                            >
                              <span>{p.name}</span>
                              <span className="text-muted-foreground text-xs">
                                {p.canSee ? p.roleLabel : cannotSeeLine(p.name)}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                )}
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-muted-foreground text-xs">Reply by</span>
                <input
                  type="date"
                  value={due}
                  onChange={(e) => setDue(e.target.value)}
                  className="bg-background h-8 rounded-md border px-2 text-sm"
                />
              </label>
              {type !== "escalation" ? (
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={high}
                    onChange={(e) => setHigh(e.target.checked)}
                  />
                  High priority
                </label>
              ) : (
                <p className="text-muted-foreground text-xs">
                  An escalation is always urgent.
                </p>
              )}
            </div>
          ) : null}
          <div
            className="bg-surface-2 rounded-lg border px-3 py-2 text-xs"
            aria-live="polite"
          >
            {type === "note" ? (
              <p>A note tells nobody, except the people you mention.</p>
            ) : owner ? (
              <>
                <p data-testid="who-is-told">
                  {type === "escalation" && manager
                    ? `${owner.name} and their manager ${manager} are told at once, in the app and by push.`
                    : `${owner.name} is told at once, in the app and by push${defaults?.dueAt ? `, with a reply-by of ${dueText(due, defaults.dueAt)}` : ""}.`}
                </p>
                {preview ? (
                  <p className="mt-1">
                    <span className="text-muted-foreground">
                      Their notification:{" "}
                    </span>
                    <span
                      data-testid="notification-preview"
                      className="font-medium"
                    >
                      {preview}
                    </span>
                  </p>
                ) : null}
              </>
            ) : (
              <p>
                Pick who this remark is for. There is no default owner here.
              </p>
            )}
          </div>
          {replyThread ? (
            <button
              type="button"
              onClick={() => onMode("reply")}
              className="text-muted-foreground text-xs underline underline-offset-4"
            >
              Back to replying
            </button>
          ) : null}
        </fieldset>
      ) : null}

      {/* Nothing is said until the remark's rights are here. */}
      {closed && actions ? (
        <p className="text-muted-foreground mb-2 text-xs">
          This remark is{" "}
          {enumLabel("thread_status", replyThread!.status).toLowerCase()}.{" "}
          {actions?.reopen
            ? "Reopen it to reply, or start a new remark."
            : "Start a new remark to carry on."}
        </p>
      ) : null}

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
                  setAttachments((list) => list.filter((x) => x !== a))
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
        {mode === "reply" && replyThread && !closed ? (
          <>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              onChange={(e) => void onFiles(e)}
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
          ref={(el) => {
            textarea.current = el;
            if (inputRef) inputRef.current = el;
          }}
          value={text}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onBlur={() => setTimeout(() => setMention(null), 150)}
          disabled={closed}
          rows={1}
          aria-label={mode === "new" ? "New remark" : "Message"}
          aria-describedby={`${id}-hint`}
          aria-autocomplete="list"
          aria-controls={mention ? listId : undefined}
          placeholder={hint}
          className="bg-background max-h-40 min-h-10 flex-1 resize-none rounded-[20px] border px-4 py-2 text-sm leading-[1.45] disabled:opacity-60"
        />
        <button
          type="button"
          onClick={() => void submit(false)}
          disabled={closed || sending || text.trim().length === 0}
          className="bg-primary text-primary-foreground flex size-10 shrink-0 items-center justify-center rounded-full disabled:opacity-50"
        >
          {sending ? (
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          ) : (
            <SendHorizontal aria-hidden="true" className="size-4" />
          )}
          <span className="sr-only">
            {mode === "new" ? "Start remark" : "Send"}
          </span>
        </button>
        {mention && options.length > 0 ? (
          <ul
            id={listId}
            role="listbox"
            aria-label="People to mention"
            className="bg-popover absolute bottom-12 left-0 z-10 max-h-56 w-72 overflow-auto rounded-lg border p-1 shadow-lg"
          >
            {options.map((o, i) => (
              <li
                key={o.id}
                role="option"
                aria-selected={i === highlight}
                aria-disabled={!o.canSee}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pickMention(o);
                }}
                className={cn(
                  "flex cursor-pointer flex-col rounded-md px-2 py-1.5 text-sm",
                  i === highlight && "bg-accent",
                  !o.canSee && "opacity-70",
                )}
              >
                <span>{o.name}</span>
                <span className="text-muted-foreground text-xs">
                  {o.canSee ? o.roleLabel : cannotSeeLine(o.name)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div
        id={`${id}-hint`}
        className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1"
      >
        {error ? (
          <p role="alert" className="text-status-critical text-xs font-medium">
            {error}
          </p>
        ) : told ? (
          <p className="text-muted-foreground text-xs" data-testid="told-line">
            {told}
          </p>
        ) : null}
        {text.length >= COUNTER_FROM ? (
          <p
            className={cn(
              "ml-auto text-xs tabular-nums",
              text.length > SOFT_LIMIT
                ? "text-status-attention"
                : "text-tertiary",
            )}
          >
            {text.length.toLocaleString("en-IN")} /{" "}
            {SOFT_LIMIT.toLocaleString("en-IN")}
          </p>
        ) : null}
      </div>

      {mode === "reply" && replyThread && actions ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {actions.markDone ? (
            <ActionButton
              action="done_check"
              label="Mark done"
              busy={busyAction}
              onAction={onAction}
            />
          ) : null}
          {actions.resolve ? (
            <ActionButton
              action="resolved"
              label="Resolve"
              busy={busyAction}
              onAction={onAction}
            />
          ) : null}
          {actions.notDone ? (
            <ActionButton
              action="reopened"
              label="Not done"
              busy={busyAction}
              onAction={onAction}
            />
          ) : null}
          {actions.reopen ? (
            <ReopenAction busy={busyAction} onAction={onAction} />
          ) : null}
          {actions.cancel ? (
            <ActionButton
              action="cancelled"
              label="Cancel remark"
              busy={busyAction}
              onAction={onAction}
            />
          ) : null}
          {actions.watch ? (
            <ActionButton
              action="watch"
              label="Watch"
              busy={busyAction}
              onAction={onAction}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ActionButton({
  action,
  label,
  busy,
  onAction,
}: {
  action: StatusAction;
  label: string;
  busy: StatusAction | null;
  onAction: (action: StatusAction) => Promise<boolean>;
}) {
  return (
    <button
      type="button"
      disabled={busy !== null}
      onClick={() => void onAction(action)}
      className="h-8 rounded-full border border-[var(--hl2)] px-3 text-xs font-medium hover:bg-[var(--s3)] disabled:opacity-50"
    >
      {busy === action ? "Saving…" : label}
    </button>
  );
}

/**
 * Reopen with an optional reason (P1-T15, from the P1-T10 review): the first
 * click asks for the reason, which is posted as a message in the remark
 * after it reopens. Leaving it empty reopens without one. What was typed stays
 * in the form until the reopen succeeds (G-15: typed input is never lost); on
 * a failure the window shows why and the form stays open. Focus goes back to
 * the Reopen button after Cancel and after a reopen.
 */
export function ReopenAction({
  busy,
  onAction,
}: {
  busy: StatusAction | null;
  onAction: (action: StatusAction, reason?: string) => Promise<boolean>;
}) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = () => {
    setAsking(false);
    setReason("");
    // The button renders again on the next frame; it may be gone once the remark is open.
    requestAnimationFrame(() => buttonRef.current?.focus());
  };
  if (!asking) {
    return (
      <button
        ref={buttonRef}
        type="button"
        disabled={busy !== null}
        onClick={() => setAsking(true)}
        className="h-8 rounded-full border border-[var(--hl2)] px-3 text-xs font-medium hover:bg-[var(--s3)] disabled:opacity-50"
      >
        Reopen
      </button>
    );
  }
  return (
    <form
      aria-label="Reopen this remark"
      className="flex w-full flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const text = reason.trim();
        void onAction("reopened", text === "" ? undefined : text).then((ok) => {
          if (ok) close();
        });
      }}
    >
      <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs font-medium">
        Reason for reopening (optional)
        <input
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={500}
          autoFocus
          className="bg-background h-8 rounded-lg border px-2 text-sm font-normal"
        />
      </label>
      <button
        type="submit"
        disabled={busy !== null}
        className="h-8 rounded-full border border-[var(--hl2)] px-3 text-xs font-medium hover:bg-[var(--s3)] disabled:opacity-50"
      >
        {busy === "reopened" ? "Saving…" : "Reopen"}
      </button>
      <button
        type="button"
        onClick={close}
        className="h-8 rounded-full px-3 text-xs font-medium hover:bg-[var(--s3)]"
      >
        Cancel
      </button>
    </form>
  );
}

function replyLabel(
  thread: ThreadRow,
  people: ReadonlyMap<string, PersonInfo>,
): string {
  const kind = enumLabel("thread_type", thread.type).toLowerCase();
  return `the ${kind}${thread.assignee_id ? ` for ${people.get(thread.assignee_id)?.name ?? "its owner"}` : ""}`;
}

/** "YYYY-MM-DD" of an instant in IST, for a date input. */
export function istDateInput(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
  return parts;
}

/** The reply-by to send: null keeps the database's default; a changed day is that day at 7:30 pm IST, when the office closes (Q-12). */
export function dueChanged(
  day: string,
  defaultIso: string | null,
): string | null {
  if (defaultIso && istDateInput(defaultIso) === day) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return `${day}T19:30:00+05:30`;
}

function dueText(day: string, defaultIso: string): string {
  const iso = dueChanged(day, defaultIso) ?? defaultIso;
  return `${formatDate(iso)}, ${formatTime(iso)}`;
}
