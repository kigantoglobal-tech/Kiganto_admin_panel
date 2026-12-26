import Link from "next/link";
import { NoAccess } from "@/components/data/NoAccess";
import { buttonVariants } from "@/components/ui/button";
import { type Total, totalText } from "../_lib/model";

export function BillingNoAccess() {
  return (
    <NoAccess
      actions={
        <Link href="/" className={buttonVariants({ variant: "outline" })}>
          Go to home
        </Link>
      }
    >
      Billing is for Finance, the Account Manager of each brand, the Head of
      Sales, the Business Head and the Founder.
    </NoAccess>
  );
}

/** One labelled sum. When the list is cut, the label says it covers only the rows shown. */
export function TotalLine({
  label,
  total,
  cut = false,
}: {
  label: string;
  total: Total;
  cut?: boolean;
}) {
  return (
    <p className="text-sm">
      <span className="text-muted-foreground">
        {label}
        {cut ? " (only the rows shown)" : ""}:{" "}
      </span>
      <span className="font-semibold tabular-nums">{totalText(total)}</span>
    </p>
  );
}

export function CutNote({ limit }: { limit: number }) {
  return (
    <p className="text-muted-foreground text-sm" role="status">
      Showing the first {limit}. Older or later ones are not listed here.
    </p>
  );
}
