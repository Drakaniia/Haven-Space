import type { Env } from '../src/env';

interface D1Response {
  first?: unknown;
  all?: unknown[];
}

function createSequenceDb(responses: D1Response[], capturedBinds: unknown[][] = []): D1Database {
  const responseQueue = [...responses];

  return {
    prepare: () =>
      ({
        bind: (...values: unknown[]) => {
          capturedBinds.push(values);
          const response = responseQueue.shift() ?? {};

          return {
            first: async () => response.first ?? null,
            all: async () => ({ results: response.all ?? [] }),
          };
        },
      } as unknown as D1PreparedStatement),
  } as unknown as D1Database;
}

export function createSequenceEnv(responses: D1Response[], capturedBinds: unknown[][] = []): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost',
    DB: createSequenceDb(responses, capturedBinds),
  };
}
