"use client";

import { MessageSquare } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChatsError, startDirectChat } from "./data";

/** Beside a person's name: opens the chat with them in the Inbox (Q-51). */
export function MessageButton({
  personId,
  name,
}: {
  personId: string;
  name: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            router.push(`/inbox?chat=${await startDirectChat(personId)}`);
          } catch (e) {
            setError(
              e instanceof ChatsError
                ? e.message
                : "The chat could not be started. Try again.",
            );
          } finally {
            setBusy(false);
          }
        }}
        className="text-link mt-1 inline-flex min-h-6 items-center gap-1 rounded text-xs font-medium underline-offset-4 hover:underline disabled:opacity-50 pointer-coarse:min-h-10"
      >
        <MessageSquare aria-hidden="true" className="size-3.5" />
        Message<span className="sr-only"> {name}</span>
      </button>
      {error ? (
        <span role="alert" className="text-status-critical block text-xs">
          {error}
        </span>
      ) : null}
    </>
  );
}
