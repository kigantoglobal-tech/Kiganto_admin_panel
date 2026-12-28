"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** While a sheet is being looked at or taken over, the page reads its state again every few seconds. */
export function KeepLooking() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 4_000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
