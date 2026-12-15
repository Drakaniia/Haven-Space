import { Hono } from 'hono';

import type { Env } from '../../../../env';
import { handleCreateLandlordPropertyAlias, handleCreateListing } from './create';
import { handleUploadListingPhotos, handleUploadTemporaryPropertyPhotos } from './photos';
import { handleSetListingPublication } from './publication';
import { handleUpdateListing } from './update';

const listingsRoutes = new Hono<{ Bindings: Env }>();

listingsRoutes.post('/listings', handleCreateListing);
listingsRoutes.put('/listings/:id', handleUpdateListing);
listingsRoutes.patch('/listings/:id/publication', handleSetListingPublication);
listingsRoutes.post('/upload-photos', handleUploadTemporaryPropertyPhotos);
listingsRoutes.post('/listings/:id/photos', handleUploadListingPhotos);
listingsRoutes.post('/properties', handleCreateLandlordPropertyAlias);

export default listingsRoutes;
