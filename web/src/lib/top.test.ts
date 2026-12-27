import { describe, expect, it } from "vitest";
import { readsAudit } from "@/app/(app)/admin/audit/_lib/access";
import { integrationsAccess } from "@/app/(app)/admin/integrations/_lib/integrations";
import { roleProfilesAccess } from "@/app/(app)/admin/role-profiles/_lib/profile";
import { entersAccounts } from "@/app/(app)/agency/ads/_lib/model";
import {
  isLead,
  isTeamLead,
  writesContent,
} from "@/app/(app)/agency/content/_lib/model";
import { filesCampaigns } from "@/app/(app)/agency/influencers/_lib/model";
import { billingAccess, contractWriter } from "@/app/(app)/billing/_lib/access";
import {
  approvesRequisitions,
  raisesRequisitions,
  runsHiring,
} from "@/app/(app)/hiring/_lib/model";
import { keepsHolidays } from "@/app/(app)/people/holidays/_lib/model";
import { keepsRecords } from "@/app/(app)/people/_lib/model";
import { opensReports } from "@/app/(app)/reports/_lib/model";
import { salesAccess } from "@/app/(app)/sales/_lib/access";
import { filesStudioItems } from "@/app/(app)/studio/_lib/model";
import {
  tasksAccess,
  writesEveryTemplate,
} from "@/app/(app)/tasks/_lib/access";
import { offersNewProject } from "@/app/(app)/tech/_lib/model";
import { APP_ROLES, type AppRole } from "@/lib/enums";
import { navForRole } from "@/lib/nav";
import { isTop, TOP_ROLES } from "./top";

/** P2-T11: every access helper answers for these two as for the best-placed role. */
describe("the Business Head and the Founder", () => {
  it("are the only two", () => {
    expect(APP_ROLES.filter(isTop)).toEqual([...TOP_ROLES]);
  });

  it.each(TOP_ROLES)("%s has every right a helper knows", (role) => {
    const sales = salesAccess(role);
    expect(Object.values(sales)).toEqual(Object.values(sales).map(() => true));
    expect(billingAccess(role)).toBe("write");
    expect(tasksAccess(role)).toBe("work");
    expect(integrationsAccess(role)).toBe("write");
    expect(roleProfilesAccess(role)).toBe("setup");
    expect(filesCampaigns(role)).toBe(true);
    expect(filesStudioItems(role)).toBe(true);
    expect(offersNewProject(role, null)).toBe(true);
    expect(keepsRecords(role)).toBe(true);
    for (const may of [
      entersAccounts,
      writesContent,
      isLead,
      isTeamLead,
      raisesRequisitions,
      approvesRequisitions,
      runsHiring,
      readsAudit,
      opensReports,
      keepsHolidays,
      writesEveryTemplate,
    ])
      expect(may(role), may.name).toBe(true);
    expect(contractWriter(role)).toBe("all");
  });

  it("have every menu entry that anyone has", () => {
    const hrefs = (role: AppRole) =>
      navForRole(role).flatMap((entry) =>
        "items" in entry ? entry.items.map((i) => i.href) : [entry.href],
      );
    const all = new Set(APP_ROLES.flatMap(hrefs));
    for (const role of TOP_ROLES) expect(new Set(hrefs(role))).toEqual(all);
  });
});
