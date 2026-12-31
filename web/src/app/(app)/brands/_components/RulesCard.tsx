import { Section } from "@/components/data/Section";
import type { AppRole } from "@/lib/enums";
import { formatRupees } from "@/lib/format";
import { isTop } from "@/lib/top";
import type { Json } from "../../admin/settings/_lib/settings";
import { readRules } from "../_lib/list-model";
import { RulesForm } from "./RulesForm";

/**
 * The two smallest amounts (P:1304, settings.billing_rules, Q-15). The Founder
 * and the Business Head change them here or in Settings; the others read them.
 */
export function RulesCard({
  role,
  value,
}: {
  role: AppRole;
  /** As stored; null: not set, or not read. */
  value: Json | null;
}) {
  const rules = readRules(value);
  const amount = (paise: number | null) =>
    paise === null ? "Not set" : formatRupees(paise);
  return (
    <Section id="billing-rules" title="Billing rules">
      {!rules ? (
        <p role="alert" className="text-sm">
          The billing rules could not be loaded. Try again in a moment.
        </p>
      ) : isTop(role) ? (
        <RulesForm value={JSON.stringify(value)} />
      ) : (
        <>
          <ul className="flex flex-col gap-1.5 text-sm">
            <li>
              Minimum for each branch, a month: <b>{amount(rules.monthly)}</b>
            </li>
            <li>
              Minimum for a sales deed: <b>{amount(rules.deed)}</b>
            </li>
          </ul>
          <p className="text-muted-foreground text-[13px]">
            The Founder or the Business Head can change these.
          </p>
        </>
      )}
      <p className="text-muted-foreground text-[13px]">
        What is smaller is marked on brands and deals. It blocks nothing.
      </p>
    </Section>
  );
}
