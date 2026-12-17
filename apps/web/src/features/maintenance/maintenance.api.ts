import type {
  CreateMaintenanceRequestBody,
  MaintenanceComment,
  MaintenanceCounts,
  MaintenanceListQuery,
  MaintenanceRequestDetail,
  MaintenanceRequestSummary,
  UpdateMaintenanceStatusBody,
} from '@haven-space/contracts/maintenance';
import { getApiBaseUrl } from '../../shared/api/config';
import { ApiRequestError, apiFetch, jsonOptions } from '../../shared/api/http';

export type MaintenanceRole = 'boarder' | 'landlord';

const url = (role: MaintenanceRole, path = '') => `/api/${role}/maintenance${path}`;

/** Multipart goes straight to fetch: `apiFetch` pins a JSON Content-Type. */
async function postForm<T>(token: string, path: string, form: FormData): Promise<T> {
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };

  if (!response.ok) {
    throw new ApiRequestError(
      response.status,
      body.error ??
        (response.status === 413
          ? 'A photo is too large. Please use photos under 5MB.'
          : 'The request could not be sent. Please try again.'),
      body
    );
  }

  return body;
}

export async function listMaintenance(
  token: string,
  role: MaintenanceRole,
  query: MaintenanceListQuery = {}
): Promise<{ data: MaintenanceRequestSummary[]; counts?: MaintenanceCounts }> {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }

  const qs = params.toString();

  return apiFetch(getApiBaseUrl(), url(role, qs ? `?${qs}` : ''), jsonOptions(token));
}

export async function getMaintenance(
  token: string,
  role: MaintenanceRole,
  id: number
): Promise<MaintenanceRequestDetail> {
  const response = await apiFetch<{ data: MaintenanceRequestDetail }>(
    getApiBaseUrl(),
    url(role, `/${id}`),
    jsonOptions(token)
  );

  return response.data;
}

export async function createMaintenance(
  token: string,
  input: CreateMaintenanceRequestBody,
  photos: File[]
): Promise<MaintenanceRequestDetail> {
  const form = new FormData();
  form.append('data', JSON.stringify(input));
  photos.forEach(photo => form.append('photos', photo));

  return (await postForm<{ data: MaintenanceRequestDetail }>(token, url('boarder'), form)).data;
}

export async function cancelMaintenance(
  token: string,
  id: number
): Promise<MaintenanceRequestDetail> {
  const response = await apiFetch<{ data: MaintenanceRequestDetail }>(
    getApiBaseUrl(),
    url('boarder', `/${id}/cancel`),
    jsonOptions(token, { method: 'POST' })
  );

  return response.data;
}

export async function updateMaintenanceStatus(
  token: string,
  id: number,
  input: UpdateMaintenanceStatusBody
): Promise<MaintenanceRequestDetail> {
  const response = await apiFetch<{ data: MaintenanceRequestDetail }>(
    getApiBaseUrl(),
    url('landlord', `/${id}/status`),
    jsonOptions(token, { method: 'PATCH', body: JSON.stringify(input) })
  );

  return response.data;
}

export async function addMaintenanceComment(
  token: string,
  role: MaintenanceRole,
  id: number,
  body: string,
  photos: File[]
): Promise<MaintenanceComment> {
  const form = new FormData();
  form.append('body', body);
  photos.forEach(photo => form.append('photos', photo));

  return (await postForm<{ data: MaintenanceComment }>(token, url(role, `/${id}/comments`), form))
    .data;
}
