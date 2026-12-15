import { Hono } from 'hono';

import type { Env } from '../../../env';
import { registerProfileRoutes } from './profile';
import { registerRequestRoutes } from './requests';
import { registerSafetyRoutes } from './safety';
import { registerTogetherRoutes } from './together';

/** Roommate Finder (issue #101): boarder-only API under `/api/roommates`. */
const roommateRoutes = new Hono<{ Bindings: Env }>();

registerProfileRoutes(roommateRoutes);
registerRequestRoutes(roommateRoutes);
registerTogetherRoutes(roommateRoutes);
registerSafetyRoutes(roommateRoutes);

export default roommateRoutes;
