// deno test (from supabase/functions/_shared): email content and the shared caller check.
import { assert, assertEquals } from "@std/assert";
import {
  CRON_SECRET_HEADER,
  CRON_SIGNATURE_HEADER,
  cronSignature,
  isSignedCronCall,
  MIN_SECRET_LENGTH,
  refuseUnlessCron,
  sameSecret,
} from "./auth.ts";
import { deepLink, digestEmail, isPlainPath, notificationEmail, oneLine } from "./render.ts";

const APP = "https://os.kigantoglobal.test";

Deno.test("deep links: plain paths on the panel's origin; anything else opens the inbox", () => {
  assertEquals(deepLink(APP, "/tasks/KG-1001?thread=t1&msg=m1"), `${APP}/tasks/KG-1001?thread=t1&msg=m1`);
  assertEquals(deepLink(`${APP}/ignored/path`, "/ads?alert=a1"), `${APP}/ads?alert=a1`);
  assertEquals(deepLink(APP, "//evil.test/x"), `${APP}/inbox`);
  assertEquals(deepLink(APP, "https://evil.test/x"), `${APP}/inbox`);
  assertEquals(deepLink(APP, "/\\evil.test"), `${APP}/inbox`);
  assertEquals(deepLink(APP, null), `${APP}/inbox`);
  // Control characters and backslashes anywhere (security L-4): URL parsers drop tabs and newlines and
  // read a backslash as "/", so "/\t/evil.test" would resolve to https://evil.test/.
  for (const bad of ["/\t/evil.test", "/\n/evil.test", "/\r/evil.test", "/tasks\u0000x", "/tasks\u007f", "/tasks/a\\b", "/\u001f/x"]) {
    assertEquals(deepLink(APP, bad), `${APP}/inbox`, JSON.stringify(bad));
    assertEquals(isPlainPath(bad), false, JSON.stringify(bad));
  }
  assertEquals(new URL("/\t/evil.test", APP).host, "evil.test", "why: the browser would leave the origin");
  assert(isPlainPath("/tasks/KG-1001?thread=t1&msg=m1#x"));
});

Deno.test("notification email: title, button and the no-reply line; escaped; one-line subject", () => {
  const mail = notificationEmail({
    displayName: "Asha T.",
    title: "Isha T. assigned you <b>an instruction</b>\r\nBcc: x@evil.test",
    url: `${APP}/tasks/KG-1001?thread=t1&msg=m1`,
  });
  assertEquals(mail.subject, "Isha T. assigned you <b>an instruction</b> Bcc: x@evil.test");
  assert(!/[\r\n]/.test(mail.subject));
  assert(mail.html.includes("Isha T. assigned you &lt;b&gt;an instruction&lt;/b&gt;"));
  assert(!mail.html.includes("<b>an instruction"));
  assert(mail.html.includes(`href="${APP}/tasks/KG-1001?thread=t1&amp;msg=m1"`));
  assert(mail.html.includes("Open in Kiganto OS"));
  assert(mail.text.includes("Replying to this email is not supported."));
  assert(mail.text.includes(`Open in Kiganto OS: ${APP}/tasks/KG-1001?thread=t1&msg=m1`));
  assert(mail.html.includes("Hello Asha T.,"));
});

Deno.test("digest email: sections with counts, links, overdue marks and 'and N more'", () => {
  const mail = digestEmail({
    displayName: null,
    title: "Your morning digest: 12 remarks waiting, 1 alert",
    appUrl: APP,
    sections: [
      {
        key: "remarks_waiting",
        count: 12,
        items: [
          { label: "KG-1001 · Draft the January content calendar", link: "/tasks/KG-1001?thread=t1", overdue: true },
          { label: "Demo Foods", link: "/brands/demo-foods?thread=t2", overdue: false },
        ],
      },
      { key: "replies", count: 1, items: [{ label: "Jai T. replied on KG-1002 · Plan (2 replies)", link: "/tasks/KG-1002?thread=t3", overdue: false }] },
      { key: "alerts", count: 1, items: [{ label: "Data out of date · Meta", link: "/admin?alert=a1", overdue: false }] },
    ],
  });
  assertEquals(mail.subject, "Your morning digest: 12 remarks waiting, 1 alert");
  assert(mail.text.includes("Remarks waiting for you (12)"));
  assert(mail.text.includes(`- KG-1001 · Draft the January content calendar (overdue): ${APP}/tasks/KG-1001?thread=t1`));
  assert(mail.text.includes("- and 10 more"));
  assert(mail.text.includes("Replies you have not read (1)"));
  assert(mail.text.includes("Alerts you own (1)"));
  assert(mail.html.includes("Hello,"));
  assert(mail.text.includes(`Open Kiganto OS: ${APP}/inbox`));
});

Deno.test("oneLine: no line breaks, at most 200 characters", () => {
  assertEquals(oneLine("a\nb\r\nc\td"), "a b c d");
  assertEquals(oneLine("x".repeat(500)).length, 200);
});

const SECRET = "fixture-cron-secret-".padEnd(MIN_SECRET_LENGTH + 8, "x"); // made-up, not a credential

