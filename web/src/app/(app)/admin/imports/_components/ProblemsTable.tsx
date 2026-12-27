import { Download } from "lucide-react";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Problem } from "../_lib/contract";
import { csvDataUrl, problemsCsv, problemsFileName } from "../_lib/csv";

/**
 * The problems of a check (P1-T18 contract `Problem`): spreadsheet row,
 * CSV column and the function's message, in the order the function sorted
 * them (by row, then column). Messages are rendered as text, as they are.
 * A table on wide screens, cards on a phone (docs/09 §3 Mobile).
 */
export function rowText(problem: Problem): string {
  return problem.row === null ? "Whole file" : String(problem.row);
}

export function columnText(problem: Problem): string {
  if (problem.column !== null) return problem.column;
  return problem.row === null ? "—" : "Whole row";
}

export function ProblemsTable({
  problems,
  fileName,
  className,
}: {
  problems: readonly Problem[];
  fileName: string;
  className?: string;
}) {
  const count = problems.length;
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">
          {count === 1
            ? "1 problem"
            : `${count.toLocaleString("en-IN")} problems`}{" "}
          in {fileName}
        </p>
        <a
          href={csvDataUrl(problemsCsv(problems))}
          download={problemsFileName(fileName)}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <Download aria-hidden="true" />
          Download problems as CSV
        </a>
      </div>

      <ScrollRegion
        label={`Problems in ${fileName}`}
        className="hidden rounded-lg border md:block"
      >
        <table className="w-full text-[13px]">
          <caption className="sr-only">Problems in {fileName}</caption>
          <thead className="bg-surface-2 text-muted-foreground text-left">
            <tr>
              <th scope="col" className="h-9 w-24 px-3 font-medium">
                Row
              </th>
              <th scope="col" className="h-9 w-56 px-3 font-medium">
                Column
              </th>
              <th scope="col" className="h-9 px-3 font-medium">
                Problem
              </th>
            </tr>
          </thead>
          <tbody>
            {problems.map((problem, index) => (
              <tr key={index} className="border-t align-top">
                <td className="px-3 py-2 tabular-nums">{rowText(problem)}</td>
                <td className="px-3 py-2 font-mono text-xs break-all">
                  {columnText(problem)}
                </td>
                <td className="px-3 py-2 break-words">{problem.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>

      <ul
        className="flex flex-col gap-2 md:hidden"
        aria-label={`Problems in ${fileName}`}
      >
        {problems.map((problem, index) => (
          <li key={index} className="bg-card rounded-lg border p-3 text-sm">
            <p className="text-muted-foreground text-xs">
              {problem.row === null ? "Whole file" : `Row ${problem.row}`}
              {problem.column !== null || problem.row !== null
                ? ` · ${columnText(problem)}`
                : ""}
            </p>
            <p className="mt-1 break-words">{problem.message}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
