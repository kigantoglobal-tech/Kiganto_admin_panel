"use client";

import { Check, Copy, Link2 } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { connectSheet } from "../actions";
import { useSheetAction } from "./useSheetAction";

/** Step 1 and 2: share the sheet with the panel's address, then paste its link. */
export function ConnectForm({ address }: { address: string }) {
  const id = useId();
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const { busy, run, message } = useSheetAction();
  return (
    <section
      aria-label="Connect a sheet"
      className="bg-card flex flex-col gap-4 rounded-xl border p-4 text-sm"
    >
      <h2 className="text-base font-semibold">Connect a sheet</h2>
      <ol className="flex list-decimal flex-col gap-3 pl-5">
        <li>
          Open the sheet in Google Sheets, choose <strong>Share</strong>, and
          add this address as <strong>Editor</strong>:
          <span className="mt-1 flex flex-wrap items-center gap-2">
            <code className="bg-muted rounded px-2 py-1 break-all">
              {address}
            </code>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                void navigator.clipboard?.writeText(address).then(
                  () => setCopied(true),
                  () => setCopied(false),
                )
              }
            >
              {copied ? (
                <Check aria-hidden="true" />
              ) : (
                <Copy aria-hidden="true" />
              )}
              {copied ? "Copied" : "Copy the address"}
            </Button>
          </span>
        </li>
        <li>
          <form
            noValidate
            aria-label="Link of the sheet"
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              run(
                () => connectSheet(link),
                "The sheet is being looked at. Its tabs appear below in a moment.",
                () => setLink(""),
              );
            }}
          >
            <label htmlFor={id}>
              Paste the link of the sheet, from the address bar of the browser
            </label>
            <span className="flex flex-wrap gap-2">
              <input
                id={id}
                type="url"
                autoComplete="off"
                spellCheck={false}
                value={link}
                onChange={(event) => setLink(event.target.value)}
                className="bg-background h-9 w-full min-w-0 flex-1 basis-64 rounded-lg border px-2"
              />
              <Button type="submit" size="sm" disabled={busy}>
                <Link2 aria-hidden="true" />
                Connect
              </Button>
            </span>
          </form>
        </li>
      </ol>
      {message}
    </section>
  );
}
