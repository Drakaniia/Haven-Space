import { Hono } from 'hono';

import type { Env } from '../../../env';
import { registerBoarderMaintenanceRoutes } from './boarder';
import { registerLandlordMaintenanceRoutes } from './landlord';

/**
 * Maintenance requests (issue #106). Boarders only reach their own rows; landlords
 * reach requests of properties they own or co-manage (current access only). Anything
 * out of scope is a 404. No billing tables are touched.
 */
const maintenanceRoutes = new Hono<{ Bindings: Env }>();

registerBoarderMaintenanceRoutes(maintenanceRoutes);
registerLandlordMaintenanceRoutes(maintenanceRoutes);

export default maintenanceRoutes;
