import { redirect } from "next/navigation";
import { requireMe } from "@/lib/auth/require-me";

/**
 * /people/me: my own page, for links that are the same for everyone (Get
 * started, docs/02 F27). Policies are a tab of /people, where each person
 * acknowledges their own.
 */
export default async function MyPersonPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireMe();
  const { tab } = await searchParams;
  if (tab === "policies") redirect("/people?tab=policies");
  redirect(
    typeof tab === "string"
      ? `/people/${me.person.id}?tab=${encodeURIComponent(tab)}`
      : `/people/${me.person.id}`,
  );
}
