import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactElement } from "react";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeadForm } from "@/app/(app)/admin/people-roles/_components/LeadForm";
import {
  ExitForm,
  PlaceForm,
  RemitForm,
} from "@/app/(app)/admin/people-roles/_components/PeopleRolesForms";
import {
  CampaignForm,
  NewAccountForm,
  NewChangeForm,
  NewCheckForm,
} from "@/app/(app)/agency/ads/_components/forms";
import {
  CorrectForm,
  NewPostForm,
  QcForm,
  ReviewForm,
} from "@/app/(app)/agency/content/_components/forms";
import { DisclosureForm } from "@/app/(app)/agency/influencers/_components/forms";
import { AddIssueForm } from "@/app/(app)/agency/seo/_components/forms";
import {
  CreateInvoiceForm,
  PaymentForm,
  VoidInvoiceForm,
} from "@/app/(app)/billing/_components/InvoiceForms";
import {
  CountsForm,
  RecommendationForm,
} from "@/app/(app)/brands/[slug]/_components/CompetitorsForms";
import { NOT_COUNTED } from "@/app/(app)/brands/[slug]/_components/CompetitorsModel";
import { IssueLogForm } from "@/app/(app)/brands/[slug]/_components/IssuesForms";
import { ScopeForm } from "@/app/(app)/brands/[slug]/_components/ScopeForms";
import {
  ArchiveContactForm,
  NewBrandForm,
} from "@/app/(app)/brands/_components/BrandEditForms";
import {
  ContactForm,
  HealthForm,
  LinkForm,
  MemberForm,
} from "@/app/(app)/brands/_components/BrandForms";
import { MeetingForm } from "@/app/(app)/calendar/_components/MeetingForm";
import { BookInterviewForm } from "@/app/(app)/hiring/_components/BookInterviewForm";
import {
  AddCandidateForm,
  FeedbackForm,
  MoveCandidateForm,
  RaiseRequisitionForm,
} from "@/app/(app)/hiring/_components/HiringForms";
import {
  ManageReviewForm,
  StartReviewsForm,
} from "@/app/(app)/people/[id]/_components/ReviewForms";
import {
  AskHrForm,
  AskLeaveForm,
  AssignPolicyForm,
  GiveToHrForm,
} from "@/app/(app)/people/_components/PeopleForms";
import { AddHolidayForm } from "@/app/(app)/people/holidays/_components/HolidayForms";
import { AddPlatformForm } from "@/app/(app)/sales/[code]/_components/OnboardingForms";
import { HandoffMoveForm } from "@/app/(app)/tasks/_components/HandoffForms";
import { NewTaskForm } from "@/app/(app)/tasks/_components/NewTaskForm";
import { TaskEditForm } from "@/app/(app)/tasks/_components/TaskEditForm";
import { TechForm } from "@/app/(app)/tech/_components/TechForm";
import { ONCE, REPEAT, SENT } from "@/lib/once";

// React resets a form after its action. A radio, tick box, dropdown or date
// must then still show what the person chose, the words of the form must say
// the same, and the next press must send it (P5, finding F-1: a request for
// the Founder alone went to HR). Every form with such a control that is sent
// through an action stands here once, or shares its fields with one that does.

