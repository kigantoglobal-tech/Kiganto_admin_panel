import { BackLink } from "@/components/layout/BackLink";

export function BackToStudio() {
  return (
    <BackLink
      href="/studio?tab=board"
      className="text-link w-fit text-sm underline-offset-4 hover:underline"
    >
      Back to the production board
    </BackLink>
  );
}
