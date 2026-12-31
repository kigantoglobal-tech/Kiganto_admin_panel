import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { formatTime } from "@/lib/format";
import { loadMyUpdateToday } from "./data";
import type { HomeContext } from "./model";
import { NotLoaded } from "./parts";

/**
 * One line while today's daily update is asked for and not there (P:1265);
 * once it is in, a quiet one with its time. Nothing on a day off, on leave,
 * and for those who write none. There is one update a day; when it is asked for and until when
 * are settings, so no time stands here.
 */
export async function UpdateLine({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const loaded = await loadMyUpdateToday(ctx.today);
  if (!loaded) return <NotLoaded what="Today's update" />;
  const { required, status, update } = loaded;
  if (!required) return null;
  if (update?.submitted_at)
    return (
      <p
        data-my-update="submitted"
        className="text-muted-foreground text-[13px]"
      >
        Your daily update is in since {formatTime(update.submitted_at)}
        {update.is_late ? ", after its time" : ""}.{" "}
        <Link
          href="/updates?view=mine"
          className="text-link underline underline-offset-4"
        >
          Open today&apos;s update
        </Link>
      </p>
    );
  if (status !== "due" && status !== "missing") return null;
  return (
    <div
      data-my-update={status}
      className="bg-card border-l-primary flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-l-[3px] px-3.5 py-2.5 text-sm"
    >
      <p>
        {status === "missing"
          ? "Your daily update is not submitted, and its time has passed. "
          : "Your daily update is not submitted today. "}
        {update ? "Your draft is kept." : null}
      </p>
      <Link
        href="/updates?view=mine"
        className={buttonVariants({ size: "sm" })}
      >
        Write update
      </Link>
    </div>
  );
}
