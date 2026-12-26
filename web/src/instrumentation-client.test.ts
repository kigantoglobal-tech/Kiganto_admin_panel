import { expect, it } from "vitest";
import "./instrumentation-client";
import { z } from "zod";

// The browser reports a violation of the content security policy when zod
// tries `new Function`, even though zod catches the error (P5-T01).
it("zod does not try to build code in the browser", () => {
  expect(z.config().jitless).toBe(true);
  const real = globalThis.Function;
  let tried = 0;
  globalThis.Function = new Proxy(real, {
    construct() {
      tried += 1;
      throw new EvalError("refused by the content security policy");
    },
  });
  try {
    expect(z.object({ a: z.string() }).parse({ a: "x" })).toEqual({ a: "x" });
  } finally {
    globalThis.Function = real;
  }
  expect(tried).toBe(0);
});
