"use client";

import { Save, Unplug } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { disconnect, saveConnection, type SaveResult } from "../actions";
import {
  type Connection,
  editProblem,
  type Source,
} from "../_lib/integrations";

const field = "bg-background h-9 w-full rounded-lg border px-2";

/** The expiry as the date input wants it: the day in India. */
function expiryDay(expiresAt: string | null): string {
  if (expiresAt === null) return "";
  return new Date(Date.parse(expiresAt) + 5.5 * 3_600_000)
    .toISOString()
    .slice(0, 10);
}

/**
 * Sets up one source: the account, the name its token has in Vault, and when
 * the token expires. There is no field for a token or a password (G-07).
 */
export function ConnectionForm({
  source,
  name,
  connection,
}: {
  source: Source;
  name: string;
  connection: Connection | null;
}) {
  const router = useRouter();
  const ids = {
    account: useId(),
    secret: useId(),
    hint: useId(),
    expires: useId(),
  };
  const connected = Boolean(connection?.secret_ref);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [busy, startTransition] = useTransition();
  // Where the keyboard goes when the button that was pressed is gone.
  const focusNext = useRef<"question" | "disconnect" | "message" | null>(null);
  const question = useRef<HTMLParagraphElement>(null);
  const disconnectButton = useRef<HTMLButtonElement>(null);
  const answer = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const to = {
      question: question.current,
      disconnect: disconnectButton.current,
      message: answer.current,
    };
    if (focusNext.current && to[focusNext.current]) {
      to[focusNext.current]?.focus();
      focusNext.current = null;
    }
  });

  function run(action: () => Promise<SaveResult>, done: string) {
    startTransition(async () => {
      const result = await action().catch(() => ({
        ok: false as const,
        message:
          "The server did not answer. What you typed is still here: try again in a moment.",
      }));
      setMessage(
        result.ok
          ? { tone: "ok", text: done }
          : { tone: "error", text: result.message },
      );
      if (result.ok) {
        focusNext.current = "message";
        setOpen(false);
        setConfirming(false);
        router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            setMessage(null);
          }}
          aria-label={`${connected ? "Change" : "Set up"} ${name}`}
        >
          {connected ? "Change" : "Set up"}
        </Button>
        {connected && !confirming ? (
          <Button
            ref={disconnectButton}
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              focusNext.current = "question";
              setMessage(null);
              setConfirming(true);
            }}
            aria-label={`Disconnect ${name}`}
          >
            <Unplug aria-hidden="true" />
            Disconnect
          </Button>
        ) : null}
      </div>
      {confirming && connection ? (
        <div
          role="group"
          aria-label={`Disconnect ${name}?`}
          className="flex flex-col gap-2 rounded-lg border p-3 text-sm"
        >
          <p ref={question} tabIndex={-1} className="outline-none">
            Syncing from {name} stops. What was already read stays. Remove the
            token from Supabase Vault as well.
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() =>
                run(() => disconnect(connection.id), "Disconnected.")
              }
            >
              Disconnect
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                focusNext.current = "disconnect";
                setConfirming(false);
              }}
            >
              Keep it
            </Button>
          </div>
        </div>
      ) : null}
      {open ? (
        <form
          aria-label={`${name} connection`}
          noValidate
          className="flex flex-col gap-3 rounded-lg border p-3 text-sm"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const edit = {
              provider: source.provider,
              id: connection?.id ?? null,
              accountRef: String(data.get("accountRef") ?? ""),
              secretRef: String(data.get("secretRef") ?? ""),
              expiresOn: String(data.get("expiresOn") ?? ""),
            };
            const problem = editProblem(edit);
            if (problem) {
              setMessage({ tone: "error", text: problem });
              return;
            }
            run(() => saveConnection(edit), "Saved.");
          }}
        >
          {source.account ? (
            <div className="flex flex-col gap-1">
              <label htmlFor={ids.account} className="font-medium">
                {source.accountLabel}
              </label>
              <input
                id={ids.account}
                name="accountRef"
                className={field}
                autoComplete="off"
                defaultValue={connection?.account_ref ?? ""}
              />
            </div>
          ) : null}
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.secret} className="font-medium">
              Name of the token in Vault
            </label>
            <input
              id={ids.secret}
              name="secretRef"
              className={field}
              autoComplete="off"
              spellCheck={false}
              aria-describedby={ids.hint}
              defaultValue={
                connection?.secret_ref ?? `integ_${source.provider}`
              }
            />
            <p id={ids.hint} className="text-muted-foreground text-xs">
              Add the token in Supabase, Integrations, Vault, under this name.
              Never paste a token or a password here.
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.expires} className="font-medium">
              Token expires on (leave empty if it does not)
            </label>
            <input
              id={ids.expires}
              name="expiresOn"
              type="date"
              className={field}
              defaultValue={expiryDay(connection?.token_expires_at ?? null)}
            />
          </div>
          <div>
            <Button type="submit" size="sm" disabled={busy}>
              <Save aria-hidden="true" />
              Save
            </Button>
          </div>
        </form>
      ) : null}
      {message ? (
        <p
          ref={answer}
          tabIndex={-1}
          role={message.tone === "error" ? "alert" : "status"}
          className={
            message.tone === "error"
              ? "text-status-critical text-sm"
              : "text-status-ok text-sm"
          }
        >
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