type Sent = [string, string][];
const server = vi.hoisted(() => {
  const sent: [string, string][][] = [];
  const state = { lost: false };
  const action = async (_: object, data: FormData) => {
    const entries = [...data.entries()].map(
      ([name, value]) => [name, String(value)] as [string, string],
    );
    sent.push(entries);
    if (state.lost) throw new TypeError("Failed to fetch");
    const values: Record<string, string> = {};
    for (const [name, value] of entries)
      values[name] = name in values ? `${values[name]} ${value}` : value;
    return { error: "Refused", values };
  };
  return {
    sent,
    state,
    action,
    all: (...names: string[]) =>
      Object.fromEntries(names.map((name) => [name, action])),
  };
});
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/app/(app)/admin/people-roles/actions", () =>
  server.all("savePlace", "saveExit", "giveRemit", "saveLead", "endGrant"),
);
vi.mock("@/app/(app)/agency/ads/actions", () =>
  server.all(
    ...["addAccount", "saveDetails", "saveLimits", "setAccountArchived"],
    ...["saveCampaign", "saveStudioLink", "addChange", "saveChange"],
    "addCheck",
  ),
);
vi.mock("@/app/(app)/agency/content/actions", () =>
  server.all(
    ...["createPost", "savePost", "savePeople", "movePost", "publishPost"],
    ...["recordLive", "saveLive", "takeBackLive", "saveCorrect", "passQc"],
    ...["reviewPost", "createAccount", "saveAccount", "createTemplate"],
    ...["saveTemplate", "chooseTemplate"],
  ),
);
vi.mock("@/app/(app)/agency/seo/actions", () =>
  server.all(
    ...["createSite", "addKeyword", "addIssue", "saveSite", "saveKeyword"],
    "saveIssue",
  ),
);
vi.mock("@/app/(app)/agency/influencers/actions", () =>
  server.all(
    ...["createCreator", "saveProfile", "saveContact", "saveAssessment"],
    ...["logOutreach", "updateOutreach", "createCampaign", "saveCampaign"],
    ...["addCreator", "moveEntry", "goLive", "savePlan", "saveFee"],
    ...["saveDisclosure", "saveResults", "saveRights"],
  ),
);
vi.mock("@/app/(app)/billing/actions", () =>
  server.all(
    ...["createInvoice", "editInvoice", "markInvoiceSent", "voidInvoice"],
    ...["markInvoiceNotSent", "recordPayment", "editPayment", "cancelPayment"],
  ),
);
vi.mock("@/app/(app)/blockers/actions", () =>
  server.all("raiseBlocker", "editBlocker"),
);
vi.mock("@/app/(app)/brands/actions", () =>
  server.all(
    ...["createBrand", "saveBrand", "setContactArchived", "setLinkArchived"],
    ...["reviewHealth", "saveContact", "addMember", "endMember", "saveLink"],
  ),
);
vi.mock("@/app/(app)/brands/[slug]/_components/CompetitorsActions", () =>
  server.all(
    ...["saveCompetitor", "setCompetitorArchived", "saveCounts"],
    "saveRecommendation",
  ),
);
vi.mock("@/app/(app)/brands/[slug]/_components/IssuesActions", () =>
  server.all("logIssue", "editIssue", "moveIssue"),
);
vi.mock("@/app/(app)/brands/[slug]/_components/ScopeActions", () =>
  server.all("endLoadedScope"),
);
vi.mock("@/app/(app)/calendar/actions", () =>
  server.all("saveMeeting", "closeMeeting", "respondToMeeting"),
);
vi.mock("@/app/(app)/handoffs/actions", () =>
  server.all("requestHandoff", "makeHandoffTask", "moveHandoff"),
);
vi.mock("@/app/(app)/hiring/actions", () =>
  server.all(
    ...["raiseRequisition", "saveRequisition", "decideRequisition"],
    ...["moveRequisition", "addCandidate", "saveCandidate", "moveCandidate"],
    ...["askInterview", "dropInterview", "cancelInterview", "bookInterview"],
    "sendFeedback",
  ),
);
vi.mock("@/app/(app)/people/actions", () =>
  server.all(
    ...["askLeave", "moveLeave", "askHr", "giveRequestToHr", "saveCapacity"],
    ...["withdrawHrRole", "moveHrRequest", "assignPolicy", "savePerson"],
    ...["acknowledgePolicy", "savePrivate"],
  ),
);
vi.mock("@/app/(app)/people/_components/JoinerSetupPanel.actions", () =>
  server.all("tickJoinerItem"),
);
vi.mock("@/app/(app)/people/holidays/actions", () =>
  server.all("addHoliday", "changeHoliday", "removeHoliday"),
);
vi.mock("@/app/(app)/people/reviews-actions", () =>
  server.all(
    ...["startReviews", "manageReview", "cancelReview", "acknowledgeReview"],
    "correctReview",
  ),
);
vi.mock("@/app/(app)/sales/[code]/_components/Onboarding.actions", () =>
  server.all(
    ...["saveChecklistItem", "savePlatformAccess", "addPlatform"],
    "linkDealBrand",
  ),
);
vi.mock("@/app/(app)/tasks/actions", () =>
  server.all("createTask", "editTask", "linkTaskToSowLine"),
);

const LIST = ["one", "two", "three"].map((id) => ({
  id,
  label: `Label ${id}`,
  name: `Name ${id}`,
  hasLogin: true,
}));
const TASK = {
  title: "Post",
  description: "",
  brand_id: "",
  project_id: "",
  assignee_id: "one",
  reviewer_id: "",
  due: "2027-03-01T19:30",
  priority: "normal",
  effort: "s",
};

