import { describe, expect, it } from "vitest";
import {
  csvCell,
  csvLine,
  csvDataUrl,
  problemsCsv,
  problemsFileName,
  templateCsv,
} from "./csv";

describe("csvCell (P1-T18 security I-3: formula injection)", () => {
  it.each([
    ["=HYPERLINK(1)", `"'=HYPERLINK(1)"`],
    ["+91 98", `"'+91 98"`],
    ["-5", `"'-5"`],
    ["@SUM(A1)", `"'@SUM(A1)"`],
    ["\tlead", `"'\tlead"`],
    ["\rlead", `"'\rlead"`],
  ])("prefixes %j with an apostrophe", (value, expected) => {
    expect(csvCell(value)).toBe(expected);
  });

  it("quotes every cell (frontend security L-3)", () => {
    expect(csvCell("joined_on")).toBe('"joined_on"');
    expect(csvCell("must be a date as YYYY-MM-DD")).toBe(
      '"must be a date as YYYY-MM-DD"',
    );
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell(3)).toBe('"3"');
    expect(csvCell(null)).toBe('""');
    expect(csvCell(undefined)).toBe('""');
  });

  it("keeps a semicolon cell whole, so a ';' spreadsheet cannot split out a formula (L-3)", () => {
    expect(csvCell("a;=cmd|'/C calc'!A0")).toBe(`"a;=cmd|'/C calc'!A0"`);
    expect(csvCell("a;=1")).toBe('"a;=1"');
    expect(csvLine(["a;=1", "b"])).toBe('"a;=1","b"');
  });

  it("quotes a formula that also needs quoting, after the apostrophe", () => {
    expect(csvCell('=A1,"x"')).toBe(`"'=A1,""x"""`);
  });
});

describe("problemsCsv", () => {
  it("writes row, column and problem, with words for the whole file or row", () => {
    expect(
      problemsCsv([
        {
          row: 3,
          column: "joined_on",
          message: "must be a date as YYYY-MM-DD",
        },
        { row: 4, column: null, message: "already exists" },
        { row: null, column: null, message: "12 more problems are not listed" },
        {
          row: 5,
          column: "working_days",
          message: 'list item "=HYPERLINK(1)" must be a whole number',
        },
        { row: 1, column: "=cmd", message: "unknown column" },
        { row: 2, column: "a;=cmd|'/C calc'!A0", message: "unknown column" },
      ]),
    ).toBe(
      [
        '"row","column","problem"',
        '"3","joined_on","must be a date as YYYY-MM-DD"',
        '"4","whole row","already exists"',
        '"whole file","","12 more problems are not listed"',
        '"5","working_days","list item ""=HYPERLINK(1)"" must be a whole number"',
        `"1","'=cmd","unknown column"`,
        `"2","a;=cmd|'/C calc'!A0","unknown column"`,
        "",
      ].join("\r\n"),
    );
  });
});

describe("templates and file names", () => {
  it("is the header row only, as templates/import has it", () => {
    expect(templateCsv(["work_email", "full_name"])).toBe(
      '"work_email","full_name"\r\n',
    );
  });

  it("makes a data URL a link can download", () => {
    expect(csvDataUrl("a,b\r\n")).toBe(
      "data:text/csv;charset=utf-8,a%2Cb%0D%0A",
    );
  });

  it("names the problems file after the upload, with safe characters only", () => {
    expect(problemsFileName("people_bad.csv")).toBe("people_bad-problems.csv");
    expect(problemsFileName("../a b?.CSV")).toBe(".._a_b_-problems.csv");
    expect(problemsFileName(".csv")).toBe("import-problems.csv");
  });
});
