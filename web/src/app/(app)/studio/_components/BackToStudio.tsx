import Link from "next/link";

export function BackToStudio() {
  return (
    <Link
      href="/studio?tab=board"
      className="text-link w-fit text-sm underline-offset-4 hover:underline"
    >
      Back to the production board
    </Link>
  );
}
