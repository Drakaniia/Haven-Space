import type { Hono } from 'hono';

import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { HttpError, jsonResponse } from '../../../lib/http';
import { computeMatch } from '../roommate-match';
import { readJsonObject } from '../../../lib/validation';
import {
  findRoommateAccountDefaults,
  findRoommateProfile,
  deleteSavedRoommate,
  findViewableProfile,
  insertSavedRoommate,
  listActiveLinksForUser,
  listDiscoverableProfiles,
  listSavedRoommateIds,
  setRoommateProfileFlags,
  upsertRoommateProfile,
  type DiscoverFilters,
} from '../repositories';
import {
  ageFrom,
  linkFor,
  parseProfileInput,
  publicProfile,
  requireBoarder,
  requireOwnProfile,
  requireRouteId,
} from './shared';

const SORTS = ['compatibility', 'budget', 'move_in', 'newest'] as const;

function query(value: string | undefined): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed ? trimmed.slice(0, 80) : null;
}

function queryNumber(value: string | undefined): number | null {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function queryChoice(value: string | undefined, options: readonly string[]): string | null {
  return value && options.includes(value) ? value : null;
}

export function registerProfileRoutes(routes: Hono<{ Bindings: Env }>) {
  /** Own profile (with age) plus account values to prefill a new one. */
  routes.get('/api/roommates/profile', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const profile = await findRoommateProfile(db, user.user_id);
    const account = await findRoommateAccountDefaults(db, user.user_id);

    return jsonResponse({
      data: profile ? { ...profile, age: ageFrom(profile.birth_date) } : null,
      defaults: {
        display_name: account?.first_name ?? '',
        photo_url: account?.avatar_url ?? null,
        occupation: account?.occupation ?? '',
        move_in_date:
          account?.move_in_date && account.move_in_date !== '1970-01-01'
            ? account.move_in_date
            : null,
        about_me: account?.bio ?? '',
      },
    });
  });

  routes.put('/api/roommates/profile', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const input = parseProfileInput(await readJsonObject(c.req.raw));

    await upsertRoommateProfile(db, user.user_id, input);

    const profile = await findRoommateProfile(db, user.user_id);
    return jsonResponse({
      data: profile ? { ...profile, age: ageFrom(profile.birth_date) } : null,
    });
  });

  /** Deactivate / reactivate, and discoverability, without resending the form. */
  routes.patch('/api/roommates/profile/status', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const body = await readJsonObject(c.req.raw);
    const profile = await findRoommateProfile(db, user.user_id);

    if (!profile) {
      throw new HttpError(404, 'You have no roommate profile yet', { code: 'profile_required' });
    }

    const toFlag = (value: unknown) => (typeof value === 'boolean' ? value : undefined);
    const flags = {
      is_active: toFlag(body.is_active),
      is_discoverable: toFlag(body.is_discoverable),
    };

    if (flags.is_active === undefined && flags.is_discoverable === undefined) {
      throw new HttpError(422, 'Send is_active or is_discoverable as true or false');
    }

    await setRoommateProfileFlags(db, user.user_id, flags);

    const updated = await findRoommateProfile(db, user.user_id);
    return jsonResponse({
      data: updated ? { ...updated, age: ageFrom(updated.birth_date) } : null,
    });
  });

  /**
   * Discovery: SQL filters, then strict-preference eligibility both ways, then
   * the weighted score (issue #101 §4/§5). Ineligible profiles never appear.
   */
  routes.get('/api/roommates/discover', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const viewer = await requireOwnProfile(db, user.user_id);
    const filters: DiscoverFilters = {
      city: query(c.req.query('city')),
      budgetMin: queryNumber(c.req.query('budget_min')),
      budgetMax: queryNumber(c.req.query('budget_max')),
      gender: queryChoice(c.req.query('gender'), ['male', 'female', 'other']),
      occupation: queryChoice(c.req.query('occupation'), ['student', 'working', 'other']),
      moveInBefore: /^\d{4}-\d{2}-\d{2}$/.test(c.req.query('move_in_before') ?? '')
        ? (c.req.query('move_in_before') as string)
        : null,
      sleep: queryChoice(c.req.query('sleep'), ['early', 'night', 'flexible']),
      cleanliness: queryChoice(c.req.query('cleanliness'), ['very', 'moderate', 'flexible']),
      environment: queryChoice(c.req.query('environment'), ['quiet', 'moderate', 'flexible']),
      social: queryChoice(c.req.query('social'), ['introverted', 'balanced', 'outgoing']),
      smoking: queryChoice(c.req.query('smoking'), ['smoker', 'non_smoker']),
      savedOnly: c.req.query('saved') === '1',
    };
    const sort = queryChoice(c.req.query('sort'), SORTS) ?? 'compatibility';
    const [candidates, links, saved] = await Promise.all([
      listDiscoverableProfiles(db, user.user_id, filters),
      listActiveLinksForUser(db, user.user_id),
      listSavedRoommateIds(db, user.user_id),
    ]);

    const cards = candidates
      .map(profile => ({ profile, match: computeMatch(viewer, profile) }))
      .filter(({ match }) => match.eligible)
      .map(({ profile, match }) =>
        publicProfile(
          profile,
          match,
          linkFor(links.get(profile.user_id), user.user_id),
          false,
          saved.has(profile.user_id)
        )
      );

    const sorters: Record<
      (typeof SORTS)[number],
      (a: (typeof cards)[number], b: (typeof cards)[number]) => number
    > = {
      compatibility: (a, b) => b.compatibility - a.compatibility,
      budget: (a, b) => a.budget_min - b.budget_min,
      move_in: (a, b) => a.move_in_date.localeCompare(b.move_in_date),
      newest: () => 0, // SQL already returns newest first
    };

    return jsonResponse({ data: cards.sort(sorters[sort as (typeof SORTS)[number]]) });
  });

  /** Full profile; 404 when hidden, blocked, undiscoverable and unlinked, or ineligible. */
  routes.get('/api/roommates/profiles/:userId', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const targetId = requireRouteId(c.req.param('userId'));
    const viewer = await requireOwnProfile(db, user.user_id);
    const profile = await findViewableProfile(db, user.user_id, targetId);

    if (!profile) {
      throw new HttpError(404, 'Roommate profile not found');
    }

    const match = computeMatch(viewer, profile);
    const [links, saved] = await Promise.all([
      listActiveLinksForUser(db, user.user_id),
      listSavedRoommateIds(db, user.user_id),
    ]);
    const link = linkFor(links.get(targetId), user.user_id);

    // An existing request or connection keeps the profile visible even if
    // preferences changed since; strangers only see eligible profiles.
    if (!match.eligible && !link) {
      throw new HttpError(404, 'Roommate profile not found');
    }

    return jsonResponse({ data: publicProfile(profile, match, link, true, saved.has(targetId)) });
  });

  /** Bookmark (issue #112 §8): private, idempotent, and never notifies the owner. */
  routes.put('/api/roommates/saved/:userId', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const targetId = requireRouteId(c.req.param('userId'));
    const viewer = await requireOwnProfile(db, user.user_id);
    const profile = await findViewableProfile(db, user.user_id, targetId);

    // Same visibility rule as opening the profile, so saving reveals nothing new.
    if (!profile || !computeMatch(viewer, profile).eligible) {
      throw new HttpError(404, 'Roommate profile not found');
    }

    await insertSavedRoommate(db, user.user_id, targetId);
    return jsonResponse({ data: { user_id: targetId, saved: true } });
  });

  routes.delete('/api/roommates/saved/:userId', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const targetId = requireRouteId(c.req.param('userId'));

    await deleteSavedRoommate(db, user.user_id, targetId);
    return jsonResponse({ data: { user_id: targetId, saved: false } });
  });
}
