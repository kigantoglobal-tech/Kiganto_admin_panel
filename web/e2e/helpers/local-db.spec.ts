import { expect, test } from "@playwright/test";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  requireLocalSupabaseUrl,
} from "./local-db";

// Moved from f1-sign-in.spec.ts with the guard (P1-T08), unchanged.
test.describe("the local database guard", () => {
  const local = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

  test("accepts a plain local URL", () => {
    expect(isLocalDatabase(local, {})).toBe(true);
    expect(
      isLocalDatabase("postgres://postgres@localhost:5432/postgres", {}),
    ).toBe(true);
  });

  test("refuses any query string or fragment", () => {
    for (const url of [
      `${local}?host=db.remote.example`,
      `${local}?hostaddr=203.0.113.9`,
      `${local}?service=elsewhere`,
      `${local}?sslmode=require`,
      `${local}?`,
      `${local}#x`,
    ]) {
      expect(isLocalDatabase(url, {}), url).toBe(false);
    }
  });

  test("refuses other hosts, schemes and connection strings", () => {
    for (const url of [
      "postgresql://postgres@db.remote.example:5432/postgres",
      "postgresql://postgres@127.0.0.1.remote.example/postgres",
      "postgresql://postgres@127.0.0.1,db.remote.example/postgres",
      "postgresql://postgres:postgres@db.remote.example:5432,x@127.0.0.1:5432/postgres",
      "postgresql://user@evil@127.0.0.1:5432/postgres",
      "POSTGRESQL://postgres@127.0.0.1:5432/postgres",
      "postgresql://postgres@127.0.0.1:5432/postgres%3Fhost%3Ddb.remote.example",
      "postgresql://postgres@[::1]:5432/postgres",
      "http://127.0.0.1:54322/postgres",
      "host=127.0.0.1 dbname=postgres",
      "",
    ]) {
      expect(isLocalDatabase(url, {}), url).toBe(false);
    }
  });

  test("refuses when PGHOST, PGHOSTADDR or PGSERVICE is set", () => {
    for (const name of ["PGHOST", "PGHOSTADDR", "PGSERVICE"]) {
      expect(isLocalDatabase(local, { [name]: "127.0.0.1" }), name).toBe(false);
      expect(isLocalDatabase(local, { [name]: "" }), `${name} empty`).toBe(
        false,
      );
    }
  });
});

// P1-T08 security L-3: the Auth URL the specs sign test accounts up at.
test.describe("the local Supabase URL guard", () => {
  test("accepts plain http on 127.0.0.1 or localhost, any port", () => {
    for (const url of [
      "http://127.0.0.1:54321",
      "http://127.0.0.1:54321/",
      "http://localhost:54321",
      "http://127.0.0.1",
    ]) {
      expect(isLocalSupabaseUrl(url), url).toBe(true);
      expect(() => requireLocalSupabaseUrl(url), url).not.toThrow();
    }
  });

  test("refuses other hosts, schemes, user info, paths, queries and fragments", () => {
    for (const url of [
      "https://abcdefghijklmnop.supabase.co",
      "http://abcdefghijklmnop.supabase.co",
      "https://127.0.0.1:54321",
      "http://127.0.0.1.remote.example:54321",
      "http://localhost.remote.example:54321",
      "http://remote.example#@127.0.0.1:54321",
      "http://remote.example?@127.0.0.1:54321",
      "http://user@127.0.0.1:54321",
      "http://127.0.0.1:54321@remote.example",
      "http://remote.example\\@127.0.0.1:54321",
      "http://127.0.0.1:54321/auth/v1",
      "http://127.0.0.1:54321?x=1",
      "http://127.0.0.1:54321#x",
      "http://127.0.0.1,remote.example:54321",
      "http://127.0.0.1%2eremote.example:54321",
      "http://127.0.0.1 .remote.example:54321",
      "http://127.0.0.1:54321\n",
      " http://127.0.0.1:54321",
      "HTTP://127.0.0.1:54321",
      "http://[::1]:54321",
      "http://0.0.0.0:54321",
      "http://127.0.0.2:54321",
      "//127.0.0.1:54321",
      "127.0.0.1:54321",
      "",
    ]) {
      expect(isLocalSupabaseUrl(url), JSON.stringify(url)).toBe(false);
    }
  });

  test("fails a spec for a set URL that is not local, and lets an unset one skip", () => {
    expect(() =>
      requireLocalSupabaseUrl("https://abcdefghijklmnop.supabase.co"),
    ).toThrow("NEXT_PUBLIC_SUPABASE_URL must be the local Supabase");
    expect(() => requireLocalSupabaseUrl("")).not.toThrow();
  });
});
