/**
 * The look of a form field. It lives outside the "use client" files on purpose: a server page that imports a plain value
 * from a client file gets a reference to it, not the value (src/client-values.test.ts).
 */
export const INPUT =
  "bg-card border-input text-foreground min-h-10 rounded-lg border px-3 py-[7px] text-base";
