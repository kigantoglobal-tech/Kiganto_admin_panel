import { headers } from "next/headers";
import { redirect } from "next/navigation";

/** /tasks/new, /tasks?new=1, /brands?add=1, /tasks?tab=templates&open=new */
export function isFormPage(address: string | null): boolean {
  if (!address) return false;
  try {
    const { pathname, searchParams } = new URL(address);
    return (
      /[/]new$/.test(pathname) ||
      searchParams.has("new") ||
      searchParams.has("add") ||
      searchParams.get("open") === "new"
    );
  } catch {
    return false;
  }
}

/**
 * Opens what a form has just made. From a page that is only the form, the
 * record takes the form's place in the browser's history: Back leads to where
 * the person came from, not to the form they have sent (docs/09 §2). A form
 * that stands on a list leaves the list where it is.
 */
export async function openMade(path: string): Promise<never> {
  let from: string | null = null;
  try {
    from = (await headers()).get("referer");
  } catch {
    // Outside a request there is no page either.
  }
  if (isFormPage(from)) redirect(path, "replace");
  redirect(path);
}