const FORMS: Record<string, ReactElement> = {
  "ask HR": <AskHrForm founder="yes" />,
  "give a request to HR": <GiveToHrForm id="r" seen="v" about="request" />,
  "ask for leave": <AskLeaveForm />,
  "assign a policy": (
    <AssignPolicyForm known={[]} departments={LIST} people={LIST} />
  ),
  "role and place": (
    <PlaceForm
      id="p"
      current={{
        role: "employee",
        unit_id: "one",
        department_id: null,
        manager_id: null,
      }}
      roles={["employee", "team_lead", "hr"]}
      units={[{ id: "one", name: "One", departments: LIST }] as never}
      managers={LIST}
      fixed={{ place: false, manager: false }}
    />
  ),
  "last day": (
    <ExitForm
      id="p"
      name="Jai"
      current={{ exit_on: null, employment_status: "active" }}
      work=""
    />
  ),
  "more to oversee": (
    <RemitForm
      id="p"
      units={[{ id: "one", name: "One", departments: LIST }] as never}
    />
  ),
  "head of a unit": (
    <LeadForm
      scope="unit"
      id="u"
      name="Unit"
      current={{ person_id: null }}
      holder={null}
      choices={LIST.map(({ id, name }) => ({
        person_id: id,
        name,
        role: "team_lead" as const,
        leaves_on: null,
        hint: null,
      }))}
    />
  ),
  "ad account": <NewAccountForm brands={LIST} limits />,
  "ad campaign": (
    <CampaignForm
      campaign={{
        id: "c",
        planned_launch_on: null,
        priority: false,
        version: "v",
        label: "Campaign",
      }}
      setsPriority
    />
  ),
  "ad change": <NewChangeForm accountId="a" campaigns={LIST} />,
  "ad check": <NewCheckForm accountId="a" today="2027-01-04" />,
  "new post": (
    <NewPostForm brands={LIST} owners={LIST} brandId={null} plannedAt="" />
  ),
  "was the post right": <CorrectForm id="p" correct={false} />,
  "QC checklist": (
    <QcForm
      id="p"
      version={1}
      template={{
        id: "t",
        name: "List",
        points: [{ code: "a", question: "Is it right?", required: false }],
      }}
      late={false}
    />
  ),
  "client's answer on a post": <ReviewForm id="p" version={1} client />,
  "influencer disclosure": (
    <DisclosureForm id="d" liveUrl="https://example.test" start={{}} />
  ),
  "SEO issue": <AddIssueForm siteId="s" lead owners={LIST} />,
  invoice: (
    <CreateInvoiceForm
      contracts={LIST}
      brands={LIST}
      billTo=""
      start={{
        number: "",
        period_month: "",
        issued_on: "",
        due_on: "",
        amount: "",
        gst: "",
        pdf_url: "",
      }}
    />
  ),
  payment: <PaymentForm id="i" today="2027-01-04" left="" />,
  "void an invoice": <VoidInvoiceForm id="i" />,
  "count a competitor": (
    <CountsForm
      id="c"
      name="Rival"
      week={{
        ...NOT_COUNTED,
        week: "2027-01-04",
        updated_at: null,
        version: "v",
      }}
    />
  ),
  recommendation: (
    <RecommendationForm
      brand={{ id: "b", name: "Foods" }}
      row={{
        id: "r",
        text: "More reels",
        source: null,
        status: "open",
        created_at: "",
        updated_at: "v",
        by: null,
      }}
    />
  ),
  "client issue": (
    <IssueLogForm
      brandId="b"
      owners={LIST}
      departments={LIST}
      defaultOwner={null}
    />
  ),
  "end of a loaded scope": (
    <ScopeForm
      current={{ id: "s", end_on: "2027-01-04", version: "v" }}
      name="Scope"
      canTakeBack
    />
  ),
  "new brand": <NewBrandForm managers={LIST} />,
  "archive a contact": (
    <ArchiveContactForm id="c" name="Dev" successors={LIST} last={false} />
  ),
  "health review": (
    <HealthForm
      brand={{
        id: "b",
        health: "green",
        health_reason: null,
        health_updated_at: null,
      }}
    />
  ),
  "client contact": <ContactForm brandId="b" startsPrimary />,
  "brand link": <LinkForm brandId="b" />,
  "brand member": (
    <MemberForm
      brandId="b"
      people={LIST}
      roles={["executor", "reviewer"]}
      today="2027-01-04"
    />
  ),
  meeting: (
    <MeetingForm
      me={{ id: "me", label: "Me" }}
      people={LIST}
      brands={LIST}
      opportunities={LIST}
      initial={{
        people: JSON.stringify([{ id: "one", required: true }]),
      }}
      googleConnected={false}
    />
  ),
  interview: (
    <BookInterviewForm
      candidateId="c"
      start={{
        interview_id: null,
        version: "",
        starts: "",
        ends: "",
        location: "",
        people: ["one"],
      }}
      interviewers={LIST}
    />
  ),
  requisition: (
    <RaiseRequisitionForm
      start={{
        department_id: "one",
        role_title: "",
        skills: null,
        urgency: "medium",
        reason: null,
      }}
      departments={LIST}
    />
  ),
  candidate: (
    <AddCandidateForm
      requisitionId="r"
      recruiters={LIST}
      me={null}
      hidesEmail={false}
    />
  ),
  "next step of a candidate": (
    <MoveCandidateForm
      id="c"
      stage="screened"
      moves={["interview", "rejected"]}
    />
  ),
  "interview feedback": <FeedbackForm id="i" />,
  "start reviews": (
    <StartReviewsForm
      cycles={["2026-Q3", "2026-Q4"]}
      usual="2026-Q4"
      today="2027-01-04"
      people={LIST}
    />
  ),
  "reviewer of a review": (
    <ManageReviewForm
      id="r"
      current={{ reviewer_id: "one", due_on: "2027-01-04" }}
      reviewers={LIST}
    />
  ),
  holiday: <AddHolidayForm from="2027-01-01" />,
  "platform of a client": (
    <AddPlatformForm
      brandId="b"
      platforms={["instagram", "facebook"] as never}
    />
  ),
  "close a handoff": <HandoffMoveForm id="h" status="accepted" />,
  "new task": (
    <NewTaskForm
      options={{ departments: LIST, brands: LIST, people: LIST }}
      projects={[{ id: "p1", label: "Project", brandId: null }]}
      sowLines={[{ id: "l1", label: "Line", brandId: "three" }] as never}
      meId="one"
      defaultDue="2027-01-04T19:30"
      defaultDepartment="one"
    />
  ),
  "edit a task": (
    <TaskEditForm
      taskId="t"
      rights="all"
      inReview={false}
      task={TASK}
      people={LIST}
      brands={LIST}
      projects={[{ id: "p1", label: "Project", brandId: null }]}
      names={{ assignee: "", reviewer: "", brand: "", project: "" }}
    />
  ),
  "AI and Tech": (
    <TechForm
      action={server.action}
      label="Defect"
      submit="Save"
      fields={[
        { name: "when", label: "When", type: "date" },
        { name: "ok", label: "Checked", type: "checkbox" },
        {
          name: "who",
          label: "Who",
          type: "select",
          options: LIST,
          empty: "Nobody",
        },
      ]}
    />
  ),
};

