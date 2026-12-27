import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";

/** A contract that no deal of the panel made: the client was there before the panel. */
export interface LooseContract {
  id: string;
  number: string | null;
  status: EnumValue<"contract_status">;
  start_on: string;
  end_on: string | null;
  term_months: number | null;
  monthly_fee: number | null;
  one_time_fee: number | null;
  pricing_model: EnumValue<"pricing_model">;
  performance_terms: unknown;
  gst_rate: number | null;
  payment_terms_days: number | null;
  end_decided_at: string | null;
  ended_at: string | null;
  updated_at: string;
  lines: LooseLine[];
}

export interface LooseLine {
  id: string;
  contract_id: string;
  service_name: string | null;
  monthly_fee: number | null;
  one_time_fee: number | null;
  start_on: string | null;
  end_on: string | null;
  updated_at: string;
}

/** The brand's contracts without a deal, with their services, as the signed-in person; null when the read failed. */
export async function loadLooseContracts(
  brandId: string,
): Promise<LooseContract[] | null> {
  await requireMe();
  const supabase = await createClient();
  const contracts = await supabase
    .from("contracts_public")
    .select(
      "id, number, status, start_on, end_on, term_months, monthly_fee, one_time_fee, pricing_model, performance_terms, gst_rate, payment_terms_days, end_decided_at, ended_at, updated_at",
    )
    .eq("brand_id", brandId)
    .is("opportunity_id", null)
    .neq("status", "cancelled")
    .order("start_on", { ascending: false })
    .limit(100);
  if (contracts.error || !contracts.data) return null;
  const rows = contracts.data as unknown as Omit<LooseContract, "lines">[];
  if (rows.length === 0) return [];
  const lines = await supabase
    .from("contract_services_public")
    .select(
      "id, contract_id, service_name, monthly_fee, one_time_fee, start_on, end_on, updated_at",
    )
    .in(
      "contract_id",
      rows.map((row) => row.id),
    )
    .order("service_name")
    .limit(1000);
  if (lines.error || !lines.data) return null;
  const all = lines.data as unknown as LooseLine[];
  return rows.map((row) => ({
    ...row,
    lines: all.filter((line) => line.contract_id === row.id),
  }));
}

/** Which fee its running services do not add up to; a service without a fee does not count. */
export function feesApart(
  contract: Pick<LooseContract, "monthly_fee" | "one_time_fee" | "lines">,
  today: string,
): { fee: "monthly" | "one-time"; lines: number; contract: number }[] {
  const running = contract.lines.filter(
    (line) => line.end_on === null || line.end_on >= today,
  );
  const sum = (name: "monthly_fee" | "one_time_fee") => {
    const fees = running.flatMap((line) => line[name] ?? []);
    return fees.length > 0 ? fees.reduce((a, b) => a + b, 0) : null;
  };
  return (
    [
      ["monthly", "monthly_fee"],
      ["one-time", "one_time_fee"],
    ] as const
  ).flatMap(([fee, name]) => {
    const lines = sum(name);
    const own = contract[name];
    return lines !== null && own !== null && lines !== own
      ? [{ fee, lines, contract: own }]
      : [];
  });
}
