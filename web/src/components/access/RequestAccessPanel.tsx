import Link from "next/link";
import type { ReactNode } from "react";
import { NoAccess } from "@/components/data/NoAccess";
import { createClient } from "@/lib/supabase/server";
import { RequestAccessForm } from "./RequestAccessForm";

export interface RequestAccessPanelProps {
  scopeType: "brand" | "project";
  /** The brand slug or project code from the URL (or an id). */
  reference: string;
  /** Links under the panel, e.g. back to the list. */
  actions?: ReactNode;
  /**
   * False for the Portal Admin, who never asks for brand or project access
   * (docs/04 §1; the database refuses it too): the plain panel, no form.
   */
  canRequest?: boolean;
  headingLevel?: 1 | 2;
}

const NOUN = { brand: "brand", project: "project" } as const;

/**
 * The no-access panel for a brand or project the person cannot see, with
 * "Request access" (docs/02 F17). It asks public.access_target, which says
 * whether a request is already waiting and who decides. The record's name is
 * not sent while the person cannot see it (P1-T10 N3 and Q5): the panel says
 * "this brand", and access_target returns only the slug or code that was
 * opened. TODO(F17-name): docs/02 shows the name; the owner decides. Server
 * only: the caller has already called requireMe(). The panel is the same
 * whether or not the brand exists (security L-3): no id is sent, and the form
 * asks by the reference.
 */
export async function RequestAccessPanel({
  scopeType,
  reference,
  actions,
  headingLevel = 2,
  canRequest = true,
}: RequestAccessPanelProps) {
  if (!canRequest) {
    return (
      <NoAccess
        headingLevel={headingLevel}
        title={`You do not have access to this ${NOUN[scopeType]}`}
        actions={actions}
      >
        This {NOUN[scopeType]} is not shared with you. The Portal Admin role
        looks after the system and does not open brands or projects.
      </NoAccess>
    );
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("access_target", {
    p_scope_type: scopeType,
    p_ref: reference,
  });
  const target = error ? null : (data?.[0] ?? null);

  if (!target) {
    return (
      <NoAccess
        headingLevel={headingLevel}
        title={`You do not have access to this ${NOUN[scopeType]}`}
        actions={actions}
      >
        {error
          ? "We could not check your access just now. Try again in a moment."
          : `The ${NOUN[scopeType]} is not shared with you, or it does not exist. Ask your team lead if you need it.`}
      </NoAccess>
    );
  }

  if (target.has_access) {
    return (
      <NoAccess
        headingLevel={headingLevel}
        title={`You now have access to ${target.label}`}
        actions={
          <Link
            href={
              scopeType === "brand"
                ? `/brands/${encodeURIComponent(reference)}`
                : `/projects/${encodeURIComponent(reference)}`
            }
            className="text-link text-sm font-medium underline underline-offset-4"
          >
            Open {target.label}
          </Link>
        }
      >
        Reload the page to see it.
      </NoAccess>
    );
  }

  return (
    <NoAccess
      headingLevel={headingLevel}
      title={`You do not have access to this ${NOUN[scopeType]}`}
      actions={actions}
      request={
        <RequestAccessForm
          scopeType={scopeType}
          reference={reference}
          label={`this ${NOUN[scopeType]}`}
          approverName={target.approver_name}
          pendingRequestId={target.pending_request_id}
          pendingSince={target.pending_since}
          openRequests={target.open_requests ?? 0}
        />
      }
    >
      This {NOUN[scopeType]} is not shared with you. Ask for access and say why;
      the person who approves it sets how long it lasts.
    </NoAccess>
  );
}
