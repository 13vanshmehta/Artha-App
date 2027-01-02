import React, { useEffect, useState, useRef } from 'react';
import {
  Alert,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ScrollView,
} from 'react-native';
import { apiClient } from '../../services/apiClient';
import {
  paymentRequestsApi as api,
  PaymentRequestView,
} from '../../api/paymentRequests';
import { useWalletTheme as useTheme } from '../../theme/useWalletTheme';
import { invalidateAllSocialViews } from '../../hooks/useGroupsQueries';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { GroupsModalHeader, makeSharedGroupStyles } from './GroupsSharedUI';
import { useRequests } from './RequestSheet';
type Invite = {
  id: string;
  status: string;
  groupId?: string;
  groupName?: string;
  expiresAt: string;
};
export function LinkInbox({
  incoming,
  group,
  friend,
}: {
  incoming?: { key: number; id: string } | null;
  group: (token: string) => void;
  friend: (id: string) => void;
}) {
  const [visible, show] = useState(false),
    [code, enter] = useState(''),
    [payments, set] = useState<PaymentRequestView[]>([]),
    [invites, list] = useState<Invite[]>([]),
    [busy, wait] = useState(false);
  const { colors: c, isDark } = useTheme(),
    s = makeSharedGroupStyles(c, isDark),
    requests = useRequests(),
    lock = useRef(false);
  const run = async (task: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    try {
      await task();
    } catch (err) {
      Alert.alert(
        'Artha',
        err instanceof Error ? err.message : 'Unable to open link',
      );
    } finally {
      lock.current = false;
      wait(false);
    }
  };
  const load = async () => {
    const [a, b, i] = await Promise.all([
      api.listIncoming(),
      api.listOutgoing(),
      apiClient.request<{
        friendInvitations: Invite[];
        groupInvitations: Invite[];
      }>('/invitations/sent'),
    ]);
    set([...a.paymentRequests, ...b.paymentRequests]);
    list([...i.friendInvitations, ...i.groupInvitations]);
  };
  const resolve = async (raw: string, payment = false) => {
    const token = raw.trim().split(/[?#]/)[0].split('/').pop() ?? '';
    if (!/^[\w-]{32}$/.test(token))
      throw new Error('Paste a complete link or code.');
    if (payment || /(^|\/)pay\//.test(raw)) {
      requests.open({ token });
      return;
    }
    const { preview } = await apiClient.request<{
      preview: {
        type: string;
        valid: boolean;
        inviterName: string;
        status: string;
      };
    }>('/invitations/' + token + '/preview');
    if (!preview.valid)
      throw new Error('Invitation unavailable · ' + preview.status);
    if (preview.type === 'GROUP') {
      show(false);
      group(token);
      return;
    }
    Alert.alert(
      'Friend invitation',
      'Connect with ' + preview.inviterName + '?',
      [
        { text: 'Cancel' },
        {
          text: 'Accept',
          onPress: () =>
            run(async () => {
              const result = await apiClient.request<{ friendUserId: string }>(
                '/invitations/friend/' + token + '/accept',
                { method: 'POST' },
              );
              invalidateAllSocialViews();
              show(false);
              friend(result.friendUserId);
            }),
        },
      ],
    );
  };
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (incoming && !busy && incoming.key !== seen.current) {
      seen.current = incoming.key;
      void run(() => resolve(incoming.id));
    }
  });
  const action = (label: string, task: () => Promise<void>) => (
    <TouchableOpacity
      disabled={busy}
      style={s.secondaryBtn}
      onPress={() => run(task)}
    >
      <Text style={s.secondaryBtnText}>{label}</Text>
    </TouchableOpacity>
  );
  return (
    <View>
      <TouchableOpacity
        onPress={() => {
          show(true);
          void run(load);
        }}
      >
        <Text style={{ color: c.accent, paddingVertical: 10 }}>
          Open a code · Invitations & payments
        </Text>
      </TouchableOpacity>
      <BottomSheetModal
        visible={visible}
        height="80%"
        onClose={() => show(false)}
      >
        <GroupsModalHeader
          title="Invitations & payments"
          onBack={() => show(false)}
        />
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 18, gap: 12 }}
        >
          <TextInput
            style={s.input}
            autoCapitalize="none"
            autoCorrect={false}
            value={code}
            onChangeText={enter}
            placeholder="Paste link or code"
            placeholderTextColor={c.textMuted}
          />
          {action('Preview invitation', () => resolve(code))}
          {action('View payment', () => resolve(code, true))}
          {action(busy ? 'Loading…' : 'Refresh', load)}
          {!payments.length && !invites.length && !busy && (
            <Text style={{ color: c.textMuted }}>
              No requests or sent invitations
            </Text>
          )}
          {payments.map(p => (
            <View key={p.id}>
              {action(
                (p.debtor
                  ? 'To ' + p.debtor.displayName
                  : 'From ' + p.creditor?.displayName) +
                  ' · ' +
                  p.contextLabel +
                  ' · ' +
                  (p.paidReportedAt && p.status === 'ACTIVE'
                    ? 'Payment reported'
                    : p.status),
                async () => requests.open({ id: p.id }),
              )}
            </View>
          ))}
          {invites.map(i => (
            <View key={i.id}>
              <Text style={s.sectionTitle}>
                {i.groupName ?? 'Friend'} · {i.status} ·{' '}
                {new Date(i.expiresAt).toLocaleDateString()}
              </Text>
              {i.status === 'PENDING' &&
                action('Revoke', async () => {
                  await apiClient.request(
                    (i.groupId ? '/groups/' + i.groupId : '') +
                      '/invitations/' +
                      i.id +
                      '/revoke',
                    { method: 'POST' },
                  );
                  await load();
                })}
            </View>
          ))}
        </ScrollView>
        {visible && requests.sheet}
      </BottomSheetModal>
      {!visible && requests.sheet}
    </View>
  );
}
