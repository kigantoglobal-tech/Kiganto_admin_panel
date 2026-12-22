import { LayoutDashboard } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { requireMe } from "@/lib/auth/require-me";

/**
 * Placeholder home inside the app shell, replaced by P1-T19 (the role home
 * router, docs/04 §2). Like every page under (app), it calls requireMe()
 * first: the layout's check does not stop this page from rendering.
 */
export default async function HomePage() {
  await requireMe();
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Home</h1>
      <EmptyState title="Your home page is on its way" icon={LayoutDashboard}>
        Your tasks, alerts and KPIs will show here. Until then, use the menu or
        search with Ctrl K (⌘K on a Mac) to open a page.
      </EmptyState>
    </div>
  );
}
