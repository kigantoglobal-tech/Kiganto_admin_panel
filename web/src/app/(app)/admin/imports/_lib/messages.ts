import { enumLabel } from "@/lib/enums";
import type { ErrorCode, ImportStatus } from "./contract";

/**
 * What the page says for each error (G-14: plain words). The function's own
 * `message` is not shown for HTTP errors: the gateway can answer 401 with its
 * own body, and these texts say what to do next in one voice. Row problems
 * (`errors`) are always shown exactly as the function wrote them.
 */
export interface ErrorText {
  title: string;
  detail: string;
}

export interface ErrorContext {
  /** "check" for validate, "apply" for apply. */
  step: "check" | "apply" | "cancel";
  status?: ImportStatus;
  retryAfterSeconds?: number;
}

/** "45 seconds", "1 minute", "10 minutes": rounded up to whole minutes from 60 s. */
export function waitText(seconds: number): string {
  const whole = Math.max(1, Math.ceil(seconds));
  if (whole < 60) return `${whole} second${whole === 1 ? "" : "s"}`;
  const minutes = Math.ceil(whole / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

export function errorText(code: ErrorCode, context: ErrorContext): ErrorText {
  const nothing =
    context.step === "apply" ? "Nothing was written." : "Nothing was recorded.";
  switch (code) {
    case "bad_request":
      return {
        title: "The upload could not be read",
        detail: `Choose the file again and retry. ${nothing}`,
      };
    case "unknown_sheet":
      return {
        title: "That sheet is not an import template",
        detail: "Pick a sheet from the list and upload its file.",
      };
    case "unauthorized":
    case "signed_out":
      return {
        title: "Your session has ended",
        detail: `Sign in again, then upload the file again. ${nothing}`,
      };
    case "sheet_not_allowed":
      return {
        title: "Your role may not load this sheet",
        detail:
          "HR loads people, private details, staff costs and holidays, Finance loads invoices, payments and staff costs, the leads and heads load brands and brand members, the Head of Sales also contracts and their services, the Founder and the Business Head load every sheet but private details, and only they what a client from before the panel has signed, and the Portal Admin loads the basic lists: units, departments, sectors, services and sign-in domains.",
      };
    case "not_uploader":
      return {
        title: "Only the person who uploaded this file can apply it",
        detail: "Ask them to apply it, or upload the file yourself.",
      };
    case "import_not_found":
      return {
        title: "This import was not found",
        detail: "It is not one you can see. Upload the file again to check it.",
      };
    case "import_not_ready": {
      const status = context.status
        ? enumLabel("import_status", context.status).toLowerCase()
        : "changed";
      return {
        title: "This import can no longer be applied",
        detail: `It is now ${status}. Only an import whose check passed can be applied. Upload the file again to check it. ${nothing}`,
      };
    }
    case "file_changed":
      return {
        title: "This file is not the one you checked",
        detail: `Check it again before applying. ${nothing}`,
      };
    case "import_busy":
      return {
        title: "Another import of yours is running",
        detail: `Try again in a moment, when it has finished. ${nothing} The import is still ready to apply.`,
      };
    case "apply_not_finished":
      return {
        title: "The apply did not finish",
        detail:
          "It was rolled back, so nothing was written. The import is still ready: apply it again.",
      };
    case "file_too_large":
      return {
        title: "The file is too large",
        detail:
          "A file may have at most 2,000 rows and 2,000,000 characters. Split it into smaller files.",
      };
    case "rate_limited":
      return {
        title: "Too many uploads in a short time",
        detail: `You can upload 12 files every 10 minutes. Try again in ${waitText(
          context.retryAfterSeconds ?? 60,
        )}. ${nothing}`,
      };
    case "outcome_unknown":
      return {
        title: "We could not confirm whether the rows were written",
        detail:
          "The answer was lost and the import could not be read back. Reload this page: the history shows whether it is applied or still ready.",
      };
    case "try_again":
      return {
        title: "Your session could not be checked just now",
        detail: `Try again in a moment. ${nothing}`,
      };
    case "timeout":
      return context.step === "apply"
        ? {
            title: "We could not confirm whether the rows were written",
            detail:
              "The import service did not answer in time. Look at the history below, and check the records before you upload this file again.",
          }
        : {
            title: "The check did not finish in time",
            detail:
              "Look at the history below. If the import shows as stalled, cancel it and upload the file again.",
          };
    case "unreachable":
      return context.step === "apply"
        ? {
            title: "The import service could not be reached",
            detail:
              "Look at the history below before trying again: if the import still shows as ready, nothing was written.",
          }
        : {
            title: "The import service could not be reached",
            detail: `Try again in a moment. ${nothing}`,
          };
    case "forbidden_origin":
      return {
        title: "The request was refused",
        detail: "Reload this page and try again.",
      };
    case "not_found":
    case "method_not_allowed":
    case "internal":
    case "bad_response":
      return context.step === "apply"
        ? {
            title: "Something went wrong",
            detail:
              "The import service had a problem. Look at the history below before you try again.",
          }
        : {
            title: "Something went wrong",
            detail: "The import service had a problem. Try again in a moment.",
          };
  }
}
