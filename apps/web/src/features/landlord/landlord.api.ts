import { getApiBaseUrl } from '../../shared/api/config';
import type {
  LandlordVerificationDocumentUploadResponse,
  LandlordVerificationResponse,
} from '@haven-space/contracts/admin';
import type {
  AcceptInvitationResponse,
  BoarderMutationResponse,
  BoardersResponse,
  DashboardStatsResponse,
  LandlordAnnouncementsResponse,
  LandlordApplicationsResponse,
  LandlordInvitationsResponse,
} from '@haven-space/contracts/landlord';
import { ApiRequestError, apiFetch, jsonOptions } from '../../shared/api/http';

const base = () => getApiBaseUrl();

export function getVerification(token: string): Promise<LandlordVerificationResponse> {
  return apiFetch<LandlordVerificationResponse>(base(), '/api/landlord/verification', {
    headers: { Authorization: `Bearer ${token}` },
  });
}

/**
 * Uploads one verification slot. The file goes up as soon as the landlord picks it,
 * so a partial bundle survives a refresh; `submitVerification` marks it ready for review.
 */
export async function uploadVerificationDocument(
  token: string,
  documentType: string,
  file: File
): Promise<LandlordVerificationDocumentUploadResponse> {
  const form = new FormData();
  form.append('document_type', documentType);
  form.append('file', file);

  const response = await fetch(`${base()}/api/landlord/verification/documents`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;

  if (!response.ok) {
    throw new ApiRequestError(
      response.status,
      String(body.error ?? body.message ?? `Upload failed (${response.status})`),
      body
    );
  }

  return body as unknown as LandlordVerificationDocumentUploadResponse;
}

export function removeVerificationDocument(
  token: string,
  documentType: string
): Promise<{ message: string; data: LandlordVerificationResponse['data'] }> {
  return apiFetch(
    base(),
    `/api/landlord/verification/documents/${encodeURIComponent(documentType)}`,
    jsonOptions(token, { method: 'DELETE' })
  );
}

export function submitVerification(token: string): Promise<{ message: string }> {
  return apiFetch(
    base(),
    '/api/landlord/verification/submit',
    jsonOptions(token, { method: 'POST' })
  );
}

export function getDashboardStats(token: string): Promise<DashboardStatsResponse> {
  return apiFetch<DashboardStatsResponse>(base(), '/api/landlord/dashboard-stats', {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function getInvitations(token: string): Promise<LandlordInvitationsResponse> {
  return apiFetch<LandlordInvitationsResponse>(base(), '/api/landlord/invitations', {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function acceptInvitation(
  token: string,
  invitationId: number
): Promise<AcceptInvitationResponse> {
  return apiFetch<AcceptInvitationResponse>(
    base(),
    `/api/landlord/invitations/${invitationId}/accept`,
    jsonOptions(token, { method: 'POST' })
  );
}

export function rejectInvitation(
  token: string,
  invitationId: number
): Promise<{ message: string }> {
  return apiFetch(
    base(),
    `/api/landlord/invitations/${invitationId}/reject`,
    jsonOptions(token, { method: 'POST' })
  );
}

export function getBoarders(token: string, propertyId: number): Promise<BoardersResponse> {
  return apiFetch<BoardersResponse>(
    base(),
    `/api/landlord/boarders?propertyId=${encodeURIComponent(propertyId)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
}

export function addBoarder(
  token: string,
  input: Record<string, unknown>
): Promise<BoarderMutationResponse> {
  return apiFetch<BoarderMutationResponse>(
    base(),
    '/api/landlord/boarders',
    jsonOptions(token, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  );
}

export function updateBoarder(
  token: string,
  input: Record<string, unknown>
): Promise<BoarderMutationResponse> {
  return apiFetch<BoarderMutationResponse>(
    base(),
    '/api/landlord/boarders',
    jsonOptions(token, {
      method: 'PUT',
      body: JSON.stringify(input),
    })
  );
}

export function removeBoarder(token: string, id: number): Promise<BoarderMutationResponse> {
  return apiFetch<BoarderMutationResponse>(
    base(),
    `/api/landlord/boarders?id=${encodeURIComponent(id)}`,
    jsonOptions(token, { method: 'DELETE' })
  );
}

export function getApplications(token: string): Promise<LandlordApplicationsResponse> {
  return apiFetch<LandlordApplicationsResponse>(base(), '/api/landlord/applications', {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function patchApplicationStatus(
  token: string,
  id: number,
  status: string
): Promise<{ success?: boolean; message?: string }> {
  return apiFetch(
    base(),
    `/api/landlord/applications/${id}/status`,
    jsonOptions(token, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    })
  );
}

export function getAnnouncements(token: string): Promise<LandlordAnnouncementsResponse> {
  return apiFetch<LandlordAnnouncementsResponse>(base(), '/api/landlord/announcements', {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function createAnnouncement(
  token: string,
  input: Record<string, unknown>
): Promise<{ success: boolean; data: { announcement_id: number; message: string } }> {
  return apiFetch(
    base(),
    '/api/landlord/announcements',
    jsonOptions(token, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  );
}

export function updateAnnouncement(
  token: string,
  id: number,
  input: Record<string, unknown>
): Promise<{ success: boolean; data: { message: string } }> {
  return apiFetch(
    base(),
    `/api/landlord/announcements/${id}`,
    jsonOptions(token, {
      method: 'PUT',
      body: JSON.stringify(input),
    })
  );
}

export function deleteAnnouncement(
  token: string,
  id: number
): Promise<{ success: boolean; data: { message: string } }> {
  return apiFetch(
    base(),
    `/api/landlord/announcements/${id}`,
    jsonOptions(token, { method: 'DELETE' })
  );
}

export function approveLeaveRequest(
  token: string,
  applicationId: number,
  /** The landlord saw the unsettled balance and approves anyway. */
  acknowledgeBalance = false
): Promise<{ success: boolean; message: string; data: { finalized: boolean } }> {
  return apiFetch(
    base(),
    '/api/landlord/approve-leave-request',
    jsonOptions(token, {
      method: 'POST',
      body: JSON.stringify({
        application_id: applicationId,
        ...(acknowledgeBalance ? { acknowledge_balance: true } : {}),
      }),
    })
  );
}
