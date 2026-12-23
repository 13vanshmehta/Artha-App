export type ReminderTone = 'FRIENDLY' | 'SHORT' | 'FORMAL' | 'CUSTOM';

export type ReminderChannel = 'WHATSAPP' | 'SHARE' | 'COPY';

export type ReminderStatus =
  | 'CREATED'
  | 'WHATSAPP_OPENED'
  | 'USER_CONFIRMED_SENT'
  | 'CANCELLED'
  | 'FAILED';

export interface WhatsAppOpenResult {
  ok: boolean;
  reason?: 'INVALID_PHONE' | 'WHATSAPP_UNAVAILABLE' | 'LINK_ERROR';
  message?: string;
}

export interface FriendInvitationMessageInput {
  recipientPhoneE164?: string;
  recipientFirstName?: string | null;
  invitationUrl: string;
}

export interface GroupInvitationMessageInput {
  recipientPhoneE164?: string;
  recipientFirstName?: string | null;
  inviterName: string;
  groupName: string;
  memberCount: number;
  groupInvitationUrl: string;
}

export interface PaymentReminderMessageInput {
  recipientPhoneE164?: string;
  recipientFirstName?: string | null;
  formattedAmount: string;
  groupName?: string | null;
  expenseName?: string | null;
  formattedDate?: string | null;
  creditorName: string;
  paymentUrl?: string | null;
  tone?: ReminderTone;
  customMessage?: string;
  includePaymentLink?: boolean;
  includeDetails?: boolean;
}

export interface SettlementConfirmationMessageInput {
  recipientPhoneE164?: string;
  recipientFirstName?: string | null;
  formattedAmount: string;
  groupName?: string | null;
  formattedDate: string;
  remainingFormattedAmount?: string | null;
}
