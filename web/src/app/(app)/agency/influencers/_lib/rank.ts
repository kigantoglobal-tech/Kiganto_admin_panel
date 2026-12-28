import {
  type CreatorStatus,
  REACH_BANDS,
  type ReachBand,
  type SocialPlatform,
} from "./model";

/**
 * The order of the creator list (prototype P:1383-1387): views per follower,
 * engagement, the review score and past campaigns. It only puts the list in
 * order; the sum is not shown as a mark for anybody (G-11). The page says the
 * rule in words under the table: change RULE and the two change together.
 */
const RULE = {
  viewsPerFollower: 40,
  engagement: 4,
  review: 6,
  campaign: 1,
} as const;

/** The least number of rated creators in a sector before one is called its best. */
export const SECTOR_LEAST = 3;

export const RANK_WORDS = `Order: average views divided by followers × ${RULE.viewsPerFollower}, plus engagement in percent × ${RULE.engagement}, plus the review score × ${RULE.review}, plus ${RULE.campaign} for each campaign. A creator is rated once followers, average views, engagement and a review score are recorded; the others come after, the most followers first. “Top in sector” needs at least ${SECTOR_LEAST} rated creators in the sector.`;

export interface Ranked {
  id: string;
  name: string;
  handle: string;
  platform: SocialPlatform;
  sector_id: string;
  city: string | null;
  followers: number | null;
  avg_views: number | null;
  engagement_rate: number | null;
  internal_score: number | null;
  status: string | null;
  campaigns: { status: CreatorStatus }[];
}

/** The campaigns a creator is or was in: not one they were turned down for, or that was cancelled for them. */
export function inCampaigns<T extends { status: CreatorStatus }>(
  campaigns: readonly T[],
): T[] {
  return campaigns.filter(
    (c) => c.status !== "cancelled" && c.status !== "rejected",
  );
}

/** null: not rated, because a number is missing (G-10: never counted as 0). */
export function rating(creator: Ranked): number | null {
  const { followers, avg_views, engagement_rate, internal_score } = creator;
  if (
    !followers ||
    avg_views === null ||
    engagement_rate === null ||
    internal_score === null
  )
    return null;
  return (
    (avg_views / followers) * RULE.viewsPerFollower +
    engagement_rate * RULE.engagement +
    internal_score * RULE.review +
    inCampaigns(creator.campaigns).length * RULE.campaign
  );
}

const usable = (creator: Ranked) => creator.status !== "do_not_use";

/** Best first, then the ones without a rating, and at the end those not to be used. */
export function ranked<T extends Ranked>(creators: readonly T[]): T[] {
  return creators
    .map((creator) => ({ creator, points: rating(creator) }))
    .sort(
      (a, b) =>
        Number(usable(b.creator)) - Number(usable(a.creator)) ||
        Number(b.points !== null) - Number(a.points !== null) ||
        (b.points ?? 0) - (a.points ?? 0) ||
        (b.creator.followers ?? -1) - (a.creator.followers ?? -1) ||
        a.creator.name.localeCompare(b.creator.name),
    )
    .map(({ creator }) => creator);
}

/** The first of each sector with enough rated creators. For the whole database, never for a filtered list. */
export function topOfSectors(creators: readonly Ranked[]): Set<string> {
  const sectors = new Map<string, Ranked[]>();
  for (const creator of ranked(creators))
    if (usable(creator) && rating(creator) !== null)
      sectors.set(creator.sector_id, [
        ...(sectors.get(creator.sector_id) ?? []),
        creator,
      ]);
  return new Set(
    [...sectors.values()]
      .filter((own) => own.length >= SECTOR_LEAST)
      .map((own) => own[0].id),
  );
}

export interface CreatorFilters {
  sector: string | null;
  platform: SocialPlatform | null;
  reach: ReachBand | null;
}

export function matches(creator: Ranked, filters: CreatorFilters): boolean {
  const band = REACH_BANDS.find((b) => b.id === filters.reach);
  const { followers } = creator;
  return (
    (!filters.sector || creator.sector_id === filters.sector) &&
    (!filters.platform || creator.platform === filters.platform) &&
    (!band ||
      (band.min === null
        ? followers === null
        : followers !== null &&
          followers >= band.min &&
          (band.below === null || followers < band.below)))
  );
}
