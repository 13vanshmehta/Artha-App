import { apiClient } from '../services/apiClient';
import type {
  ReminderChannel,
  ReminderStatus,
} from '../services/whatsapp/whatsapp.types';

export type PaymentRequestStatus =
  | 'ACTIVE'
  | 'SETTLED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'SUPERSEDED';

export interface PaymentReminderView {
  id: string;
  paymentRequestId?: string;
  channel: ReminderChannel;
  tone: string | null;
  amountMinor: string;
  currency: string;
  status: ReminderStatus;
  initiatedAt: string;
  confirmedByUserAt: string | null;
}

export interface PaymentRequestView {
  paidReportedAt?: string | null;
  details?: Array<{ label: string; netMinor: string }>;
  history?: Array<{ amountMinor: string; settledAt: string }>;
  id: string;
  creditorId: string;
  debtorId: string;
  groupId: string | null;
  expenseId: string | null;
  settlementId: string | null;
  currency: string;
  amountMinor: string;
  originalAmountMinor: string | null;
  adjustmentMinor: string | null;
  status: PaymentRequestStatus;
  contextLabel: string | null;
  smartSettleNote: string | null;
  expiresAt: string;
  settledAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  creditor?: {
    id: string;
    displayName: string;
    avatarUrl: string | null;
    upiId?: string | null;
  };
  debtor?: {
    id: string;
    displayName: string;
    avatarUrl: string | null;
    phoneNumber?: string | null;
    phoneVerified?: boolean;
  };
  reminders?: PaymentReminderView[];
}

export const paymentRequestsApi = {
  create: (payload: {
    debtorId: string;
    planId?: string;
    edgeId?: string;
    groupId?: string;
    expenseId?: string;
    currency?: string;
  }) =>
    apiClient.request<{
      paymentRequest: PaymentRequestView;
      paymentUrl: string;
      token: string;
    }>('/payment-requests', {
      method: 'POST',
      body: payload,
    }),

  getById: (id: string) =>
    apiClient.request<{ paymentRequest: PaymentRequestView }>(
      `/payment-requests/${encodeURIComponent(id)}`,
    ),

  getByToken: (token: string) =>
    apiClient.request<{ paymentRequest: PaymentRequestView }>(
      `/payment-requests/link/${encodeURIComponent(token)}`,
    ),

  listIncoming: () =>
    apiClient.request<{ paymentRequests: PaymentRequestView[] }>(
      '/payment-requests/incoming',
    ),

  listOutgoing: () =>
    apiClient.request<{ paymentRequests: PaymentRequestView[] }>(
      '/payment-requests/outgoing',
    ),

  reportPaid: (id: string) =>
    apiClient.request<{ reported: boolean; id: string; creditorName?: string }>(
      `/payment-requests/${encodeURIComponent(id)}/report-paid`,
      { method: 'POST' },
    ),

  reportPaidForPerson: (payload: {
    creditorId: string;
    groupId?: string;
    currency?: string;
  }) =>
    apiClient.request<{ reported: boolean; id: string; creditorName?: string }>(
      '/payment-requests/report-paid-person',
      {
        method: 'POST',
        body: payload,
      },
    ),

  dismissPaid: (id: string) =>
    apiClient.request<{ dismissed: boolean; id: string }>(
      `/payment-requests/${encodeURIComponent(id)}/dismiss-paid`,
      { method: 'POST' },
    ),
  cancel: (id: string) =>
    apiClient.request<{ paymentRequest: PaymentRequestView }>(
      `/payment-requests/${encodeURIComponent(id)}/cancel`,
      { method: 'POST' },
    ),

  createReminder: (
    paymentRequestId: string,
    payload: { channel?: ReminderChannel; tone?: string },
  ) =>
    apiClient.request<{ reminder: PaymentReminderView }>(
      `/payment-requests/${encodeURIComponent(paymentRequestId)}/reminders`,
      {
        method: 'POST',
        body: payload,
      },
    ),

  updateReminderStatus: (
    paymentRequestId: string,
    reminderId: string,
    status: ReminderStatus,
  ) =>
    apiClient.request<{ reminder: PaymentReminderView }>(
      `/payment-requests/${encodeURIComponent(
        paymentRequestId,
      )}/reminders/${encodeURIComponent(reminderId)}`,
      {
        method: 'PATCH',
        body: { status },
      },
    ),

  listReminders: (paymentRequestId: string) =>
    apiClient.request<{ reminders: PaymentReminderView[] }>(
      `/payment-requests/${encodeURIComponent(paymentRequestId)}/reminders`,
    ),

  createFriendInvitation: (inviteePhone?: string) =>
    apiClient.request<{
      invitation: {
        id: string;
        type: 'FRIEND';
        status: string;
        expiresAt: string;
      };
      token: string;
      invitationUrl: string;
    }>('/invitations/friend', {
      method: 'POST',
      body: inviteePhone ? { inviteePhone } : {},
    }),
};
