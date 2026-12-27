import type { Metadata } from "next";
import { ShortcutSwitch } from "@/components/layout/Shortcuts";
import { SettingsForm } from "@/components/notifications/SettingsForm";
import { requireMe } from "@/lib/auth/require-me";

export const metadata: Metadata = { title: "Settings" };

/** Settings: notifications, quiet hours and push devices (docs/03 §6, docs/08 Web Push), and the keyboard shortcuts. */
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
      <section
        aria-labelledby="keyboard"
        className="bg-card space-y-3 rounded-xl border p-4"
      >
        <h2 id="keyboard" className="text-base font-semibold">
          Keyboard
        </h2>
        <ShortcutSwitch />
        <p className="text-muted-foreground text-xs">
          Press ? on any page to see them all.
        </p>
      </section>
    </div>
  );
}
