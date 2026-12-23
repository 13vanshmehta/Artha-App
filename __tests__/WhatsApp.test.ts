import { Linking, Share } from 'react-native';
import {
  normalizePhoneE164,
  buildPaymentReminderMessage,
  openWhatsApp,
  shareMessage,
  buildFriendInvitationMessage,
} from '../src/services/whatsapp';
import { parseArthaLink } from '../src/navigation/deepLinks';
import { socialApi } from '../src/api/social';
import { apiClient } from '../src/services/apiClient';
import { minorToUpiAmount } from '../src/utils/upi';

afterEach(() => jest.restoreAllMocks());
it.each(['9876543210', '09876543210', '+91 98765 43210', '+91-98765-43210'])(
  'normalizes %s',
  raw => expect(normalizePhoneE164(raw)).toBe('+919876543210'),
);
it('uses only an encoded Click to Chat URL and handles unavailable apps', async () => {
  const open = jest
    .spyOn(Linking, 'openURL')
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error());
  const msg = buildFriendInvitationMessage({
    recipientFirstName: 'Jay',
    invitationUrl: 'https://artha.example/invite/abc',
  });
  expect((await openWhatsApp('bad', msg)).ok).toBe(false);
  expect(open).not.toHaveBeenCalled();
  expect((await openWhatsApp('9876543210', msg)).ok).toBe(true);
  expect(open).toHaveBeenCalledWith(
    'https://wa.me/919876543210?text=' + encodeURIComponent(msg),
  );
  expect((await openWhatsApp('9876543210', msg)).ok).toBe(false);
  jest
    .spyOn(Share, 'share')
    .mockResolvedValueOnce({
      action: Share.dismissedAction,
      activityType: undefined,
    });
  expect(await shareMessage(msg)).toBe(false);
});
it('keeps identifiers and emails local and deduplicates numbers', async () => {
  const spy = jest
    .spyOn(apiClient, 'request')
    .mockResolvedValue({ matches: [] });
  await socialApi.matchContacts([
    {
      contactId: 'private',
      emails: ['local@example.org'],
      phones: ['9876543210', '+919876543210'],
    },
  ]);
  expect(spy).toHaveBeenCalledWith('/contacts/match', {
    method: 'POST',
    body: { phoneNumbers: ['+919876543210'] },
  });
});
it('supports minimal reminders and precise amounts', () => {
  expect(minorToUpiAmount('900719925474099312')).toBe('9007199254740993.12');
  const msg = buildPaymentReminderMessage({
    creditorName: 'A',
    groupName: 'Private',
    includePaymentLink: false,
    includeDetails: false,
    paymentUrl: 'https://example.org',
    formattedAmount: '₹1,500',
  });
  expect(msg).toContain('₹1,500');
  expect(msg).not.toMatch(/Private|https/);
});
it('routes links without acceptance or payment', () => {
  const token = 'a'.repeat(32);
  expect(parseArthaLink('artha://pay/' + token)).toEqual({
    kind: 'secureLink',
    token: 'pay/' + token,
  });
  expect(parseArthaLink('artha://friend/' + token)?.kind).toBe('secureLink');
  expect(parseArthaLink('artha://pay/bad')).toBeNull();
});
