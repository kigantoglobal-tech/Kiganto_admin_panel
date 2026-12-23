import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { requireMe } from "@/lib/auth/require-me";
import { HandoffRequestForm } from "@/app/(app)/tasks/_components/HandoffForms";
import { tasksAccess } from "@/app/(app)/tasks/_lib/access";
import { loadFormOptions } from "@/app/(app)/tasks/_lib/data";

export const metadata: Metadata = { title: "Request handoff · Kiganto OS" };

/** /handoffs/new: one department asks another (docs/02 F9 step 1). */
export default async function NewHandoffPage() {
  const me = await requireMe();
  if (tasksAccess(me.role) === "none") {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Request handoff</h1>
        <NoAccess />
      </div>
    );
  }
  const options = await loadFormOptions();
  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link
          href="/handoffs"
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Back to handoffs
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Request handoff</h1>
      </div>
      {options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <HandoffRequestForm
          departments={options.departments}
          brands={options.brands}
          defaultFrom={me.department?.id ?? null}
        />
      )}
    </div>
  );
}
