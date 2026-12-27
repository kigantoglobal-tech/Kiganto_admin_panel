// csv.ts: spreadsheet CSV, strict about damage. No network, no files.
import { assertEquals } from "@std/assert";
import { isBlank, parseCsv } from "./csv.ts";

const records = (text: string) => {
  const r = parseCsv(text);
  if (!r.ok) throw new Error(`expected ok, got row ${r.row}: ${r.message}`);
  return r.records;
};

Deno.test("csv: plain rows, LF and CRLF, no trailing empty row", () => {
  assertEquals(records("a,b\n1,2\n"), [{ row: 1, values: ["a", "b"] }, { row: 2, values: ["1", "2"] }]);
  assertEquals(records("a,b\r\n1,2"), [{ row: 1, values: ["a", "b"] }, { row: 2, values: ["1", "2"] }]);
  assertEquals(records("a\r1\r"), [{ row: 1, values: ["a"] }, { row: 2, values: ["1"] }]);
});

Deno.test("csv: quotes hold commas, line breaks and doubled quotes; the row number counts records", () => {
  assertEquals(records('h1,h2\n"a, b","say ""hi""\nthere"\nx,y\n'), [
    { row: 1, values: ["h1", "h2"] },
    { row: 2, values: ["a, b", 'say "hi"\nthere'] },
    { row: 3, values: ["x", "y"] },
  ]);
});

Deno.test("csv: byte order mark ignored; empty values kept; blank rows recognised", () => {
  const r = records("﻿a,b\n,\n\n1,\n");
  assertEquals(r[0], { row: 1, values: ["a", "b"] });
  assertEquals(r[1], { row: 2, values: ["", ""] });
  assertEquals(r[2], { row: 3, values: [""] });
  assertEquals(r[3], { row: 4, values: ["1", ""] });
  assertEquals([isBlank(r[1]), isBlank(r[2]), isBlank(r[3])], [true, true, false]);
  assertEquals(records('""'), [{ row: 1, values: [""] }]);
});

Deno.test("csv: damaged files are refused with the row", () => {
  assertEquals(parseCsv('a\n"open\n'), { ok: false, row: 2, message: "a quoted value is not closed" });
  assertEquals(parseCsv('a\nx"y\n'), {
    ok: false,
    row: 2,
    message: 'a quote inside a value needs the whole value in quotes, with "" for the quote',
  });
  assertEquals(parseCsv('a\n"x"y\n'), {
    ok: false,
    row: 2,
    message: "a quoted value must be followed by the next column or the end of the row",
  });
});

Deno.test("csv: empty input has no records", () => {
  assertEquals(records(""), []);
  assertEquals(records("﻿"), []);
});
