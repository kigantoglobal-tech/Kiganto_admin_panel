import {
  enumLabel,
  enumTone,
  type EnumName,
  type EnumValue,
} from "@/lib/enums";
import { cn } from "@/lib/utils";
import { Chip, Dot } from "./Chip";

export interface StatusChipProps<N extends EnumName> {
  /** The database enum, e.g. "task_status". */
  enumName: N;
  value: EnumValue<N>;
  className?: string;
}

/**
 * One chip for every enum (docs/09 §5): the label and colour come from
 * lib/enums.ts. Colour is never the only signal: the word is always there.
 * The health of a brand or project is a dot and its word, without a pill.
 */
export function StatusChip<N extends EnumName>({
  enumName,
  value,
  className,
}: StatusChipProps<N>) {
  const tone = enumTone(enumName, value);
  const label = enumLabel(enumName, value);
  if (enumName === "health")
    return (
      <span
        data-tone={tone}
        className={cn(
          "inline-flex shrink-0 items-center gap-1.5 text-sm whitespace-nowrap",
          className,
        )}
      >
        <Dot
          tone={tone}
          className={cn("size-2", value === "amber" && "bg-[var(--yel)]")}
        />
        {label}
      </span>
    );
  return (
    <Chip tone={tone} alarm={value === "critical"} className={className}>
      {label}
    </Chip>
  );
}
