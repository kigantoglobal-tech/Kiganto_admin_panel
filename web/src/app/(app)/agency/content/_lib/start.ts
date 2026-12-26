import type { Start } from "../../_lib/form-state";
import { localTime, pointsToText } from "./model";

/**
 * The stored row as the text its form is filled from. The page fills the form with it and the action compares with it
 * (agency/_lib/save.ts), so both read a stored value the same way.
 */
const text = (value: string | number | null | undefined) =>
  value === null || value === undefined ? "" : String(value);

export const postStart = (row: {
  title: string;
  format: string;
  social_account_id: string | null;
  planned_publish_at: string;
  caption: string | null;
  studio_item_id: string | null;
  asset_url: string | null;
  sow_item_id: string | null;
}): Start => ({
  title: row.title,
  format: row.format,
  social_account_id: text(row.social_account_id),
  planned_publish_at: localTime(row.planned_publish_at),
  caption: text(row.caption),
  studio_item_id: text(row.studio_item_id),
  asset_url: text(row.asset_url),
  sow_item_id: text(row.sow_item_id),
});

export const peopleStart = (row: {
  owner_id: string;
  designer_id: string | null;
}): Start => ({ owner_id: row.owner_id, designer_id: text(row.designer_id) });

export const liveStart = (row: {
  published_url: string | null;
  published_at: string | null;
}): Start => ({
  published_url: text(row.published_url),
  published_at: localTime(row.published_at),
});

export const accountStart = (row: {
  handle: string;
  posts_per_month_target: number | null;
  owner_id: string | null;
}): Start => ({
  handle: row.handle,
  posts_per_month_target: text(row.posts_per_month_target),
  owner_id: text(row.owner_id),
});

export const templateStart = (row: {
  name: string;
  items: unknown;
}): Start => ({ name: row.name, points: pointsToText(row.items) });
