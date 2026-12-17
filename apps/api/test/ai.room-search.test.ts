import { afterEach, describe, expect, it } from 'vitest';

import { parseRoomQuery } from '../src/features/ai/routes/room-query';
import { createEnv, createTestDb, postChat } from './ai.fixtures';

const PLACES = ['Valencia City', 'Malaybalay City', 'Bukidnon'];

describe('parseRoomQuery', () => {
  it.each([
    ['Which rooms are under ₱5,000 a month?', { priceMin: null, priceMax: 5000 }],
    ['rooms uder 5000', { priceMin: null, priceMax: 5000 }],
    ['rooms below 4.5k', { priceMin: null, priceMax: 4500 }],
    ['my budget is 3000 pesos', { priceMin: null, priceMax: 3000 }],
    ['6000 and below please', { priceMin: null, priceMax: 6000 }],
    ['anything above php 8,000?', { priceMin: 8000, priceMax: null }],
    ['between 3k and 5k', { priceMin: 3000, priceMax: 5000 }],
    ['₱5,000-₱8,000 rooms', { priceMin: 5000, priceMax: 8000 }],
    ['around 4000', { priceMin: 3200, priceMax: 4800 }],
  ])('reads the price in %j', (message, price) => {
    expect(parseRoomQuery(message, PLACES)).toMatchObject(price);
  });

  it('ignores small counts that are not rent', () => {
    expect(parseRoomQuery('a room for under 2 people', PLACES)).toBeNull();
  });

  it('reads a known place, amenities and sort words', () => {
    expect(parseRoomQuery('Cheapest rooms in Malaybalay with aircon and wi-fi', PLACES)).toEqual({
      priceMin: null,
      priceMax: null,
      location: 'Malaybalay City',
      amenities: ['WiFi', 'Air conditioning'],
      sortBy: 'price-low',
    });
  });

  it('returns null for a general question', () => {
    expect(parseRoomQuery('How do I log a rent payment?', PLACES)).toBeNull();
  });
});

const originalFetch = globalThis.fetch;
let systemPrompt = '';

function mockGemini(): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith('https://generativelanguage.googleapis.com/')) {
      return originalFetch(input, init);
    }
    const body = JSON.parse(String(init?.body)) as {
      systemInstruction?: { parts: Array<{ text: string }> };
    };
    systemPrompt = body.systemInstruction?.parts[0]?.text ?? '';
    return Response.json({ candidates: [{ content: { parts: [{ text: 'Mock answer' }] } }] });
  }) as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  systemPrompt = '';
});

const SEED = `
  INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified)
  VALUES (3, 'Ana', 'Reyes', 'ana@example.com', 'x', 'landlord', true, true);

  INSERT INTO addresses (id, address_line_1, city, province)
  VALUES (1, 'Sayre Hwy', 'Valencia City', 'Bukidnon'), (2, 'Fortich St', 'Malaybalay City', 'Bukidnon');

  INSERT INTO properties (id, landlord_id, address_id, title, price, status, listing_moderation_status)
  VALUES
    (10, 3, 1, 'Pine House', 4500, 'available', 'published'),
    (11, 3, 2, 'Oak Dorm', 7000, 'available', 'published'),
    (12, 3, 1, 'Draft Place', 1000, 'available', 'draft');

  INSERT INTO amenities (property_id, amenity_name) VALUES (10, 'WiFi'), (11, 'Aircon');
`;

describe('Haven AI room search', () => {
  it('returns matching listings and tells the model about them', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await pg.exec(SEED);
      mockGemini();

      const response = await postChat(createEnv(db), {
        message: 'Which rooms are under ₱5,000 a month?',
      });
      const body = (await response.json()) as {
        matches: {
          type: string;
          total: number;
          search: unknown;
          properties: Array<{ id: number }>;
        };
      };

      expect(response.status).toBe(200);
      expect(body.matches.type).toBe('exact');
      expect(body.matches.total).toBe(1);
      expect(body.matches.search).toEqual({ price_max: 5000, sort_by: 'price-low' });
      expect(body.matches.properties.map(p => p.id)).toEqual([10]);
      expect(systemPrompt).toContain('Pine House');
      expect(systemPrompt).not.toContain('Oak Dorm');
    } finally {
      await close();
    }
  });

  it('matches amenities by any spelling and offers closest listings when nothing fits', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await pg.exec(SEED);
      mockGemini();
      const env = createEnv(db);

      const aircon = (await (
        await postChat(env, { message: 'rooms with air-conditioning' })
      ).json()) as { matches: { type: string; properties: Array<{ id: number }> } };
      expect(aircon.matches.type).toBe('exact');
      expect(aircon.matches.properties.map(p => p.id)).toEqual([11]);

      // A new guest each time: no usage cookie is sent.
      const tooCheap = (await (
        await postChat(env, { message: 'rooms in Valencia under 2000' })
      ).json()) as { matches: { type: string; properties: Array<{ id: number }> } };
      expect(tooCheap.matches.type).toBe('closest');
      expect(tooCheap.matches.properties.map(p => p.id)).toEqual([10, 11]);
      expect(systemPrompt).toContain('closest alternatives');
    } finally {
      await close();
    }
  });

  it('sends no matches for a general question', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await pg.exec(SEED);
      mockGemini();

      const body = (await (
        await postChat(createEnv(db), { message: 'How do I log a rent payment?' })
      ).json()) as Record<string, unknown>;

      expect(body).not.toHaveProperty('matches');
      expect(body.property_count).toBe(2);
    } finally {
      await close();
    }
  });
});