const form = () => document.querySelector("form") as HTMLFormElement;
const inputs = (type: string) => [
  ...form().querySelectorAll<HTMLInputElement>(
    `input[type="${type}"]:not(:disabled)`,
  ),
];
const DATES: Record<string, string> = {
  date: "2027-01-05",
  "datetime-local": "2027-01-05T10:00",
  month: "2027-02",
};

/** Chooses something else than the form starts with, in every control. */
function choose() {
  for (const select of form().querySelectorAll("select")) {
    const other = [...select.options]
      .map((o) => o.value)
      .filter((value) => value && value !== select.value)
      .pop();
    if (other) fireEvent.change(select, { target: { value: other } });
  }
  const groups = new Map(inputs("radio").map((radio) => [radio.name, radio]));
  for (const last of groups.values()) fireEvent.click(last);
  for (const box of inputs("checkbox")) fireEvent.click(box);
  // What a choice brought up is filled in too.
  for (const field of form().querySelectorAll<
    HTMLInputElement | HTMLTextAreaElement
  >("textarea, input:not([type=hidden], [type=radio], [type=checkbox])"))
    fireEvent.change(field, {
      target: { value: DATES[field.type] ?? "Two" },
    });
}

/** What would be sent now: what the controls show. */
const shown = (): Sent =>
  [...new FormData(form()).entries()].map(([name, value]) => [
    name,
    String(value),
  ]);
const plain = (sent: Sent) =>
  sent
    .filter(([name]) => ![ONCE, REPEAT, SENT, "to"].includes(name))
    .map((pair) => pair.join("="))
    .sort();
