import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { StatusChip } from "@/components/data/StatusChip";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { formatDate, formatDateTime, istDateKey } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ActionButton } from "../../_components/ActionButton";
import { personText } from "../../_components/Pipeline";
import type { DealPage, Names } from "../../_lib/data";
import { tickChecklistItem } from "./Onboarding.actions";
import type {
  ChecklistItem,
  OnboardingBrand,
  OnboardingLoad,
  PlatformAccess,
} from "./Onboarding.data";
import {
  accessStep,
  PLATFORM_CODES,
  type Platform,
  PLATFORMS,
  platformName,
} from "./Onboarding.platforms";
import {
  AddPlatformForm,
  ChecklistItemForm,
  LinkBrandForm,
  PlatformAccessForm,
  Reveal,
} from "./OnboardingForms";
import { Muted, Section } from "./parts";

/** Always underlined: these links stand inside sentences. */
const LINK = "text-link underline underline-offset-4";
const brandHref = (brand: OnboardingBrand) =>
  `/brands/${encodeURIComponent(brand.slug)}`;

/** Where the records behind an item are kept. */
function whereFor(code: string, brand: OnboardingBrand) {
  switch (code) {
    case "signed_scope":
      return { label: "Go to SOW", href: "#sow" };
    case "commercials":
      return { label: "Go to contract", href: "#contracts" };
    case "contacts":
      return { label: "Open the contacts", href: brandHref(brand) };
    case "owners_assigned":
      return { label: "Open the brand's people", href: brandHref(brand) };
    case "assets_access":
      return { label: "Go to platform access", href: "#platform-access" };
    default:
      return null;
  }
}

/** Who closed an item and when. The panel's own items name nobody: the records say it. */
function closedText(item: ChecklistItem, names: Names, now: Date) {
  const when = formatDateTime(item.done_at, { now, missing: "" });
  if (item.status === "pending") return null;
  if (item.by_panel && item.status === "done")
    return `Complete in the records${when ? ` since ${when}` : ""}`;
  const who = personText(item.done_by, names, "the system");
  return `${item.status === "done" ? "Done" : "Set"} by ${who}${when ? `, ${when}` : ""}`;
}

function Item({
  item,
  place,
  names,
  brand,
  deal,
  people,
  mayEdit,
  now,
}: {
  item: ChecklistItem;
  place: number;
  names: Names;
  brand: OnboardingBrand;
  deal: DealPage["deal"];
  people: { id: string; name: string }[];
  mayEdit: boolean;
  now: Date;
}) {
  const late =
    item.status === "pending" &&
    item.due_on !== null &&
    item.due_on < istDateKey(now);
  const where = whereFor(item.item_code, brand);
  const anchor = `onboarding_item:${item.id}`;
  return (
    <li
      id={`onboarding-${item.item_code}`}
      data-checklist-item={item.item_code}
      data-remark-anchor={keyId({
        recordType: "opportunity",
        recordId: deal.id,
        pageKey: null,
        anchor,
      })}
      className="group/badge flex flex-col gap-2 border-t pt-3 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-medium">
          {place}. {item.name}
        </h4>
        <StatusChip enumName="checklist_status" value={item.status} />
        {item.by_panel ? (
          <span className="text-muted-foreground text-xs">
            Checked by the panel
          </span>
        ) : null}
        <ThreadBadge
          recordType="opportunity"
          recordId={deal.id}
          anchor={anchor}
          label={`${item.name} · ${deal.company_name}`}
          startPageKey="sales"
          goTo={`/sales/${encodeURIComponent(deal.code)}#onboarding`}
        />
      </div>
      <p>{item.label}</p>
      <p className="text-muted-foreground">
        Owner: {personText(item.owner_id, names, "nobody yet")} ·{" "}
        <span className={late ? "text-status-critical font-medium" : undefined}>
          Due {formatDate(item.due_on, { now, missing: "day not set yet" })}
          {late ? ", late" : ""}
        </span>
      </p>
      {item.status === "pending" ? null : (
        <p className="text-muted-foreground">{closedText(item, names, now)}</p>
      )}
      {item.na_reason ? (
        <p className="break-words">
          <span className="text-muted-foreground">Why not applicable: </span>
          {item.na_reason}
        </p>
      ) : null}
      {item.note ? (
        <p className="text-status-attention font-medium">{item.note}</p>
      ) : null}
      {item.waiting_for && item.waiting_for !== `${item.note}.` ? (
        <p className="break-words">{item.waiting_for}</p>
      ) : null}
      {item.status === "pending" && where ? (
        <p>
          <Link href={where.href} className={LINK}>
            {where.label}
          </Link>
        </p>
      ) : null}
      {mayEdit ? (
        <div className="flex flex-wrap items-start gap-2">
          {item.status === "pending" && !item.by_panel && !item.waiting_for ? (
            <ActionButton
              label="Mark as done"
              name={`Mark as done: ${item.name}`}
              action={tickChecklistItem.bind(null, item.id, item.updated_at)}
            />
          ) : null}
          <Reveal label={`Update ${item.name}`}>
            <ChecklistItemForm item={item} people={people} />
          </Reveal>
        </div>
      ) : null}
    </li>
  );
}

