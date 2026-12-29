/**
 * Whether reading the page again could take something out of somebody's hands:
 * text that is not saved, or a window, menu or list that is open. A page may
 * fill a form again when its record changed (Filled.tsx, `key={seen}`), so it
 * is not read while a form of it holds something.
 */

/** A form that only filters: its address is a page. A form that saves has an action of React's, or none. */
function isFilter(form: HTMLFormElement): boolean {
  return (
    (form.getAttribute("action") ?? "").startsWith("/") ||
    form.getAttribute("role") === "search"
  );
}

/** Differs from what the page put into it. */
function isChanged(field: Element): boolean {
  if (field instanceof HTMLTextAreaElement)
    return field.value !== field.defaultValue;
  if (field instanceof HTMLSelectElement) {
    const options = [...field.options];
    // Without a chosen default the browser takes the first one.
    if (!field.multiple && !options.some((o) => o.defaultSelected))
      return field.selectedIndex > 0;
    return options.some((o) => o.selected !== o.defaultSelected);
  }
  if (field instanceof HTMLInputElement) {
    if (["hidden", "submit", "button", "reset", "image"].includes(field.type))
      return false;
    if (field.type === "checkbox" || field.type === "radio")
      return field.checked !== field.defaultChecked;
    if (field.type === "file") return (field.files?.length ?? 0) > 0;
    return field.value !== field.defaultValue;
  }
  return false;
}

/** Next keeps the last pages in the document, hidden: what is typed there is not on this page, and a reading of this one leaves it alone. */
const isShown = (form: HTMLFormElement): boolean =>
  form.isConnected && (form.checkVisibility?.() ?? true);

/** What stands in the form, to see whether it is still what it was. */
function contents(form: HTMLFormElement): string {
  return JSON.stringify(
    [...form.elements].map((field) =>
      field instanceof HTMLInputElement
        ? [field.value, field.checked, field.files?.length ?? 0]
        : field instanceof HTMLTextAreaElement
          ? field.value
          : field instanceof HTMLSelectElement
            ? [...field.selectedOptions].map((o) => o.value)
            : null,
    ),
  );
}

interface Touched {
  /** As it was when somebody went into it; null when that was not seen. */
  before: string | null;
  sent: boolean;
}

export interface Hands {
  /** Something would be disturbed now. */
  busy: () => boolean;
  /** A form holds something that is not saved, whatever window is open. */
  holds: () => boolean;
  /** Another page: only a form that still holds something is remembered, for when its page is shown again. */
  forget: () => void;
  stop: () => void;
}

/**
 * Watches the page's own part (`main`). React writes what is typed into a
 * controlled field back as its default, so such a field never looks changed:
 * a form somebody went into is compared with what it held then, until it was
 * sent and nothing in it says that this failed.
 */
export function watchHands(main: () => HTMLElement | null): Hands {
  let touched = new Map<HTMLFormElement, Touched>();
  const formOf = (event: Event) => {
    const field = event.target;
    if (!(field instanceof Element) || !main()?.contains(field)) return null;
    const form = field.closest("form");
    return form && !isFilter(form) ? form : null;
  };
  const onEnter = (event: Event) => {
    const form = formOf(event);
    if (form && !touched.has(form))
      touched.set(form, { before: contents(form), sent: false });
  };
  const onInput = (event: Event) => {
    const form = formOf(event);
    if (!form) return;
    const was = touched.get(form);
    touched.set(form, { before: was?.before ?? null, sent: false });
  };
  const onSent = (event: Event) => {
    const was =
      event.target instanceof HTMLFormElement && touched.get(event.target);
    if (was) was.sent = true;
  };
  const holds = (form: HTMLFormElement, was: Touched) => {
    if (
      was.sent &&
      !form.querySelector('[role="alert"]:not(:empty), [aria-invalid="true"]')
    )
      return false;
    return contents(form) !== was.before;
  };
  const events = [
    ["focusin", onEnter],
    ["input", onInput],
    ["change", onInput],
    ["submit", onSent],
  ] as const;
  for (const [name, listener] of events)
    document.addEventListener(name, listener, true);
  const holdsAny = () => {
    const page = main();
    if (!page) return false;
    for (const [form, was] of touched) {
      if (form.isConnected && !isShown(form)) continue;
      if (form.isConnected && holds(form, was)) return true;
      // Sent, gone or as it was: the next time somebody goes into it counts anew.
      if (!form.contains(document.activeElement)) touched.delete(form);
    }
    return [...page.querySelectorAll("form")].some(
      (form) =>
        !isFilter(form) && isShown(form) && [...form.elements].some(isChanged),
    );
  };
  return {
    busy: () =>
      document.querySelector(
        '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
      ) !== null || holdsAny(),
    holds: holdsAny,
    forget: () => {
      touched = new Map(
        [...touched].filter(
          ([form, was]) =>
            form.isConnected && was.before !== null && holds(form, was),
        ),
      );
    },
    stop: () => {
      for (const [name, listener] of events)
        document.removeEventListener(name, listener, true);
    },
  };
}