function post(headers: Record<string, string> = {}, method = "POST"): Request {
  return new Request("http://localhost/functions/v1/dispatch", { method, headers, body: method === "POST" ? "{}" : undefined });
}

const NOW = 1_767_225_600; // 2026-01-01T00:00:00Z, a fixed clock for the signature checks

Deno.test("cron signature: the same value as SQL private.cron_signature (shared test vector)", async () => {
  // supabase/tests/delivery/01_cron.test.sql checks this exact value from SQL.
  assertEquals(
    await cronSignature("fixture-cron-secret-xxxxxxxxxxxxxxxxxxxx", NOW, "dispatch"),
    "t=1767225600,v1=c766c591cabc61cff44c85771185544378f4c6ee98dc337556a7be90fe41180a",
  );
});

Deno.test("cron check: a fresh signature for this function and this secret; nothing else", async () => {
  const signed = async (t: number, name = "dispatch", secret = SECRET) =>
    post({ [CRON_SIGNATURE_HEADER]: await cronSignature(secret, t, name) });
  assertEquals(await isSignedCronCall(await signed(NOW), SECRET, "dispatch", NOW), true);
  assertEquals(await isSignedCronCall(await signed(NOW - 60), SECRET, "dispatch", NOW), true, "60 s old");
  assertEquals(await isSignedCronCall(await signed(NOW - 61), SECRET, "dispatch", NOW), false, "61 s old");
  assertEquals(await isSignedCronCall(await signed(NOW + 30), SECRET, "dispatch", NOW), true, "30 s skew");
  assertEquals(await isSignedCronCall(await signed(NOW + 31), SECRET, "dispatch", NOW), false, "31 s ahead");
  assertEquals(await isSignedCronCall(await signed(NOW, "digest"), SECRET, "dispatch", NOW), false, "another function's");
  assertEquals(await isSignedCronCall(await signed(NOW, "dispatch", `${SECRET}y`), SECRET, "dispatch", NOW), false);
  // the time is part of what is signed: a moved t with the old MAC is refused
  const mac = (await cronSignature(SECRET, NOW - 50, "dispatch")).split(",")[1];
  assertEquals(await isSignedCronCall(post({ [CRON_SIGNATURE_HEADER]: `t=${NOW},${mac}` }), SECRET, "dispatch", NOW), false);
  // the secret itself (P1-T12's header) or in the signature header, a bearer token, junk: refused
  assertEquals(await isSignedCronCall(post({ [CRON_SECRET_HEADER]: SECRET }), SECRET, "dispatch", NOW), false);
  assertEquals(await isSignedCronCall(post({ [CRON_SIGNATURE_HEADER]: SECRET }), SECRET, "dispatch", NOW), false);
  assertEquals(await isSignedCronCall(post({ Authorization: "Bearer fixture.jwt" }), SECRET, "dispatch", NOW), false);
  assertEquals(await isSignedCronCall(post({ [CRON_SIGNATURE_HEADER]: "t=1,v1=00" }), SECRET, "dispatch", NOW), false);
  // a short or unset secret refuses everyone, even a signature made with it
  const short = post({ [CRON_SIGNATURE_HEADER]: await cronSignature("short", NOW, "dispatch") });
  assertEquals(await isSignedCronCall(short, "short", "dispatch", NOW), false);
  assertEquals(await isSignedCronCall(await signed(NOW), undefined, "dispatch", NOW), false);
  assertEquals((await refuseUnlessCron(post({}, "GET"), SECRET, "dispatch", NOW))?.status, 405);
  assertEquals((await refuseUnlessCron(post(), SECRET, "dispatch", NOW))?.status, 401);
  assertEquals((await refuseUnlessCron(post({ [CRON_SECRET_HEADER]: SECRET }), SECRET, "dispatch", NOW))?.status, 401);
  assertEquals(await refuseUnlessCron(await signed(NOW), SECRET, "dispatch", NOW), null);
  // without a clock argument the wall clock is used
  const live = Math.floor(Date.now() / 1000);
  assertEquals(await refuseUnlessCron(await signed(live), SECRET, "dispatch"), null);
});

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

Deno.test("sameSecret compares every byte: a wrong secret whose hash shares the first byte (or 2) is refused", async () => {
  const right = await sha256(SECRET);
  const found: Record<number, string> = {};
  for (let i = 0; i < 300_000 && !(found[1] && found[2]); i += 1) {
    const candidate = `${SECRET.slice(0, -6)}${i.toString(36).padStart(6, "0")}`;
    if (candidate === SECRET) continue;
    const h = await sha256(candidate);
    if (h[0] === right[0] && !found[1]) found[1] = candidate;
    if (h[0] === right[0] && h[1] === right[1] && !found[2]) found[2] = candidate;
  }
  assert(found[1] && found[2], "test setup: candidates found");
  assertEquals(await sameSecret(found[1], SECRET), false, "same first hash byte");
  assertEquals(await sameSecret(found[2], SECRET), false, "same first two hash bytes");
  assertEquals(await sameSecret(`${SECRET.slice(0, -1)}y`, SECRET), false, "last character differs");
  assertEquals(await sameSecret(SECRET, SECRET), true);
});
