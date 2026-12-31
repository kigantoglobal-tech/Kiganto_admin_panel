"use client";

import { Dialog } from "@base-ui/react/dialog";
import { type RefObject, useRef } from "react";
import { ChatView } from "./ChatView";

export interface OpenChat {
  chatId: string;
  messageId: string | null;
}

/** A chat opened from a toast: in the middle of the page the person is on, as a remark is (G-15). */
export function ChatWindow({
  chat,
  opener,
  onClose,
}: {
  chat: OpenChat | null;
  opener: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const composer = useRef<HTMLTextAreaElement | null>(null);
  const popup = useRef<HTMLDivElement | null>(null);
  return (
    <Dialog.Root
      open={chat !== null}
      modal="trap-focus"
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/20 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup
          ref={popup}
          finalFocus={opener}
          initialFocus={() => composer.current ?? popup.current}
          className="bg-card text-card-foreground fixed inset-x-0 bottom-0 z-50 flex h-[90vh] flex-col overflow-hidden rounded-t-2xl border shadow-2xl transition-[opacity,translate] outline-none data-ending-style:opacity-0 data-starting-style:opacity-0 sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:h-[min(700px,calc(100vh-2rem))] sm:w-[540px] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
        >
          {chat ? (
            <ChatView
              key={chat.chatId}
              chatId={chat.chatId}
              messageId={chat.messageId}
              onClose={onClose}
              TitleAs={Dialog.Title}
              composerRef={composer}
            />
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
