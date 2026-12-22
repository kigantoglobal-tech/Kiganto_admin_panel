import { expect, test } from "@playwright/test";
import { isLocalDatabase } from "./local-db";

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
