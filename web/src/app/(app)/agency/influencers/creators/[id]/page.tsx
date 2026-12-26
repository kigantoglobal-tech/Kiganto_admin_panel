import type { Metadata } from "next";
import { istToday, UUID } from "@/app/(app)/decisions/_lib/registers";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel } from "@/lib/enums";
import {
  formatDate,
  formatDateTime,
  formatRupees,
  toRupeesString,
} from "@/lib/format";
import {
  AssessmentForm,
  ContactForm,
  LogOutreachForm,
  ProfileForm,
  UpdateOutreachForm,
} from "../../_components/forms";
import {
  BackLink,
  CreatorBadge,
  Facts,
  LINK,
  NotAvailable,
  OutLink,
  pageAnchor,
  Section,
  TextChip,
} from "../../_components/parts";
import {
  aboutText,
  OutreachStageText,
  RightsTable,
} from "../../_components/tables";
import {
  type Contact,
  type Creator,
  loadAboutOptions,
  loadContact,
  loadCreator,
  loadCreatorEntries,
  loadOutreach,
  loadPoolRights,
  loadSectors,
  type OutreachRow,
} from "../../_lib/data";
import {
  countText,
  influencerAccess,
  RATE_FORMATS,
  rateCard,
  withCurrent,
} from "../../_lib/model";

export const metadata: Metadata = { title: "Creator · Kiganto OS" };

const text = (value: string | number | null) =>
  value === null ? "" : String(value);

function rateText(value: unknown): string {
  const card = Object.entries(rateCard(value));
  if (card.length === 0) return "Not recorded";
  return card
    .map(([format, paise]) => {
      const label = RATE_FORMATS.find((f) => f.id === format)?.label ?? format;
      return `${label} ${formatRupees(paise)}`;
    })
    .join(", ");
}

function profileStart(creator: Creator): Record<string, string> {
  const card = rateCard(creator.rate_card);
  return {
    name: creator.name,
    handle: creator.handle,
    platform: creator.platform,
    profile_url: text(creator.profile_url),
    sector_id: creator.sector_id,
    categories: (creator.categories ?? []).join(", "),
    city: text(creator.city),
    followers: text(creator.followers),
    avg_views: text(creator.avg_views),
    engagement_rate: text(creator.engagement_rate),
    ...Object.fromEntries(
      RATE_FORMATS.map((f) => [
        `rate_${f.id}`,
        card[f.id] === undefined ? "" : toRupeesString(card[f.id]),
      ]),
    ),
  };
}

/** Contact details, only for the roles the database shows them to (docs/04 §6). */
function ContactFacts({ contact }: { contact: Contact }) {
  return (
    <Facts
      rows={[
        [
          "Email",
          contact.contact_email ? (
            <a
              key="email"
              href={`mailto:${contact.contact_email}`}
              className={LINK}
            >
              {contact.contact_email}
            </a>
          ) : (
            "Not recorded"
          ),
        ],
        ["Phone", contact.contact_phone ?? "Not recorded"],
        ["Agent or manager", contact.manager_name ?? "Not recorded"],
      ]}
    />
  );
}

function OutreachItem({
  row,
  creatorId,
  today,
  edits,
}: {
  row: OutreachRow;
  creatorId: string;
  today: string;
  edits: boolean;
}) {
  return (
    <li data-outreach={row.id} className="flex flex-col gap-2 p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{aboutText(row)}</p>
          <p className="text-muted-foreground text-xs">
            {formatDateTime(row.at)}
            {row.channel
              ? `, ${enumLabel("contact_channel", row.channel).toLowerCase()}`
              : ""}
            , by {row.by?.name ?? "someone not recorded"}
          </p>
        </div>
        <OutreachStageText row={row} today={today} />
      </div>
      {row.responded ? (
        <p>
          Replied{" "}
          {formatDate(row.responded_at, { missing: "on a day not recorded" })}
        </p>
      ) : null}
      {row.outcome ? <p>Outcome: {row.outcome}</p> : null}
      {edits ? (
        <details>
          <summary className="text-link w-fit cursor-pointer text-sm">
            Record a reply, follow-up or outcome
          </summary>
          <div className="mt-3">
            <UpdateOutreachForm
              id={row.id}
              creatorId={creatorId}
              label={formatDateTime(row.at)}
              responded={row.responded === true}
              start={{
                follow_up_on: text(row.follow_up_on),
                outcome: text(row.outcome),
              }}
            />
          </div>
        </details>
      ) : null}
    </li>
  );
}

