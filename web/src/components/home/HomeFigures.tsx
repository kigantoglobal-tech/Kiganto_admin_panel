import { cache, type ReactNode } from "react";
import { Figure, Figures } from "@/components/data/Figures";
import { requireMe } from "@/lib/auth/require-me";
import { formatRupeesCompact } from "@/lib/format";
import { type HomeFigure, loadFigures } from "./data";
import { type HomeContext, homeLede } from "./model";
import { NotLoaded } from "./parts";
import { tileHref } from "./tiles";

/** Once for the page: the line under the title and the strip need the same answer. */
const figuresOnce = cache(loadFigures);

/** The line under the title, with how many brands there are. */
export async function HomeLede({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const figures = await figuresOnce();
  const brands = figures?.find((figure) => figure.tile === "scope-brands");
  return homeLede(ctx.me, brands?.value ?? null);
}

/** What stands instead of a sum that has no part yet. */
const NO_SUM: Readonly<Record<string, string>> = {
  "unit-revenue": "No fees yet",
  "spend-today": "No ad accounts",
};

function sumNote({ tile, missing }: HomeFigure): string | null {
  if (missing === 0) return null;
  return tile === "spend-today"
    ? `${missing} ${missing === 1 ? "account" : "accounts"} not counted`
    : `${missing} without an amount`;
}

/**
 * The strip at the top (P:1266): every number opens its list. A sum says what
 * is not in it, and is "Not known" when nothing could be read: never ₹0
 * (G-10).
 */
export async function HomeFigures({ children }: { children?: ReactNode }) {
  await requireMe();
  const figures = await figuresOnce();
  if (!figures)
    return (
      <div className="flex flex-col gap-3">
        <div className="bg-card rounded-xl border p-4">
          <NotLoaded what="Your numbers" />
        </div>
        {/* Numbers of their own read. */}
        {children ? <Figures label="In numbers">{children}</Figures> : null}
      </div>
    );
  return (
    <Figures label="In numbers">
      {figures.map((figure) => {
        const { label, tile, key, value, records } = figure;
        const common = {
          label,
          href: tileHref(tile, key),
          "data-figure": tile,
        };
        if (figure.money)
          return (
            <Figure
              key={label}
              {...common}
              {...(value !== null
                ? { value: formatRupeesCompact(value) }
                : records === null
                  ? { value: null }
                  : {
                      words:
                        figure.missing > 0
                          ? "Not known"
                          : (NO_SUM[tile] ?? "Nothing yet"),
                    })}
              note={sumNote(figure)}
            />
          );
        return (
          <Figure
            key={label}
            {...common}
            value={value}
            countKey={key ? `${tile}:${key}` : tile}
            tone={figure.hot ? "critical" : "neutral"}
          />
        );
      })}
      {children}
    </Figures>
  );
}
