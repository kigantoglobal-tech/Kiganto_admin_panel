import type { ReportData } from "../_lib/model";

/**
 * A report as the client reads it: the same words in the same order as the
 * email (supabase/functions/daily-client-report/render.ts), from the same
 * stored data. Text from ad platforms is shown as text, never as a link.
 */
export function ClientReport({
  data,
  summary,
}: {
  data: ReportData;
  /** null while the person writes it in its own box. */
  summary: string | null;
}) {
  return (
    <div
      data-client-report=""
      className="flex max-w-2xl flex-col gap-5 [overflow-wrap:anywhere]"
    >
      <p className="text-muted-foreground text-sm">
        {data.brand} · {data.period}
      </p>
      {summary?.trim() ? (
        <section className="flex flex-col gap-1">
          <h3 className="text-base font-semibold">
            What this means and what comes next
          </h3>
          <p className="text-sm whitespace-pre-wrap">{summary}</p>
        </section>
      ) : null}
      {data.sections.map((section, i) => (
        <section
          key={`${section.key}-${i}`}
          data-report-section={section.key}
          className="flex flex-col gap-1"
        >
          <h3 className="text-base font-semibold">{section.title}</h3>
          {section.rows.length > 0 ? (
            <dl className="text-sm">
              {section.rows.map((row, n) => (
                <div
                  key={n}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 border-t py-1.5"
                >
                  <dt className="min-w-0">{row.label}</dt>
                  <dd className="min-w-0 text-right">
                    <span className="font-medium tabular-nums">{row.text}</span>
                    {row.change ? (
                      <span className="text-muted-foreground block text-xs">
                        {row.change}
                      </span>
                    ) : null}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          {section.note ? (
            <p className="text-muted-foreground text-sm">{section.note}</p>
          ) : null}
        </section>
      ))}
      <div className="text-muted-foreground border-t pt-3 text-xs">
        {data.notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
        {data.manager ? (
          <p>
            Questions? Write to {data.manager.name}, your Account Manager:{" "}
            {data.manager.email}.
          </p>
        ) : null}
      </div>
    </div>
  );
}
