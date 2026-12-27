"use client";

import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import { Button } from "@/components/ui/button";
import { enumLabel, ENUM_VALUES } from "@/lib/enums";
import { type Fields, Shell, useFields } from "../../_components/saved-form";
import type { Start } from "../../_lib/form-state";
import {
  addIssue,
  addKeyword,
  createSite,
  saveIssue,
  saveKeyword,
  saveSite,
} from "../actions";

/**
 * The SEO forms, on the shared form that never saves over a newer row
 * (agency/_components/saved-form.tsx). `lead`: every writer but the Employee,
 * who gets only the fields that are theirs (spec filled-by).
 */

const SEVERITIES: Option[] = ENUM_VALUES.severity.map((s) => ({
  id: s,
  label: enumLabel("severity", s),
}));
const STATUSES: Option[] = ENUM_VALUES.seo_issue_status.map((s) => ({
  id: s,
  label: enumLabel("seo_issue_status", s),
}));

// ---------------------------------------------------------------- websites

function SiteFields({
  form,
  owners,
  stored = false,
}: {
  form: Fields;
  owners: Option[];
  stored?: boolean;
}) {
  const again = stored
    ? " Its numbers are emptied when it is changed or taken off."
    : "";
  return (
    <>
      {form.input("domain", "Website", {
        required: true,
        hint: "Such as example.com.",
      })}
      {form.input("gsc_property", "Search Console property (optional)", {
        hint: `As Search Console shows it: sc-domain:example.com, or https://www.example.com/.${again}`,
      })}
      {form.input(
        "ga4_property_id",
        "Google Analytics property ID (optional)",
        {
          hint: `The number under Admin, Property details. Not the ID that starts with G-.${again}`,
        },
      )}
      {form.select("owner_id", "Owner (optional)", owners, "No owner yet")}
    </>
  );
}

export function NewSiteForm({
  brands,
  owners,
}: {
  brands: Option[];
  owners: Option[];
}) {
  const form = useFields(createSite, "site");
  return (
    <Shell label="Add website" form={form} button="Add website">
      {form.select("brand_id", "Brand", brands, "Choose a brand")}
      <SiteFields form={form} owners={owners} />
    </Shell>
  );
}

export function SiteForm({
  id,
  start,
  owners,
}: {
  id: string;
  start: Start;
  owners: Option[];
}) {
  const form = useFields(saveSite, "site", start);
  return (
    <Shell
      label="Change the website"
      form={form}
      button="Save website"
      hidden={{ id }}
    >
      <SiteFields form={form} owners={owners} stored />
      {form.state.ask ? (
        <div
          role="alert"
          className="border-status-attention/40 flex flex-col items-start gap-2 rounded-lg border p-3 text-sm"
        >
          <p>{form.state.ask.question}</p>
          <Button
            type="submit"
            variant="outline"
            size="sm"
            name="confirm"
            value={form.state.ask.value}
            disabled={form.pending}
          >
            Yes, empty them and save
          </Button>
          <p className="text-muted-foreground text-xs">
            Nothing is saved yet. To keep them, put the old value back.
          </p>
        </div>
      ) : null}
    </Shell>
  );
}

// ---------------------------------------------------------------- keywords

function KeywordFields({ form, lead }: { form: Fields; lead: boolean }) {
  return (
    <>
      {form.input("keyword", "Keyword", { required: true })}
      {form.input("url", "Page it should lead to (optional)", {
        type: "url",
        hint: "A full link, starting with https://.",
      })}
      {lead ? (
        <>
          {form.input("target_position", "Target position", {
            numeric: true,
            hint: "1 is the top of the results. The usual target is 10, the first page.",
          })}
          {form.tick("priority", "Priority keyword")}
        </>
      ) : null}
    </>
  );
}

const TARGET: Start = {
  keyword: "",
  url: "",
  target_position: "10",
  priority: "",
};

export function AddKeywordForm({
  siteId,
  lead,
}: {
  siteId: string;
  lead: boolean;
}) {
  const form = useFields(addKeyword, "new-keyword", TARGET);
  return (
    <Shell
      label="Add a keyword"
      form={form}
      button="Add keyword"
      hidden={{ site_id: siteId }}
    >
      <KeywordFields form={form} lead={lead} />
    </Shell>
  );
}

export function KeywordForm({
  id,
  start,
  lead,
  typed,
  last,
}: {
  id: string;
  start: Start;
  lead: boolean;
  /** The website has no Search Console, so its positions are typed. */
  typed: boolean;
  /** The last typed position and its day, in words. */
  last: string;
}) {
  const form = useFields(saveKeyword, "keyword", start);
  return (
    <Shell
      label="Change the keyword"
      form={form}
      button="Save keyword"
      hidden={{ id }}
    >
      <KeywordFields form={form} lead={lead} />
      {typed
        ? form.input("current_position", "Position today (optional)", {
            numeric: true,
            hint: `Typed by hand, as this website has no Search Console property. 1 is the top. ${last} Empty leaves it as it is.`,
          })
        : null}
      {lead
        ? form.select(
            "active",
            "Tracking",
            [
              { id: "yes", label: "Tracked" },
              { id: "no", label: "Taken off the list" },
            ],
            undefined,
            "A keyword is taken off, not deleted. It can be brought back.",
          )
        : null}
    </Shell>
  );
}

// ---------------------------------------------------------------- issues

function IssueFields({
  form,
  lead,
  owners,
}: {
  form: Fields;
  lead: boolean;
  owners: Option[];
}) {
  return (
    <>
      {form.input("title", "What is wrong", { required: true })}
      {form.input("found_on", "Found on (optional)", {
        type: "date",
        hint: "Empty means today.",
      })}
      {lead ? (
        <>
          {form.select("severity", "Severity", SEVERITIES)}
          {form.select("owner_id", "Owner (optional)", owners, "No owner yet")}
          {form.input("due_on", "Due (optional)", { type: "date" })}
          {form.input("agreed_for_month", "Agreed for the month (optional)", {
            type: "month",
          })}
          {form.tick("priority", "Priority for that month")}
        </>
      ) : null}
    </>
  );
}

const ISSUE: Start = {
  title: "",
  found_on: "",
  severity: "medium",
  owner_id: "",
  due_on: "",
  agreed_for_month: "",
  priority: "",
};

export function AddIssueForm({
  siteId,
  lead,
  owners,
}: {
  siteId: string;
  lead: boolean;
  owners: Option[];
}) {
  const form = useFields(addIssue, "new-issue", ISSUE, "look");
  return (
    <Shell
      label="Add an issue"
      form={form}
      button="Add issue"
      hidden={{ site_id: siteId }}
    >
      <IssueFields form={form} lead={lead} owners={owners} />
    </Shell>
  );
}

export function IssueForm({
  id,
  start,
  lead,
  owners,
}: {
  id: string;
  start: Start;
  lead: boolean;
  owners: Option[];
}) {
  const form = useFields(saveIssue, "issue", start);
  return (
    <Shell
      label="Change the issue"
      form={form}
      button="Save issue"
      hidden={{ id }}
    >
      {form.select("status", "Status", STATUSES)}
      {form.input("fixed_on", "Fixed on (optional)", {
        type: "date",
        hint: "Only with the status Fixed. Empty means today.",
      })}
      <IssueFields form={form} lead={lead} owners={owners} />
    </Shell>
  );
}
