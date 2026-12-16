import { Hono } from 'hono';

import type { Env } from '../../../env';
import { registerOnboardingRoutes } from './onboarding';
import { registerPasswordResetRoutes } from './password-reset';
import { registerProfileRoutes } from './profile';
import { registerSessionRoutes } from './session';

const accountRoutes = new Hono<{ Bindings: Env }>();

registerProfileRoutes(accountRoutes);
registerSessionRoutes(accountRoutes);
registerPasswordResetRoutes(accountRoutes);
registerOnboardingRoutes(accountRoutes);

export default accountRoutes;
