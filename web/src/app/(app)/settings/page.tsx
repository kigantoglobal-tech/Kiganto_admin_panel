import type { Metadata } from "next";
import { SettingsForm } from "@/components/notifications/SettingsForm";
import { requireMe } from "@/lib/auth/require-me";

export const metadata: Metadata = { title: "Settings" };

/** Settings: notifications, quiet hours and push devices (docs/03 §6, docs/08 Web Push). */
export default async function SettingsPage() {
  const me = await requireMe({ next: "/settings" });
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Settings</h1>
        <p className="text-muted-foreground text-sm">
          How Kiganto OS reaches you.
        </p>
      </div>
      <SettingsForm personId={me.person.id} />
    </div>
  );
}
