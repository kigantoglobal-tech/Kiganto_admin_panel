import Link from "next/link";

/** The "K" of the product. A plain letter until the brand assets come. TODO(Q-22) */
export function BrandMark() {
  return (
    <span className="bg-primary text-primary-foreground flex size-6 shrink-0 items-center justify-center rounded-md text-[13px] font-semibold">
      K<span className="sr-only">,</span>
    </span>
  );
}

const LOOK =
  "flex min-w-0 items-center gap-2.5 text-[15px] font-semibold tracking-[-0.2px]";

/**
 * The product in the top bar, the one link home there. It is named by its own
 * text, "K, Kiganto OS home", which starts with what is shown (WCAG 2.5.3).
 */
export function Brand() {
  return (
    <Link href="/" className={`${LOOK} rounded-md`}>
      <BrandMark />{" "}
      <span className="truncate">
        Kiganto OS <span className="sr-only">home</span>
      </span>
    </Link>
  );
}

/** The same without a link: on the pages of somebody who is not in yet. */
export function BrandName() {
  return (
    <p className={LOOK}>
      <BrandMark /> <span>Kiganto OS</span>
    </p>
  );
}
