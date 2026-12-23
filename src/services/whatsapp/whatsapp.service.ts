import { Linking, Share } from 'react-native';
import {
  buildFriendInvitationMessage,
  buildGroupInvitationMessage,
  buildPaymentReminderMessage,
  buildSettlementConfirmationMessage,
} from './whatsapp.templates';
import type {
  FriendInvitationMessageInput,
  GroupInvitationMessageInput,
  PaymentReminderMessageInput,
  SettlementConfirmationMessageInput,
  WhatsAppOpenResult,
} from './whatsapp.types';
import {
  buildWhatsAppClickToChatUrl,
  normalizePhoneE164,
} from './whatsapp.utils';

export async function openWhatsApp(
  phoneRawOrE164: string,
  message: string,
): Promise<WhatsAppOpenResult> {
  const normalized = normalizePhoneE164(phoneRawOrE164);
  if (!normalized) {
    return {
      ok: false,
      reason: 'INVALID_PHONE',
      message: 'Please enter a valid WhatsApp mobile number.',
    };
  }

  let url: string;
  try {
    url = buildWhatsAppClickToChatUrl(normalized, message);
  } catch {
    return {
      ok: false,
      reason: 'INVALID_PHONE',
      message: 'Invalid WhatsApp mobile number.',
    };
  }

  try {
    await Linking.openURL(url);
    return { ok: true };
  } catch {
    return {
      ok: false,
      reason: 'WHATSAPP_UNAVAILABLE',
      message:
        'Could not open WhatsApp. You can copy or share the message instead.',
    };
  }
}

export async function shareMessage(
  message: string,
  title?: string,
): Promise<boolean> {
  try {
    const result = await Share.share({
      message,
      ...(title ? { title } : {}),
    });
    return result.action !== Share.dismissedAction;
  } catch {
    return false;
  }
}

export async function copyMessage(message: string): Promise<boolean> {
  try {
    const { default: clipboard } = require('@react-native-clipboard/clipboard');
    clipboard.setString(message);
    return true;
  } catch {
    return false;
  }
}

export function openFriendInvitation(
  input: FriendInvitationMessageInput,
): Promise<WhatsAppOpenResult> {
  const msg = buildFriendInvitationMessage(input);
  if (input.recipientPhoneE164) {
    return openWhatsApp(input.recipientPhoneE164, msg);
  }
  return shareMessage(msg, 'Invite to Artha').then(ok => ({ ok }));
}

export function openGroupInvitation(
  input: GroupInvitationMessageInput,
): Promise<WhatsAppOpenResult> {
  const msg = buildGroupInvitationMessage(input);
  if (input.recipientPhoneE164) {
    return openWhatsApp(input.recipientPhoneE164, msg);
  }
  return shareMessage(msg, `Join ${input.groupName} on Artha`).then(ok => ({
    ok,
  }));
}

export function openPaymentReminder(
  input: PaymentReminderMessageInput,
): Promise<WhatsAppOpenResult> {
  const msg = buildPaymentReminderMessage(input);
  if (input.recipientPhoneE164) {
    return openWhatsApp(input.recipientPhoneE164, msg);
  }
  return shareMessage(msg, 'Payment reminder').then(ok => ({ ok }));
}

export function openSettlementConfirmation(
  input: SettlementConfirmationMessageInput,
): Promise<WhatsAppOpenResult> {
  const msg = buildSettlementConfirmationMessage(input);
  if (input.recipientPhoneE164) {
    return openWhatsApp(input.recipientPhoneE164, msg);
  }
  return shareMessage(msg, 'Payment confirmed').then(ok => ({ ok }));
}

export function openCustomMessage(
  phoneRawOrE164: string,
  message: string,
): Promise<WhatsAppOpenResult> {
  return openWhatsApp(phoneRawOrE164, message);
}
