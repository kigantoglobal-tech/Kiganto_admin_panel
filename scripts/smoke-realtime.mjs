#!/usr/bin/env node
// Deploy smoke check (P1-T23, from P1-T09): hosted Realtime refuses public channels. With "Allow public
// access" off (private_only, pinned by staging-settings.mjs), an anonymous join to a public
// thread:<id> channel must be refused. Run after every deploy:
//
//   SMOKE_SUPABASE_URL=https://<ref>.supabase.co SMOKE_SUPABASE_ANON_KEY=<publishable key> \
//     node scripts/smoke-realtime.mjs
//
// It speaks the Phoenix protocol Realtime uses (vsn 1.0.0): one phx_join with private: false, then reads
// the phx_reply. "error" passes; "ok" fails (anyone can listen on public channels); no reply in 15 s
// fails (inconclusive counts as a failure). Prints no key or URL. Node 22+ (global WebSocket).

import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Joins thread:<random id> as anon; resolves {ok, lines}. `WebSocketImpl` is for tests. */
export function checkPublicJoinRefused(baseUrl, key, { WebSocketImpl = globalThis.WebSocket, timeoutMs = 15000 } = {}) {
  const url = `${baseUrl.replace(/^http/, "ws").replace(/\/+$/, "")}/realtime/v1/websocket?apikey=${encodeURIComponent(key)}&vsn=1.0.0`;
  const topic = `realtime:thread:${randomUUID()}`;
  return new Promise((done) => {
    let settled = false;
    let socket;
    const finish = (ok, line) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket?.close();
      } catch {
        // already closed
      }
      done({ ok, lines: [line] });
    };
    const timer = setTimeout(() => finish(false, "FAIL realtime: no answer to the join in time (inconclusive)"), timeoutMs);
    try {
      socket = new WebSocketImpl(url);
    } catch (error) {
      finish(false, `FAIL realtime: could not connect (${error instanceof Error ? error.name : "error"})`);
      return;
    }
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({
        topic,
        event: "phx_join",
        payload: { config: { broadcast: { self: false }, presence: { key: "" }, private: false } },
        ref: "1",
        join_ref: "1",
      }));
    });
    socket.addEventListener("message", (event) => {
      let msg;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (msg?.topic !== topic || msg?.event !== "phx_reply" || msg?.ref !== "1") return;
      if (msg.payload?.status === "ok") finish(false, "FAIL realtime: an anonymous join to a public thread channel was accepted (turn off Allow public access)");
      else finish(true, "ok   realtime: an anonymous join to a public thread channel was refused");
    });
    socket.addEventListener("close", () => finish(false, "FAIL realtime: the connection closed before the join was answered"));
    socket.addEventListener("error", () => finish(false, "FAIL realtime: connection error"));
  });
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const url = process.env.SMOKE_SUPABASE_URL ?? "";
  const key = process.env.SMOKE_SUPABASE_ANON_KEY ?? "";
  if (!/^https:\/\//.test(url) || key.length < 20) {
    console.error("smoke-realtime: set SMOKE_SUPABASE_URL (https://<ref>.supabase.co) and SMOKE_SUPABASE_ANON_KEY (the publishable key)");
    process.exit(2);
  }
  const { ok, lines } = await checkPublicJoinRefused(url, key);
  for (const line of lines) console.log(line);
  console.log(ok ? "smoke-realtime: PASS" : "smoke-realtime: FAIL");
  process.exit(ok ? 0 : 1);
}
