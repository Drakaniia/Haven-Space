import { Hono } from 'hono';

import type { Env } from '../../../env';
import { authenticateUser } from '../../../lib/auth';
import { requireDb } from '../../../lib/db';
import { HttpError, errorResponse, responseFromError } from '../../../lib/http';
import { bucketForVisibility, parseFileKey } from '../../../lib/storage';
import { canReadPrivateFile } from '../access';

const fileRoutes = new Hono<{ Bindings: Env }>();

function objectResponse(object: R2ObjectBody, cacheControl: string): Response {
  const headers = new Headers();

  object.writeHttpMetadata(headers);
  headers.set('ETag', object.httpEtag);
  headers.set('Cache-Control', cacheControl);
  headers.set('Content-Disposition', 'inline');
  // Uploads are user content: never let a browser sniff them into something executable.
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
  headers.set('Cross-Origin-Resource-Policy', 'cross-origin');

  return new Response(object.body, { headers });
}

fileRoutes.get('/files/public/*', async c => {
  const key = decodeURIComponent(c.req.path.replace(/^\/files\/public\//, ''));

  try {
    const object = await bucketForVisibility(c.env, 'public').get(key);

    return object
      ? objectResponse(object, 'public, max-age=31536000, immutable')
      : errorResponse(404, 'File not found');
  } catch (error) {
    return responseFromError(error);
  }
});

fileRoutes.get('/files/private/*', async c => {
  const key = decodeURIComponent(c.req.path.replace(/^\/files\/private\//, ''));

  try {
    const db = requireDb(c.env);
    const user = await authenticateUser(db, c.req.raw, c.env.JWT_SECRET);
    const parsed = parseFileKey(key);

    // 404 for both missing and forbidden files so keys cannot be probed.
    if (!parsed || !(await canReadPrivateFile(db, user, parsed, key))) {
      throw new HttpError(404, 'File not found');
    }

    const object = await bucketForVisibility(c.env, 'private').get(key);

    return object
      ? objectResponse(object, 'private, max-age=300')
      : errorResponse(404, 'File not found');
  } catch (error) {
    return responseFromError(error);
  }
});

export default fileRoutes;
