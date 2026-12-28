import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isoToIstLocal } from "@/app/(app)/calendar/_lib/schema";
import {
  istToday,
  one,
  type SearchParams,
} from "@/app/(app)/decisions/_lib/registers";
import { projectsAccess } from "@/app/(app)/tasks/_lib/access";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { BranchPage } from "@/components/layout/branch-page";
import { Button } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import {
  Filter,
  LINK,
  ProjectLink,
  TechNoAccess,
} from "../../_components/parts";
import {
  defectFields,
  evaluationFields,
  incidentFields,
  releaseFields,
} from "../../_components/record-fields";
import { TechForm } from "../../_components/TechForm";
import {
  loadFixHours,
  loadPeople,
  loadProjectOptions,
  loadReleases,
  loadRights,
  loadTechProject,
  NO_FILTERS,
  type TechProjectDetail,
} from "../../_lib/data";
import {
  isRecordKind,
  KIND_ONE,
  placeAsked,
  type RecordKind,
  TAB_LABEL,
  techPlace,
} from "../../_lib/model";
import {
  createDefect,
  createEvaluation,
  createIncident,
  createRelease,
} from "../../actions";

export const metadata: Metadata = {
  title: "New record · AI and Tech · Kiganto OS",
};

const CREATE = {
  defects: createDefect,
  releases: createRelease,
  incidents: createIncident,
  evaluations: createEvaluation,
};
const FIELDS = {
  defects: defectFields,
  releases: releaseFields,
  incidents: incidentFields,
  evaluations: evaluationFields,
};

/** The project's own form, or why there is none. */
async function recordForm({
  kind,
  code,
  project,
  me,
}: {
  kind: RecordKind;
  code: string;
  project: TechProjectDetail | "missing" | null;
  me: { id: string; name: string };
}) {
  if (project === null)
    return (
      <ErrorState description="The project could not be loaded. Try again in a moment." />
    );
  if (project === "missing")
    return (
      <NoAccess title="Project not found">
        There is no Kiganto AI or Kiganto Tech project {code} that you can see.
      </NoAccess>
    );
  const rights = await loadRights(project.id);
  if (rights === null)
    return (
      <ErrorState description="What you may add here could not be loaded. Try again in a moment." />
    );
  if (!rights.can_work)
    return (
      <NoAccess title="You can read this project, not add to it">
        Its Team Lead, its members and its Account Manager add records. Ask the
        Team Lead to add you.
      </NoAccess>
    );
  const [people, releases, hours] = await Promise.all([
    kind === "defects" && rights.can_lead ? loadPeople(project.id) : [],
    kind === "incidents" || kind === "evaluations"
      ? loadReleases({ ...NO_FILTERS, project: project.code })
      : [],
    kind === "defects" ? loadFixHours() : [],
  ]);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        On <ProjectLink project={project} />
      </p>
      {people === null || releases === null ? (
        <p role="alert" className="text-status-critical text-sm">
          Some of the choices below could not be loaded. Reload the page to try
          again.
        </p>
      ) : null}
      <TechForm
        action={CREATE[kind]}
        label={`New ${KIND_ONE[kind]}`}
        hidden={{ project_id: project.id }}
        submit={`Add ${KIND_ONE[kind]}`}
        fields={FIELDS[kind]({
          lead: rights.can_lead,
          fixers: rights.can_lead
            ? (people ?? [])
                .filter((p) => p.can_fix)
                .map((p) => ({ id: p.id, label: p.name }))
            : [{ id: me.id, label: `${me.name} (you)` }],
          releases: (releases ?? []).map((r) => ({
            id: r.id,
            label: r.version,
          })),
          hours,
          today: istToday(),
          now: isoToIstLocal(new Date().toISOString()),
        })}
      />
    </div>
  );
}

/**
 * /tech/defects/new, /tech/releases/new, /tech/incidents/new and
 * /tech/evaluations/new: the project first (`?project=`), then its form.
 */
export default async function NewRecordPage({
  params,
  searchParams,
}: {
  params: Promise<{ kind: string }>;
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const { kind } = await params;
  if (!isRecordKind(kind)) notFound();
  const title = `New ${KIND_ONE[kind]}`;
  if (!projectsAccess(me.role)) return <TechNoAccess title={title} />;
  const asked = await searchParams;
  const code = (one(asked.project) ?? "").trim().slice(0, 40);
  const project = code ? await loadTechProject(code) : null;
  const branch =
    project && project !== "missing"
      ? techPlace(project.unit?.code)
      : placeAsked(one(asked.branch), me.department?.code);
  const projects = code ? [] : await loadProjectOptions(branch.unit);
  return (
    <div className="flex flex-col gap-6 wrap-anywhere">
      <div className="flex flex-col gap-2">
        <BranchPage branch={branch.unit} />
        <Link href={`${branch.href}?tab=${kind}`} className={`${LINK} text-sm`}>
          Back to {TAB_LABEL[kind].toLowerCase()}
        </Link>
        <h1 className="text-2xl font-semibold">{title}</h1>
      </div>
      {code ? (
        await recordForm({
          kind,
          code,
          project,
          me: {
            id: me.person.id,
            name: me.person.display_name || me.person.full_name,
          },
        })
      ) : projects === null ? (
        <ErrorState description="The projects could not be loaded. Try again in a moment." />
      ) : projects.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          There is no {branch.name} project you can open yet.
        </p>
      ) : (
        <form
          method="get"
          action={`/tech/${kind}/new`}
          aria-label="Choose the project"
          className="flex flex-wrap items-end gap-3"
        >
          <Filter
            name="project"
            label="Project"
            all="Choose a project"
            options={projects}
            value={null}
          />
          <Button type="submit">Next</Button>
        </form>
      )}
    </div>
  );
}
