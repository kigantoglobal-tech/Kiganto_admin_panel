import { type Branch, branchOf } from "@/lib/units";
import { cn } from "@/lib/utils";
import { NAV_ICONS } from "./nav-icons";

const COLOURS: Readonly<Record<Branch, { tint: string; solid: string }>> = {
  agency: {
    tint: "bg-branch-agency/16 text-branch-agency",
    solid: "bg-branch-agency text-sidebar",
  },
  studio: {
    tint: "bg-branch-studio/16 text-branch-studio",
    solid: "bg-branch-studio text-sidebar",
  },
  ai_studio: {
    tint: "bg-branch-ai/16 text-branch-ai",
    solid: "bg-branch-ai text-sidebar",
  },
  tech: {
    tint: "bg-branch-tech/16 text-branch-tech",
    solid: "bg-branch-tech text-sidebar",
  },
};

/**
 * The small coloured square of a branch with its icon, as in the menu
 * (docs/09 §1). The name always stands beside it: the colour says nothing a
 * word does not. Filled when the branch is the page the person is on.
 */
export function BranchMark({
  branch,
  current = false,
  className,
}: {
  branch: Branch;
  current?: boolean;
  className?: string;
}) {
  const Icon = NAV_ICONS[branchOf(branch).icon];
  return (
    <span
      aria-hidden="true"
      data-branch={branch}
      className={cn(
        "flex size-5.5 shrink-0 items-center justify-center rounded-md",
        COLOURS[branch][current ? "solid" : "tint"],
        className,
      )}
    >
      <Icon className="size-3.5" />
    </span>
  );
}
