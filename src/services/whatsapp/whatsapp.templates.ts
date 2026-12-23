import type {
  FriendInvitationMessageInput,
  GroupInvitationMessageInput,
  PaymentReminderMessageInput,
  SettlementConfirmationMessageInput,
} from './whatsapp.types';
import { extractFirstName } from './whatsapp.utils';

export function buildFriendInvitationMessage(
  input: FriendInvitationMessageInput,
): string {
  const firstName = extractFirstName(input.recipientFirstName);
  return [
    `Hey ${firstName}! 👋`,
    '',
    "I've been using *Artha* to track expenses",
    'and split bills with friends.',
    '',
    'Join me so we can manage our shared',
    'expenses and settle payments easily.',
    '',
    '🔗 Join me on Artha',
    input.invitationUrl,
    '',
    'Artha — Know. Spend. Grow.',
  ].join('\n');
}

export function buildGroupInvitationMessage(
  input: GroupInvitationMessageInput,
): string {
  const firstName = extractFirstName(input.recipientFirstName);
  return [
    `Hey ${firstName}! 👋`,
    '',
    `${input.inviterName} has invited you to join`,
    `*${input.groupName}* on Artha.`,
    '',
    `👥 ${input.memberCount} members`,
    '',
    'Track shared expenses, check your',
    'balances and settle payments together.',
    '',
    '🔗 Join Group',
    input.groupInvitationUrl,
    '',
    'Artha — Know. Spend. Grow.',
  ].join('\n');
}

export function buildPaymentReminderMessage(
  input: PaymentReminderMessageInput,
): string {
  const tone = input.tone ?? 'FRIENDLY';
  if (tone === 'CUSTOM' && input.customMessage?.trim()) {
    return input.customMessage.trim();
  }

  const firstName = extractFirstName(input.recipientFirstName);
  const includeLink =
    input.includePaymentLink !== false && Boolean(input.paymentUrl);
  const includeDetails = input.includeDetails !== false;
  const linkSection = includeLink
    ? ['', '🔗 View & Pay', input.paymentUrl!]
    : [];

  if (tone === 'SHORT') {
    const context = input.groupName
      ? `from ${input.groupName}`
      : input.expenseName
      ? `for ${input.expenseName}`
      : 'with me';
    return [
      `Hey ${firstName}!`,
      '',
      `Quick reminder for the pending ${input.formattedAmount} ${context}.`,
      ...(includeLink ? ['', input.paymentUrl!] : []),
      '',
      'Thanks! 😊',
    ].join('\n');
  }

  if (tone === 'FORMAL') {
    const context = input.groupName
      ? `for ${input.groupName}`
      : input.expenseName
      ? `for ${input.expenseName}`
      : 'on Artha';
    return [
      `Hello ${firstName},`,
      '',
      `This is a reminder regarding the outstanding balance of ${input.formattedAmount} ${context}.`,
      '',
      'Please review the settlement details using the link below.',
      ...(includeLink ? ['', input.paymentUrl!] : []),
      '',
      'Thank you.',
    ].join('\n');
  }

  // Individual expense reminder
  if (input.expenseName && includeDetails) {
    return [
      `Hey ${firstName}! 👋`,
      '',
      'Just a quick reminder that',
      `*${input.formattedAmount}* is pending`,
      'for our shared expense.',
      '',
      `🧾 Expense: ${input.expenseName}`,
      ...(input.formattedDate ? [`📅 Date: ${input.formattedDate}`] : []),
      ...linkSection,
      '',
      'Thanks! 😊',
    ].join('\n');
  }

  // General balance reminder (no specific group)
  if (!input.groupName) {
    return [
      `Hey ${firstName}! 👋`,
      '',
      `You have a pending balance of *${input.formattedAmount}* with me on Artha.`,
      '',
      'Whenever convenient, please check the details and settle the balance.',
      ...(includeLink ? ['', '🔗 View Balance', input.paymentUrl!] : []),
      '',
      'Thanks!',
    ].join('\n');
  }

  // Default group settlement reminder
  return [
    `Hey ${firstName}! 👋`,
    '',
    'Just a friendly reminder about our',
    'pending settlement.',
    '',
    `💰 *Amount due: ${input.formattedAmount}*`,
    ...(includeDetails
      ? [`👥 Group: ${input.groupName}`, `👤 Payable to: ${input.creditorName}`]
      : []),
    '',
    'You can check the expense breakdown',
    'and settle your balance here.',
    ...linkSection,
    '',
    'Thanks! 😊',
    '',
    'Artha — Know. Spend. Grow.',
  ].join('\n');
}

export function buildSettlementConfirmationMessage(
  input: SettlementConfirmationMessageInput,
): string {
  const firstName = extractFirstName(input.recipientFirstName);
  const remainingLine = input.remainingFormattedAmount
    ? `Remaining balance: ${input.remainingFormattedAmount}`
    : "We're all settled up! 🎉";

  return [
    `Hey ${firstName}! ✅`,
    '',
    `Your payment of *${input.formattedAmount}*`,
    'has been confirmed.',
    '',
    ...(input.groupName ? [`👥 Group: ${input.groupName}`] : []),
    `📅 Date: ${input.formattedDate}`,
    '',
    remainingLine,
    '',
    'Thanks for settling up! 😊',
    '',
    'Artha — Know. Spend. Grow.',
  ].join('\n');
}
