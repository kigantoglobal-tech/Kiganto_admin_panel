import type { Metadata } from "next";
import { istToday, UUID } from "@/app/(app)/decisions/_lib/registers";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { Card, Section } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatDateTime, formatRupees } from "@/lib/format";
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
  RightsUnknown,
  TextChip,
} from "../../_components/parts";
import {
  aboutText,
  OutreachStageText,
  RightsTable,
} from "../../_components/tables";
import {
  type Contact,
  loadAboutOptions,
  loadContact,
  loadCreator,
  loadChangeable,
  loadCreatorEntries,
  loadOutreach,
  loadPoolRights,
  loadSectors,
  type OutreachRow,
} from "../../_lib/data";
import {
  countText,
  influencerAccess,
  NO_POOL,
  RATE_FORMATS,
  rateCard,
  withCurrent,
} from "../../_lib/model";
import {
  assessStart,
  contactStart,
  outreachStart,
  profileStart,
} from "../../_lib/start";

export const metadata: Metadata = { title: "Creator · Kiganto OS" };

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
  today,
  edits,
}: {
  row: OutreachRow;
  today: string;
  /** "no": the contact is about a brand this person is not on (the database refuses). */
  edits: "yes" | "no" | "never";
}) {
  return (
    <li
      data-outreach={row.id}
      className="flex flex-col gap-2 py-3 text-sm wrap-anywhere first:pt-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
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
      {edits === "no" ? (
        <p className="text-muted-foreground text-xs">
          This contact is about a brand you are not on, so you cannot change it.
          Ask someone on that brand.
        </p>
      ) : null}
      {edits === "yes" ? (
        <details>
          <summary className="text-link w-fit cursor-pointer text-sm">
            Record a reply, follow-up or outcome
          </summary>
          <div className="mt-3">
            <UpdateOutreachForm
              id={row.id}
              label={formatDateTime(row.at)}
              start={outreachStart(row)}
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
  const known = await loadPoolRights();
  const rights = known ?? NO_POOL;
  const [contact, entries, outreach, sectors, about] = await Promise.all([
    loadContact(id),
    loadCreatorEntries(id),
    rights.outreach ? loadOutreach({ creator: id }, today) : undefined,
    rights.edit ? loadSectors() : null,
    rights.edit ? loadAboutOptions() : [],
  ]);

  const changeable =
    rights.edit && outreach ? await loadChangeable(id, outreach) : [];

  return (
    <Page data-remark-anchor={pageAnchor(id)}>
      <PageHead
        above={
          <BackLink href="/agency/influencers?tab=creators">
            Back to creators
          </BackLink>
        }
        title={creator.name}
        lede={`${creator.handle} on ${enumLabel("social_platform", creator.platform)}. ${creator.sector?.name ?? "Sector not recorded"}, ${creator.city ?? "city not recorded"}.`}
      >
        <div className="flex flex-wrap items-center gap-2">
          {creator.status === "do_not_use" ? (
            <TextChip tone="critical">Do not use</TextChip>
          ) : null}
          {rights.remarks ? <CreatorBadge id={id} name={creator.name} /> : null}
        </div>
      </PageHead>
      {known ? null : <RightsUnknown />}
      <Card>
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
      </Card>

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
                  <ContactForm id={id} start={contactStart(contact)} />
                </div>
              </details>
            ) : null}
          </>
        )}
      </Section>

      <Section id="creator-campaigns" title="Campaigns" card={false}>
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
            <ul aria-label="Outreach log" className="flex flex-col divide-y">
              {outreach.map((row) => (
                <OutreachItem
                  key={row.id}
                  row={row}
                  today={today}
                  edits={
                    !rights.edit || changeable === null
                      ? "never"
                      : changeable.includes(row.id)
                        ? "yes"
                        : "no"
                  }
                />
              ))}
            </ul>
          )}
          {changeable === null ? (
            <p role="alert" className="text-sm">
              Which contacts you may change could not be checked. Reload the
              page to try again.
            </p>
          ) : null}
          {rights.edit ? (
            <>
              <h3 className="text-base font-semibold">Log a new contact</h3>
              {about ? (
                <LogOutreachForm creatorId={id} about={about} />
              ) : (
                <ErrorState description="The form could not be loaded. Try again in a moment." />
              )}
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
          <AssessmentForm id={id} start={assessStart(creator)} />
        </Section>
      ) : null}
    </Page>
  );
}
