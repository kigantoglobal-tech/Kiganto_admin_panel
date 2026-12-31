"use client";

import {
  Field,
  FormMessage,
  INPUT,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { FormActions, FormGrid } from "@/components/data/FormCard";
import type { LinkKind } from "@/components/data/LinkChips";
import { enumLabel } from "@/lib/enums";
import { saveLinks } from "../actions";
import { type LinkFields, linksVersion } from "../_lib/links";
import {
  type Filled,
  FilledNotice,
  SaveFilled,
  useFilled,
  useFilledAction,
} from "./Filled";

interface Stored {
  links: LinkFields;
  version: string;
}

/**
 * One address for each usual platform, saved together (P:1313). Only what was
 * changed is sent to the database, and never over a change made meanwhile.
 */
export function BrandLinksForm({
  brandId,
  kinds,
  links,
  onBrand,
}: {
  brandId: string;
  kinds: readonly LinkKind[];
  links: LinkFields;
  /** Platforms whose address already stands on the brand itself. */
  onBrand: readonly LinkKind[];
}) {
  const filled = useFilled<Stored>(
    { links, version: linksVersion(links) },
    "version",
  );
  return (
    <Fields
      key={filled.round}
      brandId={brandId}
      kinds={kinds}
      filled={filled}
      onBrand={onBrand}
    />
  );
}

function Fields({
  brandId,
  kinds,
  filled,
  onBrand,
}: {
  brandId: string;
  kinds: readonly LinkKind[];
  filled: Filled<Stored>;
  onBrand: readonly LinkKind[];
}) {
  const [state, action, pending] = useFilledAction(saveLinks, filled, "once");
  const { links } = filled.start;
  return (
    <form action={action} aria-label="Edit links">
      <input type="hidden" name="brand_id" value={brandId} />
      <FormGrid>
        {kinds.map((kind) => {
          const link = links[kind];
          const id = `links-${kind}`;
          return (
            <div key={kind} className="min-w-0">
              {link ? (
                <>
                  <input type="hidden" name={`id-${kind}`} value={link.id} />
                  <input
                    type="hidden"
                    name={`seen-${kind}`}
                    value={link.updated_at}
                  />
                  <input type="hidden" name={`was-${kind}`} value={link.url} />
                </>
              ) : null}
              <Field
                id={id}
                label={enumLabel("link_kind", kind)}
                hint={
                  !link && onBrand.includes(kind)
                    ? "One is on the brand already. An address here stands beside it."
                    : undefined
                }
                error={state.fields?.[`url-${kind}`]}
              >
                <input
                  id={id}
                  name={`url-${kind}`}
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  placeholder="https://"
                  defaultValue={
                    state.values?.[`url-${kind}`] ?? link?.url ?? ""
                  }
                  className={INPUT}
                />
              </Field>
            </div>
          );
        })}
        <div className="col-span-full flex flex-col gap-3">
          <FormMessage state={state} />
          <FilledNotice filled={filled} state={state} />
        </div>
        <FormActions>
          <SaveFilled filled={filled} pending={pending} label="Save links" />
          <span className="text-muted-foreground text-[13px]">
            Full https addresses, never a password or a sign-in code. Everyone
            who can open the brand sees them.
          </span>
        </FormActions>
      </FormGrid>
    </form>
  );
}
