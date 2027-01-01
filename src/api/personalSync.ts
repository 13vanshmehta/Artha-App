import { apiClient } from '../services/apiClient';
import { MyPaymentInput } from './groupsTypes';

export interface PersonalSyncPreferences {
  autoRecord: boolean;
  defaultAccountId: string | null;
}

export interface PendingPersonalSyncItem {
  kind: 'SHARED_EXPENSE' | 'SETTLEMENT';
  id: string;
  title: string;
  groupName: string | null;
  direction: 'OUT' | 'IN';
  amountMinor: string;
  currency: string;
  occurredAt: string;
}

export const personalSyncApi = {
  getPreferences: async (): Promise<PersonalSyncPreferences> =>
    apiClient.request<PersonalSyncPreferences>('/personal-sync/preferences', { method: 'GET' }),

  updatePreferences: async (
    payload: Partial<PersonalSyncPreferences>,
  ): Promise<PersonalSyncPreferences> =>
    apiClient.request<PersonalSyncPreferences>('/personal-sync/preferences', {
      method: 'PATCH',
      body: payload,
    }),

  getPending: async (): Promise<{ items: PendingPersonalSyncItem[] }> => {
    const res = await apiClient.request<{ items?: PendingPersonalSyncItem[] }>(
      '/personal-sync/pending',
      { method: 'GET' },
    );
    return { items: res?.items ?? [] };
  },

  recordPending: async (
    item: Pick<PendingPersonalSyncItem, 'kind' | 'id'>,
    payment: MyPaymentInput,
  ): Promise<{ items: PendingPersonalSyncItem[] }> => {
    const res = await apiClient.request<{ items?: PendingPersonalSyncItem[] }>(
      '/personal-sync/pending/record',
      { method: 'POST', body: { kind: item.kind, id: item.id, payment } },
    );
    return { items: res?.items ?? [] };
  },

  reconcile: async (): Promise<{ reconciledCount?: number; driftedCount?: number }> =>
    apiClient.request('/personal-sync/reconcile', { method: 'POST', body: {} }),
};
