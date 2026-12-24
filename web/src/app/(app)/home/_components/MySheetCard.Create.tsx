"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { createMySheet } from "./MySheetCard.actions";

/** "Create my Google Sheet" (P1-T22): asks for the person's own sheet; ready within 15 minutes. */
export function MySheetCreate() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1">
      <div>
        <Button
          type="button"
          size="sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setMessage(null);
            const r = await createMySheet();
            setBusy(false);
            if (!r.ok) {
              setMessage(r.message);
              return;
            }
            router.refresh();
          }}
        >
          Create my Google Sheet
        </Button>
      </div>
      {message ? (
        <p role="alert" className="text-destructive text-sm">
          {message}
        </p>
      ) : null}
    </div>
  );
}