/** The words of the form: hints, legends and buttons, without the answer. */
function words() {
  const copy = form().cloneNode(true) as HTMLElement;
  for (const other of copy.querySelectorAll(
    '[role="alert"], [role="status"], textarea, option',
  ))
    other.remove();
  return copy.textContent;
}
async function press() {
  const before = server.sent.length;
  form().noValidate = true;
  const button = [
    ...form().querySelectorAll<HTMLButtonElement>('button[type="submit"]'),
  ].find((b) => !b.disabled) as HTMLButtonElement;
  fireEvent.click(button);
  await waitFor(() => expect(server.sent).toHaveLength(before + 1));
  await waitFor(() =>
    expect(form().querySelector('button[type="submit"]')).toBeEnabled(),
  );
  return server.sent[before];
}

beforeEach(() => {
  server.sent.length = 0;
  server.state.lost = false;
});
afterEach(cleanup);

describe("what a form shows, says and sends stays the same after an answer", () => {
  it.each(
    Object.entries(FORMS).flatMap(([name, element]) =>
      [false, true].map((lost) => [name, lost, element] as const),
    ),
  )("%s (no answer: %s)", async (_name, lost, element) => {
    server.state.lost = lost;
    render(element);
    // One that opens in place.
    if (!form()) fireEvent.click(screen.getAllByRole("button")[0]);
    choose();
    const chosen = plain(shown());
    const said = words();
    for (const _ of [1, 2, 3]) {
      expect(plain(await press())).toEqual(chosen);
      expect(plain(shown())).toEqual(chosen);
      expect(words()).toBe(said);
    }
  });

  it("asking HR: the choice of the Founder is never sent as HR", async () => {
    render(FORMS["ask HR"]);
    const founder = () =>
      screen.getByRole("radio", { name: /Only the Founder will read it/ });
    fireEvent.click(founder());
    for (const _ of [1, 2]) {
      const sent = Object.fromEntries(await press());
      expect(sent).toMatchObject({
        readers: "founder",
        readers_shown: "founder",
      });
      expect(founder()).toBeChecked();
      expect(
        screen.getByRole("button", { name: "Send to the Founder" }),
      ).toBeEnabled();
    }
  });
});

// ------------------------------------------------------------- in the source

const SRC = join(process.cwd(), "src");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith(".tsx") && !entry.name.includes(".test.")
      ? [path]
      : [];
  });
}

/**
 * Controls that a reset puts back without telling React: a radio or tick box
 * with `checked`, a dropdown, both without a `key`, in a form with an action.
 * A form that is sent from onSubmit is not reset; FormSelect has its key.
 */
export function resettable(text: string): string[] {
  const file = ts.createSourceFile(
    "x.tsx",
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: string[] = [];
  const attributes = (node: ts.JsxOpeningLikeElement) =>
    new Map(
      node.attributes.properties
        .filter(ts.isJsxAttribute)
        .map((a) => [a.name.getText(), a.initializer?.getText() ?? ""]),
    );
  const visit = (node: ts.Node, reset: boolean) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      const has = attributes(node);
      const state =
        (tag === "input" && has.has("checked")) ||
        (tag === "select" && (has.has("name") || has.has("defaultValue")));
      if (reset && state && !has.has("key"))
        found.push(
          `${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${tag}`,
        );
    }
    const inside =
      ts.isJsxElement(node) && node.openingElement.tagName.getText() === "form"
        ? // <form action="/x"> or {`/x`} opens a page; the page is built anew.
          /^\{\w+\}$/.test(
            attributes(node.openingElement).get("action") ?? "",
          ) && !attributes(node.openingElement).has("onSubmit")
        : reset;
    node.forEachChild((child) => visit(child, inside));
  };
  visit(file, false);
  return found;
}

describe("controls held in state in a form with an action", () => {
  it("are made anew after each answer", () => {
    const hits = sources(SRC).flatMap((path) =>
      resettable(readFileSync(path, "utf8")).map(
        (hit) => `${relative(SRC, path).replaceAll("\\", "/")}:${hit}`,
      ),
    );
    expect(hits).toEqual([]);
  }, 60_000);

  it.each([
    ["<form action={action}><input type='radio' checked={a} /></form>", 1],
    ["<form action={a}><input key={round} checked={a} /></form>", 0],
    ["<form action={a}><select name='x' defaultValue={v} /></form>", 1],
    ["<form action={a}><FormSelect name='x' defaultValue={v} /></form>", 0],
    ["<form onSubmit={send}><input checked={a} /></form>", 0],
    ["<form action='/reports'><select name='x' /></form>", 0],
    ["<form action={a}><input type='checkbox' defaultChecked={a} /></form>", 0],
  ])("%s", (code, count) => {
    expect(resettable(`const x = ${code};`)).toHaveLength(count);
  });
});
