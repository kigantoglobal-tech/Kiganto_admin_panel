import { requireMe } from "@/lib/auth/require-me";
import type { AppRole } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { istToday } from "../../../updates/_lib/dates";
import { Disclosure } from "../../_components/BrandForms";
import {
  canTakeBack,
  endsScopes,
  type LoadedScope,
  loadedScopes,
  SCOPE_COLUMNS,
  type ScopeRow,
} from "./DeliverablesModel";
import { ScopeForm } from "./ScopeForms";

/**
 * A client from before the panel (P5 loose ends C, docs/02 F6): where its plan
 * comes from and, for whoever loads one, ending it. Shown under This month,
 * and on the page of a deal of the same client.
 */
export function LoadedScopes({
  scopes,
  role,
  today,
  besideDeal,
}: {
  scopes: readonly LoadedScope[];
  role: AppRole;
  today: string;
  /** The SOW of a deal is in force too, so both are planned. */
  besideDeal: boolean;
}) {
  if (scopes.length === 0) return null;
  return (
    <ul className="flex flex-col gap-3" aria-label="Loaded from a file">
      {scopes.map((scope) => {
        const name = scope.contract ? `contract ${scope.contract}` : "this SOW";
        return (
          <li key={scope.id} className="flex flex-col gap-1 text-sm">
            <p className="max-w-2xl break-words">
              {`What ${name} covers was signed on ${formatDate(scope.signed_on)} and loaded from a file on ${formatDate(scope.imported_on)}. It counts from that day; earlier months are not shown.`}
              {scope.end_on
                ? ` Its last day is ${formatDate(scope.end_on)}.`
                : ""}
            </p>
            {besideDeal && !scope.end_on ? (
              <p className="max-w-2xl font-medium" data-both="">
                It still runs beside the SOW of a deal, so both are planned. If
                the deal replaces it, give it a last day.
                {endsScopes(role)
                  ? ""
                  : " The Business Head or the Founder does that."}
              </p>
            ) : null}
            {endsScopes(role) ? (
              <Disclosure label="End it or take it back" about={name}>
                <ScopeForm
                  current={{
                    id: scope.id,
                    end_on: scope.end_on,
                    version: scope.version,
                  }}
                  name={name}
                  canTakeBack={canTakeBack(scope.imported_on, today)}
                />
              </Disclosure>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** On a deal's page, once its client is known: null when nothing was loaded for that client. */
export async function DealScopes({ brandId }: { brandId: string }) {
  const me = await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("sows")
    .select(SCOPE_COLUMNS)
    .eq("brand_id", brandId)
    .eq("status", "signed")
    .not("imported_on", "is", null)
    .limit(50);
  if (error)
    return (
      <p role="status" className="text-sm">
        Whether an older scope of this client still runs could not be loaded.
        Look at the client&apos;s page, under This month.
      </p>
    );
  const today = istToday();
  const scopes = loadedScopes((data ?? []) as unknown as ScopeRow[], today);
  if (scopes.length === 0) return null;
  return (
    <section
      aria-labelledby="loaded-scopes"
      className="bg-card flex flex-col gap-3 rounded-xl border p-4"
    >
      <h2 id="loaded-scopes" className="text-base font-semibold">
        An older scope of this client still runs
      </h2>
      <LoadedScopes scopes={scopes} role={me.role} today={today} besideDeal />
    </section>
  );
}
