"use client";

import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useMemo,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { mentionCheck, searchPeople } from "./data";
import {
  cannotSeeLine,
  mentionQueryAt,
  mentionsInBody,
  type PersonInfo,
} from "./model";
import type { ChatTarget } from "./PopoverProvider";

export interface MentionOption extends PersonInfo {
  canSee: boolean;
}

/** Who a text may name, for the word after "@". */
export type FindPeople = (query: string) => Promise<MentionOption[]>;

/** On a record: people matching the word, each checked against the record (N13). */
export async function findForRecord(
  chat: ChatTarget,
  viewerId: string,
  query: string,
): Promise<MentionOption[]> {
  const people = (await searchPeople(query)).filter((p) => p.id !== viewerId);
  try {
    const answers = await mentionCheck(
      chat.key,
      chat.meta.pageKey,
      people.map((p) => p.id),
    );
    const can = new Map(answers.map((a) => [a.id, a.canSee]));
    return people.map((p) => ({ ...p, canSee: can.get(p.id) ?? false }));
  } catch {
    return people.map((p) => ({ ...p, canSee: false }));
  }
}

/**
 * "@" in a text (docs/03 §1, N13): the people `find` offers for the word. Used
 * by the composers and by the form that corrects a message. `find` stays the
 * same function from one drawing to the next. `known` holds the people the
 * text named already.
 */
export function useMentionPicker({
  find,
  text,
  setText,
  textarea,
  onError,
  known,
}: {
  find: FindPeople;
  text: string;
  setText: (text: string) => void;
  textarea: RefObject<HTMLTextAreaElement | null>;
  onError: (message: string | null) => void;
  known?: ReadonlyMap<string, string>;
}) {
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(
    () => new Map(known),
  );
  const [mention, setMention] = useState<{
    query: string;
    start: number;
  } | null>(null);
  const [found, setFound] = useState<MentionOption[]>([]);
  const [highlight, setHighlight] = useState(0);

  useEffect(() => {
    if (!mention) return;
    let live = true;
    const timer = setTimeout(async () => {
      const checked = await find(mention.query);
      if (live) {
        setFound(checked);
        setHighlight(0);
      }
    }, 150);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [mention, find]);

  const options = mention ? found : [];
  const mentions = useMemo(() => mentionsInBody(text, picked), [text, picked]);

  function pick(option: MentionOption) {
    if (!mention) return;
    if (!option.canSee) {
      onError(cannotSeeLine(option.name));
      return;
    }
    const before = text.slice(0, mention.start);
    const after = text.slice(mention.start + 1 + mention.query.length);
    setText(`${before}@${option.name} ${after.replace(/^\s+/, "")}`);
    setPicked((map) => new Map(map).set(option.id, option.name));
    setMention(null);
    onError(null);
    requestAnimationFrame(() => {
      const caret = before.length + option.name.length + 2;
      textarea.current?.focus({ preventScroll: true });
      textarea.current?.setSelectionRange(caret, caret);
    });
  }

  return {
    /** The list is open under the text. */
    open: mention !== null,
    options,
    highlight,
    /** The people the text names now. */
    mentions,
    nameOf: (id: string) => picked.get(id),
    /** After every change of the text. */
    follow: (value: string, caret: number | null) =>
      setMention(mentionQueryAt(value, caret ?? value.length)),
    pick,
    close: () => setMention(null),
    forget: () => setPicked(new Map()),
    /** True when the key was for the list. */
    onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
      if (options.length === 0) return false;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setHighlight(
          (h) =>
            (h + (event.key === "ArrowDown" ? 1 : options.length - 1)) %
            options.length,
        );
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        pick(options[highlight]);
        return true;
      }
      if (event.key === "Escape") {
        // Closes the list only, not the window.
        event.preventDefault();
        event.stopPropagation();
        setMention(null);
        return true;
      }
      return false;
    },
  };
}

export function MentionList({
  id,
  picker,
  className,
}: {
  id: string;
  picker: ReturnType<typeof useMentionPicker>;
  className?: string;
}) {
  if (picker.options.length === 0) return null;
  return (
    <ul
      id={id}
      role="listbox"
      aria-label="People to mention"
      className={cn(
        "bg-popover absolute left-0 z-10 max-h-56 w-72 max-w-full overflow-auto rounded-lg border p-1 shadow-lg",
        className,
      )}
    >
      {picker.options.map((o, i) => (
        <li
          key={o.id}
          role="option"
          aria-selected={i === picker.highlight}
          aria-disabled={!o.canSee}
          onMouseDown={(e) => {
            e.preventDefault();
            picker.pick(o);
          }}
          className={cn(
            "flex cursor-pointer flex-col rounded-md px-2 py-1.5 text-sm",
            i === picker.highlight && "bg-accent",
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
  );
}
