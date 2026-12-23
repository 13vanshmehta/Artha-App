import { apiClient } from '../services/apiClient';

export interface PhoneSession {
  sessionId: string;
  status:
    | 'PENDING'
    | 'PROCESSING'
    | 'VERIFIED'
    | 'COMPLETED'
    | 'FAILED'
    | 'EXPIRED'
    | 'CANCELLED';
  expiresAt: string;
  maskedPhoneNumber: string;
  verifiedPhone: string | null;
  failureReason: string | null;
}
export interface PhoneProfile {
  enabled: boolean;
  verified: boolean;
  maskedPhoneNumber: string | null;
  discoverableByPhone: boolean;
  session: PhoneSession | null;
}

const base = '/auth/phone';
const telegram = base + '/telegram';
export const phoneVerificationApi = {
  profile: () => apiClient.request<PhoneProfile>(base),
  start: (phoneNumber: string) =>
    apiClient.request<PhoneSession & { authorizationUrl: string }>(
      telegram + '/start',
      {
        method: 'POST',
        body: { phoneNumber },
      },
    ),
  status: (id: string) =>
    apiClient.request<PhoneSession>(
      telegram + '/status/' + encodeURIComponent(id),
    ),
  confirm: (sessionId: string) =>
    apiClient.request<{ verified: boolean }>(telegram + '/confirm', {
      method: 'POST',
      body: { sessionId },
    }),
  cancel: (sessionId: string) =>
    apiClient.request<{ cancelled: boolean }>(telegram + '/cancel', {
      method: 'POST',
      body: { sessionId },
    }),
  unlink: () =>
    apiClient.request<{ verified: boolean }>(base, { method: 'DELETE' }),
  discovery: (discoverableByPhone: boolean) =>
    apiClient.request<{ discoverableByPhone: boolean }>(
      '/users/me/phone-discovery',
      { method: 'PATCH', body: { discoverableByPhone } },
    ),
};
