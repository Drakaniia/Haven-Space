import { apiFetch, getApiBaseUrl, jsonOptions } from '../../shared/api/http';
import type {
  UnlinkedPayment,
  DepositAccountDetail,
  DepositAccountSummary,
  DepositPolicy,
  DeletionEligibility,
} from '@haven-space/contracts/deposits';

function request<T>(token: string, path: string, body?: unknown, method = body ? 'POST' : 'GET') {
  return apiFetch<T>(
    getApiBaseUrl(),
    '/api/' + path,
    jsonOptions(token, { method, body: JSON.stringify(body) })
  );
}
export const deletionStatus = (token: string) =>
  request<DeletionEligibility>(token, 'users/deletion');
export const deleteAccount = (token: string, password: string, proof: string) =>
  request(token, 'users/deletion', { password, proof, confirm: true });
export const policyFor = async (token: string, id: number) =>
  (await request<{ data: { policy: DepositPolicy } }>(token, 'landlord/deposit-policies/' + id))
    .data.policy;
export const savePolicy = (token: string, policy: DepositPolicy) =>
  request(token, 'landlord/deposit-policies/' + policy.property_id, policy, 'PUT');
export const accountsFor = async (token: string, role: string) =>
  (
    await request<{ data: { accounts: DepositAccountSummary[]; unlinked: UnlinkedPayment[] } }>(
      token,
      role + '/deposits'
    )
  ).data;
export const detailsFor = async (token: string, role: string, id: number) =>
  (await request<{ data: { account: DepositAccountDetail } }>(token, role + '/deposits/' + id)).data
    .account;
export const postAction = (token: string, role: string, path: string, body: unknown) =>
  request(token, role + '/deposits/' + path, body);