/** Who asked, who confirmed, and when. */
function accessFacts(row: PlatformAccess, names: Names, now: Date): string[] {
  const at = (value: string | null) =>
    formatDateTime(value, { now, missing: "time not recorded" });
  const facts: string[] = [];
  if (row.requested_at)
    facts.push(
      `Request sent by ${personText(row.requested_by, names, "the system")}, ${at(row.requested_at)}`,
    );
  if (row.connected_at)
    facts.push(
      `Confirmed by ${personText(row.connected_by, names, "the system")}, ${at(row.connected_at)}`,
    );
  if (row.status === "not_needed")
    facts.push(
      `Not needed: ${row.not_needed_reason ?? "no reason recorded"} (${personText(row.updated_by, names, "the system")}, ${at(row.updated_at)})`,
    );
  return facts;
}

const TONES = {
  ok: "text-status-ok",
  attention: "text-status-attention",
  info: "text-status-info",
  neutral: "text-muted-foreground",
  critical: "text-status-critical",
} as const;

function Access({
  rows,
  names,
  brand,
  mayEdit,
  now,
}: {
  rows: PlatformAccess[];
  names: Names;
  brand: OnboardingBrand;
  mayEdit: boolean;
  now: Date;
}) {
  const left = PLATFORM_CODES.filter(
    (code) => !rows.some((row) => row.platform === code),
  );
  return (
    <section
      id="platform-access"
      aria-labelledby="platform-access-title"
      className="flex scroll-mt-20 flex-col gap-3"
    >
      <h3 id="platform-access-title" className="text-sm font-semibold">
        Platform access
      </h3>
      <Muted>
        Kiganto works in the client&apos;s accounts as a partner or a manager,
        with its own logins. Never ask for a client&apos;s password, and never
        write one in the panel.
      </Muted>
      {rows.length === 0 ? (
        <Muted>No platform is listed for this brand yet.</Muted>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((row) => {
            const step = accessStep(row.status);
            const ask = PLATFORMS[row.platform as Platform]?.ask;
            return (
              <li
                key={row.id}
                data-platform={row.platform}
                className="flex flex-col gap-1 border-t pt-3 text-sm"
              >
                <p>
                  <span className="font-medium">
                    {platformName(row.platform)}
                  </span>
                  :{" "}
                  <span className={cn("font-medium", TONES[step.tone])}>
                    {step.label}
                  </span>
                </p>
                {row.status === "not_requested" && ask ? (
                  <Muted>{ask}</Muted>
                ) : null}
                {accessFacts(row, names, now).map((fact) => (
                  <p key={fact} className="text-muted-foreground break-words">
                    {fact}
                  </p>
                ))}
                {mayEdit ? (
                  <Reveal label={`Update ${platformName(row.platform)}`}>
                    <PlatformAccessForm access={row} />
                  </Reveal>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {mayEdit && left.length > 0 ? (
        <Reveal label="Add a platform">
          <AddPlatformForm brandId={brand.id} platforms={left} />
        </Reveal>
      ) : null}
    </section>
  );
}

/** Onboarding (docs/02 F5): the brand, its people, the 10 items, and the access to the client's platforms. */
export function Onboarding({
  load,
  page,
  now,
}: {
  load: OnboardingLoad;
  page: DealPage;
  now: Date;
}) {
  const { deal } = page;
  return (
    <Section id="onboarding" title="Onboarding">
      {load.state === "error" ? (
        <ErrorState description="The onboarding could not be loaded. Nothing that was saved is lost. Try again in a moment." />
      ) : load.state === "hidden" ? (
        <Muted>
          {load.mine
            ? "The brand of this deal has another Account Manager, who runs its onboarding. Ask the Head of Sales to name one person on both."
            : "This deal has a brand. People who work on the brand see its onboarding."}
        </Muted>
      ) : load.state === "before" ? (
        <Before load={load} page={page} />
      ) : (
        <Started load={load} page={page} now={now} />
      )}
      {deal.stage === "onboarding" && load.state === "before" ? (
        <p role="status" className="text-status-attention text-sm">
          This deal has no checklist yet. Move it back to SOW, then to
          onboarding again.
        </p>
      ) : null}
    </Section>
  );
}

/** The database's own answer (opportunity_stage_checks), which knows the SOW's versions, the contract and the brand. */
function readyText({ deal, checks }: DealPage): string {
  const check = checks.find((item) => item.stage === "onboarding");
  if (deal.stage === "sow" && check?.blocked === null)
    return "The SOW is approved and signed, so this deal can go to onboarding.";
  return deal.stage === "sow" && check?.blocked
    ? `Not ready for onboarding yet: ${check.blocked}`
    : "Onboarding starts once the SOW is approved and the client has signed it.";
}

function Before({
  load,
  page,
}: {
  load: Extract<OnboardingLoad, { state: "before" }>;
  page: DealPage;
}) {
  const { deal } = page;
  if (["active", "review"].includes(deal.stage))
    return <Muted>No onboarding was recorded for this deal.</Muted>;
  return (
    <>
      <Muted>
        {readyText(page)} The panel then adds the checklist, the Account Manager
        and the Team Lead of each department in the SOW.
      </Muted>
      <p className="text-sm">
        {load.brand ? (
          <>
            Linked to the brand{" "}
            <Link
              href={brandHref(load.brand)}
              className="text-link underline underline-offset-4"
            >
              {load.brand.name}
            </Link>
            . No new brand is made.
          </>
        ) : (
          `A new brand is made then, named ${deal.company_name}.`
        )}
      </p>
      {load.choices ? (
        <Reveal label={load.brand ? "Change the brand" : "Link a brand"}>
          <LinkBrandForm
            dealId={deal.id}
            brandId={load.brand?.id ?? null}
            company={deal.company_name}
            choices={load.choices}
          />
        </Reveal>
      ) : null}
    </>
  );
}

function Started({
  load,
  page,
  now,
}: {
  load: Extract<OnboardingLoad, { state: "started" }>;
  page: DealPage;
  now: Date;
}) {
  const { deal, people } = page;
  const { brand, items, names, platforms, team } = load;
  const running = deal.stage === "onboarding";
  const closed = items.filter((item) => item.status !== "pending").length;
  const owners = items.find((item) => item.item_code === "owners_assigned");
  return (
    <>
      <p className="text-sm">
        Brand:{" "}
        <Link
          href={brandHref(brand)}
          className="text-link underline underline-offset-4"
        >
          {brand.name}
        </Link>{" "}
        · Account Manager:{" "}
        {personText(brand.account_manager_id, names, "nobody yet")}
      </p>
      {deal.account_manager_id !== brand.account_manager_id ? (
        <p role="status" className="text-status-attention text-sm">
          The deal has another Account Manager than the brand. The brand&apos;s
          Account Manager runs the onboarding. Ask the Head of Sales to name one
          person on both.
        </p>
      ) : null}
      <div className="flex flex-col gap-1 text-sm">
        <h3 className="font-semibold">Team Leads</h3>
        {team.some((row) => row.role_on_brand === "team_lead") ? (
          <ul aria-label="Team Leads on this brand">
            {team
              .filter((row) => row.role_on_brand === "team_lead")
              .map((row) => (
                <li key={row.id}>
                  {row.department ?? "No department"}:{" "}
                  {personText(row.person_id, names, "someone you cannot see")}
                </li>
              ))}
          </ul>
        ) : (
          <Muted>No Team Lead on this brand yet.</Muted>
        )}
        {owners?.waiting_for ? (
          <p className="text-status-attention">{owners.waiting_for}</p>
        ) : null}
      </div>

      <section
        aria-labelledby="onboarding-checklist"
        className="flex flex-col gap-3"
      >
        <h3 id="onboarding-checklist" className="text-sm font-semibold">
          Checklist: {closed} of {items.length} done or not applicable
        </h3>
        <Muted>
          {running
            ? "The deal can become active when every item is done or not applicable."
            : "The deal is not in onboarding now, so the checklist is kept as it is."}
        </Muted>
        <ol className="flex flex-col gap-3">
          {items.map((item, index) => (
            <Item
              key={item.id}
              item={item}
              place={index + 1}
              names={names}
              brand={brand}
              deal={deal}
              people={people}
              mayEdit={load.mayEdit && running}
              now={now}
            />
          ))}
        </ol>
      </section>
      <Access
        rows={platforms}
        names={names}
        brand={brand}
        mayEdit={load.mayEdit}
        now={now}
      />
    </>
  );
}
