"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useRef } from "react";
import { useAlerts } from "./AlertsProvider";
import { AlertView } from "./AlertView";

/**
 * The alert window (docs/09 §5 AlertPopover): the sister of the remark window,
 * in the same place and size, with the same Escape, backdrop and focus. Focus
 * starts on the window, so a screen reader says its title first, and goes back
 * to what opened it.
 */
export function AlertPopover() {
  const { open, opener, openAlert, closeAlert } = useAlerts();
  const popup = useRef<HTMLDivElement | null>(null);
  return (
    <Dialog.Root
      open={open !== null}
      modal="trap-focus"
      onOpenChange={(next) => {
        if (!next) closeAlert();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/20 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup
          ref={popup}
          data-alert-window=""
          finalFocus={opener}
          initialFocus={popup}
          className="bg-card text-card-foreground fixed inset-x-0 bottom-0 z-50 flex h-[90vh] flex-col overflow-hidden rounded-t-2xl border shadow-2xl transition-[opacity,translate] outline-none data-ending-style:opacity-0 data-starting-style:opacity-0 sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:h-[min(700px,calc(100vh-2rem))] sm:w-[540px] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
        >
          {open ? (
            <AlertView
              key={open.id}
              alertId={open.id}
              outline={open.fromLink}
              onClose={closeAlert}
              onOpenOther={(id) => openAlert(id, { opener: opener.current })}
              TitleAs={Dialog.Title}
            />
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
