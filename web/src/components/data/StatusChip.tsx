import {
  enumLabel,
  enumTone,
  type EnumName,
  type EnumValue,
  type Tone,
} from "@/lib/enums";
import { cn } from "@/lib/utils";

/**
 * Text and border in the status colour on the chip's own card background
 * (--s1), so a chip looks the same on any surface. Every status colour is
 * 4.5:1 or more on every surface in both themes (theme-contrast.test.ts).
 */
const TONE_CLASSES: Readonly<Record<Tone, string>> = {
  ok: "text-status-ok border-status-ok/40",
  attention: "text-status-attention border-status-attention/40",
  critical: "text-status-critical border-status-critical/40",
  info: "text-status-info border-status-info/40",
  neutral: "text-muted-foreground border-border",
};

export interface StatusChipProps<N extends EnumName> {
  /** The database enum, e.g. "task_status". */
  enumName: N;
  value: EnumValue<N>;
  className?: string;
}

/**
 * One chip for every enum (docs/09 §5): the label and colour come from
 * lib/enums.ts. Colour is never the only signal: the word is always there.
 */
export function StatusChip<N extends EnumName>({
  enumName,
  value,
  className,
}: StatusChipProps<N>) {
  const tone = enumTone(enumName, value);
  return (
    <span
      data-tone={tone}
      className={cn(
        "bg-card inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full border px-2 text-xs leading-none font-medium whitespace-nowrap",
        TONE_CLASSES[tone],
        className,
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {enumLabel(enumName, value)}
    </span>
  );
}
