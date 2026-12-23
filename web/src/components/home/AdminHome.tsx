import Link from "next/link";
import { requireMe } from "@/lib/auth/require-me";
import { HomeSection, NotAvailableTile, TileRow } from "./parts";
import { type HomeContext, MyAlertsSection } from "./sections";

/**
 * The Portal Admin home (docs/04 §2): integration health, sync runs,
 * imports and users without a role. The Portal Admin sees no business
 * records (docs/04 §1), so there are no tasks or updates here. v1 shows the
 * alerts the engine raised for them (access requests among them) and the
 * imports page; integration health and sync runs come with their modules.
 */
export async function AdminHome({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  return (
    <div className="flex flex-col gap-4" data-home="admin">
      <MyAlertsSection ctx={ctx} />
      <HomeSection
        id="admin-tools"
        title="Portal tools"
        description="Integration health and sync runs show here once the integrations are connected."
      >
        <TileRow label="Portal measures not available yet">
          <NotAvailableTile
            label="Integration health"
            note="Fills in when integrations are connected."
          />
          <NotAvailableTile
            label="Sync runs"
            note="Fills in when the first sync runs."
          />
        </TileRow>
        <p className="text-sm">
          <Link
            href="/admin/imports"
            className="text-link underline-offset-4 hover:underline"
          >
            Open imports
          </Link>{" "}
          to bring in brands, people and work from a sheet.
        </p>
      </HomeSection>
    </div>
  );
}
