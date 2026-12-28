"use client";

import { MessageSquare } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { useThreads } from "@/components/threads/PopoverProvider";
import { chatMeta } from "@/components/threads/ThreadBadge";
import { Button } from "@/components/ui/button";

/**
 * The remarks of a deal, always in view: the Business Head and the Founder
 * write theirs here (Q-15, 2026-12-25). Their notification links to
 * ?tab=remarks, which opens the remarks at once.
 */
export function DealRemarks({
  id,
  code,
  company,
  openNow,
  label = "Read or write remarks",
}: {
  id: string;
  code: string;
  company: string;
  openNow: boolean;
  label?: string;
}) {
  const { openChat } = useThreads();
  const button = useRef<HTMLButtonElement>(null);
  const target = useMemo(() => {
    const key = {
      recordType: "opportunity",
      recordId: id,
      pageKey: null,
      anchor: null,
    };
    return {
      key,
      meta: chatMeta(key, {
        label: company,
        startPageKey: "sales",
        goTo: `/sales/${encodeURIComponent(code)}`,
      }),
    };
  }, [id, code, company]);
  const opened = useRef(false);
  useEffect(() => {
    if (!openNow || opened.current) return;
    opened.current = true;
    openChat(target, button.current);
  }, [openNow, openChat, target]);
  return (
    <Button
      ref={button}
      type="button"
      variant="outline"
      onClick={() => openChat(target, button.current)}
    >
      <MessageSquare aria-hidden="true" />
      {label}
    </Button>
  );
}
