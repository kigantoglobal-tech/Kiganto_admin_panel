import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";

/** One choice of a filter form (a plain GET form, so the filters are in the address, docs/09 §3). */
export function FilterSelect({
  name,
  label,
  all,
  options,
  value,
}: {
  name: string;
  label: string;
  /** The choice that filters nothing. */
  all: string;
  options: readonly { id: string; label: string }[];
  value: string | null;
}) {
  return (
    <div className="flex max-w-full min-w-0 flex-col gap-1">
      <label htmlFor={`filter-${name}`} className="text-xs font-medium">
        {label}
      </label>
      <select
        id={`filter-${name}`}
        name={name}
        defaultValue={value ?? ""}
        className={`${INPUT} max-w-48`}
      >
        <option value="">{all}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
