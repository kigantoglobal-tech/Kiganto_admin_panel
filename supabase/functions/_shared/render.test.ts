// deno test (from supabase/functions/_shared): email content and the shared caller check.
import { assert, assertEquals } from "@std/assert";
import { CRON_SECRET_HEADER, isCronCaller, MIN_SECRET_LENGTH, refuseUnlessCron, sameSecret } from "./auth.ts";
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
      { key: "alerts", count: 1, items: [{ label: "Data out of date · Meta", link: "/admin?alert=a1", overdue: false }] },
    ],
  });
  assertEquals(mail.subject, "Your morning digest: 12 remarks waiting, 1 alert");
  assert(mail.text.includes("Remarks waiting for you (12)"));
  assert(mail.text.includes(`- KG-1001 · Draft the January content calendar (overdue): ${APP}/tasks/KG-1001?thread=t1`));
  assert(mail.text.includes("- and 10 more"));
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

Deno.test("cron check: only POST with the configured secret; short or unset secrets refuse everyone", async () => {
  assertEquals(await isCronCaller(post({ [CRON_SECRET_HEADER]: SECRET }), SECRET), true);
  assertEquals(await isCronCaller(post({ [CRON_SECRET_HEADER]: `${SECRET}y` }), SECRET), false);
  assertEquals(await isCronCaller(post({ Authorization: "Bearer fixture.jwt" }), SECRET), false);
  assertEquals(await isCronCaller(post({ [CRON_SECRET_HEADER]: "short" }), "short"), false);
  assertEquals(await isCronCaller(post({ [CRON_SECRET_HEADER]: "" }), undefined), false);
  assertEquals((await refuseUnlessCron(post({}, "GET"), SECRET))?.status, 405);
  assertEquals((await refuseUnlessCron(post(), SECRET))?.status, 401);
  assertEquals(await refuseUnlessCron(post({ [CRON_SECRET_HEADER]: SECRET }), SECRET), null);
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
  assertEquals(await isCronCaller(post({ [CRON_SECRET_HEADER]: found[1] }), SECRET), false);
  assertEquals(await sameSecret(`${SECRET.slice(0, -1)}y`, SECRET), false, "last character differs");
  assertEquals(await sameSecret(SECRET, SECRET), true);
});