/** One creator: profile, contact details, campaigns with their rights, and the outreach log (docs/02 F13). */
export default async function CreatorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await requireMe();
  const { id } = await params;
  if (!influencerAccess(me.role) || !UUID.test(id))
    return <NotAvailable what="creator" />;
  const creator = await loadCreator(id);
  if (creator === "error")
    return (
      <ErrorState description="The creator could not be loaded. Try again in a moment." />
    );
  if (!creator) return <NotAvailable what="creator" />;

  const today = istToday();
  const rights = await loadPoolRights();
  const [contact, entries, outreach, sectors, about] = await Promise.all([
    loadContact(id),
    loadCreatorEntries(id),
    rights.outreach ? loadOutreach({ creator: id }, today) : undefined,
    rights.edit ? loadSectors() : null,
    rights.edit ? loadAboutOptions() : [],
  ]);

  return (
    <div className="flex flex-col gap-8" data-remark-anchor={pageAnchor(id)}>
      <div className="flex flex-col gap-4">
        <div>
          <BackLink href="/agency/influencers?tab=creators">
            Back to creators
          </BackLink>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{creator.name}</h1>
            {creator.status === "do_not_use" ? (
              <TextChip tone="critical">Do not use</TextChip>
            ) : null}
            <CreatorBadge id={id} name={creator.name} />
          </div>
        </div>
        <Facts
          rows={[
            ["Handle", creator.handle],
            ["Platform", enumLabel("social_platform", creator.platform)],
            [
              "Profile",
              <OutLink
                key="profile"
                url={creator.profile_url}
                missing="No link recorded"
              >
                Open the profile
              </OutLink>,
            ],
            ["Sector", creator.sector?.name ?? "Not recorded"],
            ["Niche tags", creator.categories?.join(", ") || "None"],
            ["City", creator.city ?? "Not recorded"],
            ["Followers", countText(creator.followers)],
            ["Average views", countText(creator.avg_views)],
            [
              "Engagement",
              creator.engagement_rate === null
                ? "Not recorded"
                : `${creator.engagement_rate}%`,
            ],
            ["Rate card", rateText(creator.rate_card)],
            [
              "Score",
              creator.internal_score === null
                ? "Not scored"
                : `${creator.internal_score} / 5`,
            ],
            [
              "Last contact",
              formatDate(creator.last_outreach_at, {
                missing: "Not contacted",
              }),
            ],
          ]}
        />
      </div>

      <Section id="creator-contact" title="Contact details">
        {contact === null ? (
          <p role="alert" className="text-sm">
            The contact details could not be loaded. Reload the page to try
            again.
          </p>
        ) : contact === "hidden" ? (
          <p className="text-muted-foreground text-sm">
            Your role does not see contact details. The Influencer department
            and the Digital Marketing Head do.
          </p>
        ) : (
          <>
            <ContactFacts contact={contact} />
            {rights.edit ? (
              <details>
                <summary className="text-link w-fit cursor-pointer text-sm">
                  Change contact details
                </summary>
                <div className="mt-3">
                  <ContactForm
                    id={id}
                    start={{
                      contact_email: text(contact.contact_email),
                      contact_phone: text(contact.contact_phone),
                      manager_name: text(contact.manager_name),
                    }}
                  />
                </div>
              </details>
            ) : null}
          </>
        )}
      </Section>

      <Section id="creator-campaigns" title="Campaigns">
        {entries === null ? (
          <ErrorState description="The campaigns could not be loaded. Try again in a moment." />
        ) : entries.length === 0 ? (
          <EmptyState title="In no campaign that you see" headingLevel={3}>
            A creator joins a campaign from the campaign&apos;s own page.
          </EmptyState>
        ) : (
          <RightsTable
            rows={entries}
            today={today}
            caption="Campaigns with this creator"
            showCreator={false}
          />
        )}
      </Section>

      {outreach === undefined ? null : (
        <Section id="creator-outreach" title="Outreach">
          {outreach === null ? (
            <ErrorState description="The outreach could not be loaded. Try again in a moment." />
          ) : outreach.length === 0 ? (
            <EmptyState title="No outreach logged yet" headingLevel={3}>
              Each contact with this creator shows here with its reply and
              follow-up.
            </EmptyState>
          ) : (
            <ul
              aria-label="Outreach log"
              className="flex max-w-2xl flex-col divide-y rounded-xl border"
            >
              {outreach.map((row) => (
                <OutreachItem
                  key={row.id}
                  row={row}
                  creatorId={id}
                  today={today}
                  edits={rights.edit}
                />
              ))}
            </ul>
          )}
          {rights.edit ? (
            <>
              <h3 className="text-base font-semibold">Log a new contact</h3>
              <LogOutreachForm creatorId={id} about={about} />
            </>
          ) : null}
        </Section>
      )}

      {rights.edit ? (
        <Section id="creator-profile" title="Change the profile">
          {sectors ? (
            <ProfileForm
              id={id}
              start={profileStart(creator)}
              sectors={withCurrent(
                sectors,
                creator.sector && {
                  id: creator.sector.id,
                  label: creator.sector.name,
                },
              )}
            />
          ) : (
            <ErrorState description="The form could not be loaded. Try again in a moment." />
          )}
        </Section>
      ) : null}
      {rights.edit && me.role !== "employee" ? (
        <Section id="creator-assess" title="Score and use">
          <AssessmentForm
            id={id}
            start={{
              internal_score: text(creator.internal_score),
              status: creator.status ?? "active",
            }}
          />
        </Section>
      ) : null}
    </div>
  );
}
