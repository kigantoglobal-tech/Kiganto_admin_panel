import { Cols } from "@/components/data/Cols";
import { Card } from "@/components/data/Section";

/**
 * The place of "When it converts" and "Where it converts" (P:1340-1342). The
 * panel reads neither yet, so it says so in words instead of an empty chart.
 * Package C1 puts its when-where.tsx here.
 */
export function NotByHour() {
  return (
    <Cols
      split="1:1"
      equal
      main={
        <Card>
          <h2 className="text-base font-semibold">When it converts</h2>
          <p className="text-muted-foreground text-sm">
            The panel has no results by day and hour yet. The platform shows
            them itself, in its own reports.
          </p>
        </Card>
      }
      side={
        <Card>
          <h2 className="text-base font-semibold">Where it converts</h2>
          <p className="text-muted-foreground text-sm">
            The panel has no spend or results by city or state yet. The platform
            shows them itself, in its own reports.
          </p>
        </Card>
      }
    />
  );
}
