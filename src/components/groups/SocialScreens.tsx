import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  FlatList,
  Switch,
  Share,
  StyleSheet,
  Animated,
  PermissionsAndroid,
  Platform,
  Linking,
  AppState,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { AppIcon } from '../icons/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../context/ToastContext';
import { alert } from '../../context/AlertContext';
import { describeApiError } from '../../utils/apiErrors';
import { socialApi } from '../../api/social';
import {
  ConnectionStatus,
  PrivacySettings,
  PublicUserProfile,
  PublicUserSummary,
} from '../../api/groupsTypes';
import {
  invalidateAllSocialViews,
  useConnectionRequests,
  useConnections,
  useMySocialProfile,
} from '../../hooks/useGroupsQueries';
import {
  Avatar,
  GroupsEmptyState,
  GroupsErrorState,
  GroupsLoadingBlock,
  GroupsModalHeader,
  makeSharedGroupStyles,
} from './GroupsSharedUI';

// Recent searches lightweight store (uses MMKV if available, falls back to memory)
// ---------------------------------------------------------------------------
// 1. Friends & Connections Modal
// ---------------------------------------------------------------------------

interface FriendsAndConnectionsModalProps {
  visible: boolean;
  onClose: () => void;
  onOpenDiscover: () => void;
  onOpenQrScanner: () => void;
  onOpenRequests: () => void;
  onSelectFriend: (userId: string) => void;
}

export const FriendsAndConnectionsModal: React.FC<FriendsAndConnectionsModalProps> = ({
  visible,
  onClose,
  onOpenDiscover,
  onOpenQrScanner,
  onOpenRequests,
  onSelectFriend,
}) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [search, setSearch] = useState('');
  const [fabExpanded, setFabExpanded] = useState(false);
  const fabAnim = useRef(new Animated.Value(0)).current;
  const { data, isLoading, isError, error, refetch } = useConnections();
  const { data: requestsData } = useConnectionRequests();

  const toggleFab = useCallback(
    (nextState?: boolean) => {
      const target = typeof nextState === 'boolean' ? nextState : !fabExpanded;
      setFabExpanded(target);
      Animated.spring(fabAnim, {
        toValue: target ? 1 : 0,
        friction: 7,
        tension: 65,
        useNativeDriver: true,
      }).start();
    },
    [fabExpanded, fabAnim],
  );

  useEffect(() => {
    if (!visible && fabExpanded) {
      setFabExpanded(false);
      fabAnim.setValue(0);
    }
  }, [visible, fabExpanded, fabAnim]);

  // Real-time refresh on app foreground and while Friends sheet is open
  useEffect(() => {
    if (!visible) return;
    invalidateAllSocialViews();
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') {
        invalidateAllSocialViews();
      }
    }, 30000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        invalidateAllSocialViews();
      }
    });
    return () => {
      clearInterval(interval);
      sub.remove();
    };
  }, [visible]);

  const incomingCount = requestsData?.incoming?.length ?? 0;
  const filteredConnections = useMemo(() => {
    const list = data?.items ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.displayName.toLowerCase().includes(q) ||
        (item.username && item.username.toLowerCase().includes(q)),
    );
  }, [data?.items, search]);

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="80%" maxHeight="88%">
      <View style={{ flex: 1 }}>
        {/* Sheet Header (no settings icon) */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 20,
              paddingVertical: 12,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: c.border,
            }}
          >
            <View>
              <Text style={{ fontSize: 18, fontWeight: '800', color: c.textPrimary }}>
                Friends
              </Text>
              <Text style={{ fontSize: 12, color: c.textMuted }}>
                {data?.items?.length ?? 0}{' '}
                {(data?.items?.length ?? 0) === 1 ? 'friend' : 'friends'} connected
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityLabel="Close friends"
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: isDark ? c.midnightCard : c.backgroundSecondary,
              }}
            >
              <AppIcon name="X" size={18} color={c.textPrimary} />
            </TouchableOpacity>
          </View>

          <View style={{ padding: 16, gap: 10, flex: 1 }}>
            {/* Search bar — rounded frosted/glass pill with icon on the right */}
            <View
              style={[
                s.input,
                {
                  flexDirection: 'row',
                  alignItems: 'center',
                  height: 48,
                  paddingHorizontal: 18,
                  paddingVertical: 0,
                  borderRadius: 999,
                  gap: 10,
                },
              ]}
            >
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search friends by name or @username"
                placeholderTextColor={isDark ? 'rgba(255, 255, 255, 0.5)' : '#8E99A9'}
                style={{ flex: 1, fontSize: 14, color: c.textPrimary, paddingVertical: 0 }}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {search.length > 0 ? (
                <TouchableOpacity onPress={() => setSearch('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <AppIcon name="X" size={16} color={isDark ? 'rgba(255, 255, 255, 0.65)' : '#64748B'} />
                </TouchableOpacity>
              ) : (
                <AppIcon name="Search" size={17} color={isDark ? 'rgba(255, 255, 255, 0.6)' : '#7C8798'} />
              )}
            </View>

            {/* Requests button right after search bar with request count */}
            <TouchableOpacity
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 16,
                paddingVertical: 13,
                borderRadius: 20,
                backgroundColor: isDark ? '#000000' : '#F3F6FC',
                borderWidth: 1,
                borderColor:
                  incomingCount > 0
                    ? c.accent
                    : isDark
                      ? 'rgba(255, 255, 255, 0.09)'
                      : '#DCE3F0',
              }}
              onPress={onOpenRequests}
              activeOpacity={0.85}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <AppIcon
                  name="UserPlus"
                  size={16}
                  color={incomingCount > 0 ? c.accent : c.textMuted}
                />
                <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>
                  Friend Requests
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View
                  style={{
                    minWidth: 24,
                    height: 24,
                    borderRadius: 12,
                    paddingHorizontal: 7,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: incomingCount > 0 ? c.accent : isDark ? c.midnightSubtle : c.border,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '800',
                      color: incomingCount > 0 ? c.onAccent : c.textMuted,
                    }}
                  >
                    {incomingCount}
                  </Text>
                </View>
                <AppIcon name="ChevronRight" size={16} color={c.textMuted} />
              </View>
            </TouchableOpacity>

            {/* Friends list */}
            {isLoading ? (
              <GroupsLoadingBlock label="Loading friends..." />
            ) : isError ? (
              <GroupsErrorState
                message={error?.message || 'Unable to load friends.'}
                onRetry={() => refetch()}
              />
            ) : filteredConnections.length === 0 ? (
              <GroupsEmptyState
                icon="Users"
                title={search ? 'No matching friends' : 'No friends yet'}
                description={
                  search
                    ? 'Try a different name or @username.'
                    : 'Tap Discover People below to find friends by @username.'
                }
              />
            ) : (
              <FlatList
                data={filteredConnections}
                keyExtractor={(item) => item.userId}
                showsVerticalScrollIndicator={false}
                initialNumToRender={12}
                maxToRenderPerBatch={10}
                windowSize={5}
                removeClippedSubviews={Platform.OS === 'android'}
                contentContainerStyle={{ gap: 10, paddingBottom: 84 }}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    onPress={() => onSelectFriend(item.userId)}
                    activeOpacity={0.85}
                    style={[
                      s.card,
                      {
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: 12,
                      },
                    ]}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                      <Avatar name={item.displayName} avatarUrl={item.avatarUrl} size={44} />
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }}
                          numberOfLines={1}
                        >
                          {item.displayName}
                        </Text>
                        {item.username ? (
                          <Text style={{ fontSize: 13, color: c.textMuted }} numberOfLines={1}>
                            @{item.username}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                    <AppIcon name="ChevronRight" size={18} color={c.textMuted} />
                  </TouchableOpacity>
                )}
              />
            )}
          </View>

          {/* Expandable Floating Action Button (icon-only, animated 2 circles) */}
          {fabExpanded ? (
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => toggleFab(false)}
              style={{
                position: 'absolute',
                top: 0,
                right: 0,
                bottom: 0,
                left: 0,
                backgroundColor: 'rgba(0, 0, 0, 0.22)',
              }}
            />
          ) : null}

          <View
            pointerEvents="box-none"
            style={{
              position: 'absolute',
              right: 20,
              bottom: 35,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {/* Diagonally Up Mini Circle: Add by Contacts */}
            <Animated.View
              pointerEvents={fabExpanded ? 'auto' : 'none'}
              style={{
                position: 'absolute',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: fabAnim,
                transform: [
                  {
                    translateX: fabAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, -24],
                    }),
                  },
                  {
                    translateY: fabAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, -66],
                    }),
                  },
                  {
                    scale: fabAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.4, 1],
                    }),
                  },
                ],
              }}
            >
              <TouchableOpacity
                onPress={() => {
                  toggleFab(false);
                  onOpenDiscover();
                }}
                activeOpacity={0.88}
                accessibilityLabel="Add by Contacts"
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 23,
                  backgroundColor: c.accent,
                  alignItems: 'center',
                  justifyContent: 'center',
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: 5 },
                  shadowOpacity: 0.25,
                  shadowRadius: 8,
                  elevation: 7,
                }}
              >
                <AppIcon name="Users" size={20} color={c.onAccent} />
              </TouchableOpacity>
            </Animated.View>

            {/* Diagonally Left Mini Circle: Add via QR Code */}
            <Animated.View
              pointerEvents={fabExpanded ? 'auto' : 'none'}
              style={{
                position: 'absolute',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: fabAnim,
                transform: [
                  {
                    translateX: fabAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, -68],
                    }),
                  },
                  {
                    translateY: fabAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, -20],
                    }),
                  },
                  {
                    scale: fabAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.4, 1],
                    }),
                  },
                ],
              }}
            >
              <TouchableOpacity
                onPress={() => {
                  toggleFab(false);
                  onOpenQrScanner();
                }}
                activeOpacity={0.88}
                accessibilityLabel="Add via QR Code"
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 23,
                  backgroundColor: c.accent,
                  alignItems: 'center',
                  justifyContent: 'center',
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: 5 },
                  shadowOpacity: 0.25,
                  shadowRadius: 8,
                  elevation: 7,
                }}
              >
                <AppIcon name="QrCode" size={20} color={c.onAccent} />
              </TouchableOpacity>
            </Animated.View>

            {/* Main Icon-Only Floating Button (Accent UserPlus -> White X) */}
            <TouchableOpacity
              onPress={() => toggleFab()}
              activeOpacity={0.9}
              accessibilityLabel={fabExpanded ? 'Close add friend options' : 'Discover people'}
              style={{
                width: 56,
                height: 56,
                borderRadius: 28,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: fabExpanded ? '#FFFFFF' : c.accent,
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 6 },
                shadowOpacity: 0.28,
                shadowRadius: 10,
                elevation: 9,
              }}
            >
              <AppIcon
                name={fabExpanded ? 'X' : 'UserPlus'}
                size={22}
                color={fabExpanded ? '#0F172A' : c.onAccent}
              />
            </TouchableOpacity>
          </View>
        </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 2. Discover People Modal (Debounced Search, Recent Searches, QR Link)
// ---------------------------------------------------------------------------

interface DiscoverPeopleModalProps {
  visible: boolean;
  onClose: () => void;
  onOpenUserProfile: (userId: string) => void;
}

interface DeviceContactItem {
  recordID: string;
  displayName: string;
  phone: string | null;
  email: string | null;
  avatarUrl: string | null;
}

export const DiscoverPeopleModal: React.FC<DiscoverPeopleModalProps> = ({
  visible,
  onClose,
  onOpenUserProfile,
}) => {
  const { colors: c, isDark } = useTheme();
  const { user } = useAuth();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const { data: connectionsData } = useConnections();
  const { data: myProfile } = useMySocialProfile();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicUserSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  // Device Contacts state
  const [contacts, setContacts] = useState<DeviceContactItem[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactsPermission, setContactsPermission] = useState<'unknown' | 'granted' | 'denied' | 'blocked'>('unknown');
  const [contactBusyId, setContactBusyId] = useState<string | null>(null);
  const [matchedByContactId, setMatchedByContactId] = useState<Record<string, PublicUserSummary>>({});
  const abortRef = useRef<AbortController | null>(null);

  const loadDeviceContacts = useCallback(async () => {
    setContactsLoading(true);
    try {
      let granted = true;
      let blocked = false;
      if (Platform.OS === 'android') {
        const already = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
        );
        if (already) {
          granted = true;
        } else {
          const res = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
          );
          granted = res === PermissionsAndroid.RESULTS.GRANTED;
          blocked = res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN;
        }
      } else {
        const Contacts = require('react-native-contacts');
        const perm = await (Contacts.default ?? Contacts).requestPermission();
        granted = perm === 'authorized';
        blocked = perm === 'denied';
      }

      if (!granted) {
        setContactsPermission(blocked ? 'blocked' : 'denied');
        setContacts([]);
        return;
      }

      setContactsPermission('granted');
      const ContactsMod = require('react-native-contacts');
      const Contacts = ContactsMod.default ?? ContactsMod;
      const rawList = await Contacts.getAll();
      const normalized: DeviceContactItem[] = (Array.isArray(rawList) ? rawList : [])
        .map((ct: any) => {
          const name =
            ct.displayName?.trim() ||
            [ct.givenName, ct.familyName].filter(Boolean).join(' ').trim();
          const phones = (ct.phoneNumbers ?? [])
            .map((p: any) => p?.number?.trim())
            .filter(Boolean) as string[];
          const emails = (ct.emailAddresses ?? [])
            .map((e: any) => e?.email?.trim())
            .filter(Boolean) as string[];
          const phone = phones[0] || null;
          const email = emails[0] || null;
          return {
            recordID: String(ct.recordID || `${name}-${phone || email}`),
            displayName: name || phone || email || 'Unknown',
            phone,
            email,
            phones,
            emails,
            avatarUrl: ct.hasThumbnail && ct.thumbnailPath ? ct.thumbnailPath : null,
          };
        })
        .filter((ct) => ct.phone || ct.email)
        .sort((a, b) => a.displayName.localeCompare(b.displayName));

      setContacts(normalized);

      // Batch-match device contacts against discoverable Artha users
      if (normalized.length > 0) {
        const payload = normalized.slice(0, 500).map((ct: any) => ({
          contactId: ct.recordID,
          phones: ct.phones ?? (ct.phone ? [ct.phone] : []),
          emails: ct.emails ?? (ct.email ? [ct.email] : []),
        }));
        socialApi
          .matchContacts(payload)
          .then((matches) => {
            setMatchedByContactId(matches);
          })
          .catch(() => {});
      }
    } catch {
      setContactsPermission('denied');
    } finally {
      setContactsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) {
      loadDeviceContacts();
    }
  }, [visible, loadDeviceContacts]);

  const runSearch = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setErrorMsg(null);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setErrorMsg(null);

    try {
      const res = await socialApi.searchUsers(trimmed, null, 15, controller.signal);
      setResults(res.items);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      const { message } = describeApiError(err, 'search users');
      setErrorMsg(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      runSearch(query);
    }, 350);
    return () => clearTimeout(timer);
  }, [query, visible, runSearch]);

  const filteredContacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (ct) =>
        ct.displayName.toLowerCase().includes(q) ||
        (ct.phone && ct.phone.toLowerCase().includes(q)) ||
        (ct.email && ct.email.toLowerCase().includes(q)),
    );
  }, [contacts, query]);

  const connectedNameSet = useMemo(() => {
    const set = new Set<string>();
    for (const conn of connectionsData?.items ?? []) {
      set.add(conn.displayName.trim().toLowerCase());
    }
    return set;
  }, [connectionsData?.items]);

  const handleContactAction = async (ct: DeviceContactItem) => {
    if (contactBusyId) return;
    const existingMatch = matchedByContactId[ct.recordID];
    if (existingMatch) {
      if (existingMatch.connectionStatus === ConnectionStatus.NONE) {
        await handleSendRequest(existingMatch);
        setMatchedByContactId((prev) => ({
          ...prev,
          [ct.recordID]: { ...existingMatch, connectionStatus: ConnectionStatus.REQUEST_SENT },
        }));
      } else {
        onOpenUserProfile(existingMatch.id);
      }
      return;
    }

    setContactBusyId(ct.recordID);
    try {
      const lookup = ct.email || ct.phone || '';
      if (lookup) {
        const res = await socialApi.searchUsers(lookup, null, 5);
        if (res.items.length > 0) {
          const found = res.items[0];
          setMatchedByContactId((prev) => ({ ...prev, [ct.recordID]: found }));
          if (found.connectionStatus === ConnectionStatus.NONE) {
            const req = await socialApi.sendConnectionRequest(found.id);
            setMatchedByContactId((prev) => ({
              ...prev,
              [ct.recordID]: {
                ...found,
                connectionStatus: ConnectionStatus.REQUEST_SENT,
                requestId: req.id,
              },
            }));
            invalidateAllSocialViews();
            toast.success(`Friend request sent to ${found.displayName}!`, 'Added');
          } else {
            onOpenUserProfile(found.id);
          }
          return;
        }
      }

      // Not on Artha yet -> Invite via Share sheet with real artha:// profile link
      const profileLink =
        myProfile?.shareUrl ||
        myProfile?.qrPayload ||
        (myProfile?.username
          ? `artha://u/${myProfile.username}`
          : user?.id
            ? `artha://u/${user.id}`
            : 'artha://');
      const senderName = user?.displayName || 'me';
      await Share.share({
        title: 'Join me on Artha',
        message: [
          `Hey ${ct.displayName}! Join ${senderName} on Artha — Know. Spend. Grow.`,
          `Split expenses and track finances together.`,
          ``,
          `Tap to connect as friends: ${profileLink}`,
        ].join('\n'),
      });
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'invite contact');
      toast.error(message, title);
    } finally {
      setContactBusyId(null);
    }
  };

  const handleSendRequest = async (user: PublicUserSummary) => {
    if (busyUserId) return;
    setBusyUserId(user.id);
    try {
      const req = await socialApi.sendConnectionRequest(user.id);
      setResults((prev) =>
        prev.map((u) =>
          u.id === user.id
            ? { ...u, connectionStatus: ConnectionStatus.REQUEST_SENT, requestId: req.id }
            : u,
        ),
      );
      invalidateAllSocialViews();
      toast.success(`Connection request sent to ${user.displayName}.`, 'Request Sent');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'send connection request');
      toast.error(message, title);
    } finally {
      setBusyUserId(null);
    }
  };

  const handleCancelRequest = async (user: PublicUserSummary) => {
    if (!user.requestId || busyUserId) return;
    setBusyUserId(user.id);
    try {
      await socialApi.cancelConnectionRequest(user.requestId);
      setResults((prev) =>
        prev.map((u) =>
          u.id === user.id
            ? { ...u, connectionStatus: ConnectionStatus.NONE, requestId: null }
            : u,
        ),
      );
      invalidateAllSocialViews();
      toast.info('Connection request cancelled.', 'Cancelled');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'cancel request');
      toast.error(message, title);
    } finally {
      setBusyUserId(null);
    }
  };

  const renderConnectionAction = (item: PublicUserSummary) => {
    const isBusy = busyUserId === item.id;
    switch (item.connectionStatus) {
      case ConnectionStatus.CONNECTED:
        return (
          <View
            style={{
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: 10,
              backgroundColor: c.positiveBg,
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: c.positive }}>Connected</Text>
          </View>
        );
      case ConnectionStatus.REQUEST_SENT:
        return (
          <TouchableOpacity
            onPress={() => handleCancelRequest(item)}
            disabled={isBusy}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderRadius: 10,
              backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '600', color: c.textMuted }}>
              {isBusy ? '...' : 'Requested'}
            </Text>
          </TouchableOpacity>
        );
      case ConnectionStatus.REQUEST_RECEIVED:
        return (
          <TouchableOpacity
            onPress={() => onOpenUserProfile(item.id)}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderRadius: 10,
              backgroundColor: c.accent,
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: c.onAccent }}>Respond</Text>
          </TouchableOpacity>
        );
      case ConnectionStatus.BLOCKED:
        return (
          <Text style={{ fontSize: 12, fontWeight: '600', color: c.textMuted }}>Unavailable</Text>
        );
      default:
        return (
          <TouchableOpacity
            onPress={() => handleSendRequest(item)}
            disabled={isBusy}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderRadius: 10,
              backgroundColor: c.accent,
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: c.onAccent }}>
              {isBusy ? '...' : 'Connect'}
            </Text>
          </TouchableOpacity>
        );
    }
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="80%" maxHeight="88%">
      <View style={{ flex: 1 }}>
        {/* Sheet Header */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 20,
              paddingVertical: 12,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: c.border,
            }}
          >
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: c.textPrimary }}>
                Find by Contacts
              </Text>
              <Text style={{ fontSize: 12, color: c.textMuted }} numberOfLines={1}>
                Add friends from your contacts or invite them to Artha
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityLabel="Close discover people"
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: isDark ? c.midnightCard : c.backgroundSecondary,
              }}
            >
              <AppIcon name="X" size={18} color={c.textPrimary} />
            </TouchableOpacity>
          </View>

          <View style={{ padding: 16, gap: 12, flex: 1 }}>
            {/* Search bar at top */}
            <View
              style={[
                s.input,
                {
                  flexDirection: 'row',
                  alignItems: 'center',
                  height: 48,
                  paddingHorizontal: 18,
                  paddingVertical: 0,
                  borderRadius: 999,
                  gap: 10,
                },
              ]}
            >
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search contacts by name"
                placeholderTextColor={isDark ? 'rgba(255, 255, 255, 0.5)' : '#8E99A9'}
                style={{ flex: 1, fontSize: 14, color: c.textPrimary, paddingVertical: 0 }}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {query.length > 0 ? (
                <TouchableOpacity
                  onPress={() => setQuery('')}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityLabel="Clear search"
                >
                  <AppIcon name="X" size={16} color={isDark ? 'rgba(255, 255, 255, 0.65)' : '#64748B'} />
                </TouchableOpacity>
              ) : (
                <AppIcon name="Search" size={17} color={isDark ? 'rgba(255, 255, 255, 0.6)' : '#7C8798'} />
              )}
            </View>

            {/* Artha Search Matches when typing */}
            {query.trim().length >= 2 && (loading || results.length > 0 || errorMsg) ? (
              <View style={{ gap: 8 }}>
                <Text style={s.sectionTitle}>On Artha</Text>
                {loading ? (
                  <GroupsLoadingBlock label="Searching Artha..." />
                ) : errorMsg ? (
                  <GroupsErrorState message={errorMsg} onRetry={() => runSearch(query)} />
                ) : (
                  results.slice(0, 4).map((item) => (
                    <TouchableOpacity
                      key={item.id}
                      onPress={() => onOpenUserProfile(item.id)}
                      activeOpacity={0.85}
                      style={[
                        s.card,
                        {
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: 12,
                        },
                      ]}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                        <Avatar name={item.displayName} avatarUrl={item.avatarUrl} size={38} />
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }} numberOfLines={1}>
                            {item.displayName}
                          </Text>
                          {item.username ? (
                            <Text style={{ fontSize: 12, color: c.textMuted }} numberOfLines={1}>
                              @{item.username}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                      {renderConnectionAction(item)}
                    </TouchableOpacity>
                  ))
                )}
              </View>
            ) : null}

            {/* Device Contacts List */}
            {contactsLoading ? (
              <GroupsLoadingBlock label="Loading device contacts..." />
            ) : contactsPermission === 'denied' || contactsPermission === 'blocked' ? (
              <GroupsEmptyState
                icon="Users"
                title="Contacts access needed"
                description="Allow Artha to access your contacts so you can add or invite friends."
                actionLabel={contactsPermission === 'blocked' ? 'Open Settings' : 'Allow Contacts'}
                onAction={() => {
                  if (contactsPermission === 'blocked') {
                    Linking.openSettings();
                  } else {
                    loadDeviceContacts();
                  }
                }}
              />
            ) : filteredContacts.length === 0 ? (
              <GroupsEmptyState
                icon="Users"
                title={query ? 'No matching contacts' : 'No contacts found'}
                description={
                  query
                    ? 'Try a different name, phone number, or @username.'
                    : 'Your device contacts with phone numbers or emails will appear here.'
                }
              />
            ) : (
              <FlatList
                data={filteredContacts}
                keyExtractor={(item) => item.recordID}
                showsVerticalScrollIndicator={false}
                initialNumToRender={15}
                maxToRenderPerBatch={12}
                windowSize={5}
                removeClippedSubviews={Platform.OS === 'android'}
                contentContainerStyle={{ gap: 10, paddingBottom: 32 }}
                renderItem={({ item }) => {
                  const matched = matchedByContactId[item.recordID];
                  const isAlreadyConnected =
                    matched?.connectionStatus === ConnectionStatus.CONNECTED ||
                    connectedNameSet.has(item.displayName.trim().toLowerCase());
                  const isRequested = matched?.connectionStatus === ConnectionStatus.REQUEST_SENT;
                  const isBusy = contactBusyId === item.recordID;

                  return (
                    <View
                      style={[
                        s.card,
                        {
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: 12,
                          gap: 10,
                        },
                      ]}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                        <Avatar name={item.displayName} avatarUrl={item.avatarUrl} size={42} />
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }}
                            numberOfLines={1}
                          >
                            {item.displayName}
                          </Text>
                          <Text style={{ fontSize: 12, color: c.textMuted }} numberOfLines={1}>
                            {item.phone || item.email}
                          </Text>
                        </View>
                      </View>

                      {isAlreadyConnected ? (
                        <View
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: 10,
                            backgroundColor: c.positiveBg,
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '700', color: c.positive }}>
                            Added
                          </Text>
                        </View>
                      ) : isRequested ? (
                        <View
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 7,
                            borderRadius: 10,
                            backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '600', color: c.textMuted }}>
                            Requested
                          </Text>
                        </View>
                      ) : (
                        <TouchableOpacity
                          onPress={() => handleContactAction(item)}
                          disabled={isBusy}
                          activeOpacity={0.85}
                          style={{
                            paddingHorizontal: 14,
                            paddingVertical: 8,
                            borderRadius: 10,
                            backgroundColor: matched ? c.accent : isDark ? c.midnightSubtle : c.surfacePaleBlue,
                            borderWidth: matched ? 0 : 1,
                            borderColor: matched ? 'transparent' : c.accent,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '700',
                              color: matched ? c.onAccent : c.accent,
                            }}
                          >
                            {isBusy ? '...' : matched ? 'Add' : 'Invite'}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                }}
              />
            )}
        </View>
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 2b. QR Scanner & How-To Modal (Add Friend via QR Code)
// ---------------------------------------------------------------------------

interface QrScannerModalProps {
  visible: boolean;
  onClose: () => void;
  onOpenUserProfile: (userId: string) => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  visible,
  onClose,
  onOpenUserProfile,
}) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [qrInput, setQrInput] = useState('');
  const [resolving, setResolving] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [, setCameraPermissionState] = useState<'unknown' | 'granted' | 'denied' | 'blocked'>('unknown');
  const [torchOn, setTorchOn] = useState(false);
  const [cameraUnavailableMsg, setCameraUnavailableMsg] = useState<string | null>(null);
  const [scanSuccessName, setScanSuccessName] = useState<string | null>(null);
  const scanLockRef = useRef(false);
  const scanLineAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) {
      setCameraOpen(false);
      setTorchOn(false);
      setScanSuccessName(null);
      scanLockRef.current = false;
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scanLineAnim, {
          toValue: 1,
          duration: 1600,
          useNativeDriver: true,
        }),
        Animated.timing(scanLineAnim, {
          toValue: 0,
          duration: 1600,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [visible, scanLineAnim]);

  const resolveAndAddFriend = useCallback(
    async (rawPayload: string) => {
      const trimmed = rawPayload.trim();
      if (!trimmed) return;
      setResolving(true);
      try {
        const resolved = await socialApi.resolveQrPayload(trimmed);
        if (resolved.connectionStatus === ConnectionStatus.CONNECTED) {
          toast.info(`Already connected with ${resolved.displayName}.`, 'Connected');
        } else if (resolved.connectionStatus !== ConnectionStatus.BLOCKED) {
          try {
            const res = await socialApi.sendConnectionRequest(resolved.id, { source: 'QR' });
            invalidateAllSocialViews();
            setScanSuccessName(resolved.displayName);
            toast.success(
              res.autoAccepted
                ? `You and ${resolved.displayName} are now friends!`
                : `Friend request sent to ${resolved.displayName}!`,
              res.autoAccepted ? 'Friend Added' : 'Added via QR',
            );
          } catch {
            // Still open profile if instant connect couldn't complete
          }
        }
        setQrInput('');
        setCameraOpen(false);
        setTimeout(() => {
          onClose();
          onOpenUserProfile(resolved.id);
        }, Platform.OS === 'ios' ? 260 : 120);
      } catch (err: any) {
        if (__DEV__) {
          console.warn('[QR Scan] Failed to resolve payload:', trimmed, err);
        }
        const { title, message } = describeApiError(err, 'resolve QR code');
        toast.error(message, title);
        scanLockRef.current = false;
      } finally {
        setResolving(false);
      }
    },
    [onClose, onOpenUserProfile],
  );

  const handleOpenCamera = async () => {
    setCameraUnavailableMsg(null);
    if (Platform.OS === 'android') {
      try {
        const already = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.CAMERA,
        );
        if (!already) {
          const granted = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.CAMERA,
          );
          if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
            setCameraPermissionState(
              granted === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : 'denied',
            );
            return;
          }
        }
      } catch {
        setCameraPermissionState('denied');
        return;
      }
    }
    setCameraPermissionState('granted');
    scanLockRef.current = false;
    setCameraOpen(true);
  };

  const handleResolve = async () => {
    const trimmed = qrInput.trim();
    if (!trimmed) {
      toast.error('Paste or enter a QR code link (e.g. artha://u/username).', 'Missing QR');
      return;
    }
    await resolveAndAddFriend(trimmed);
  };

  const renderCameraScanner = () => {
    let CameraComponent: any = null;
    let backCameraType: any = 'back';
    try {
      const kit = require('react-native-camera-kit');
      CameraComponent = kit.Camera;
      backCameraType = kit.CameraType?.Back ?? 'back';
    } catch {
      CameraComponent = null;
    }

    if (!CameraComponent) {
      return (
        <View style={{ padding: 20, alignItems: 'center', gap: 10 }}>
          <AppIcon name="AlertTriangle" size={32} color={c.accent} />
          <Text style={{ fontSize: 13, fontWeight: '600', color: '#FFFFFF', textAlign: 'center' }}>
            {cameraUnavailableMsg ||
              'Camera scanner requires a fresh native app build. You can still paste the QR link or @username below.'}
          </Text>
          <TouchableOpacity
            onPress={() => setCameraOpen(false)}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 999,
              backgroundColor: 'rgba(255,255,255,0.14)',
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#FFFFFF' }}>Close</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <View style={{ width: '100%', height: 270, borderRadius: 18, overflow: 'hidden', position: 'relative' }}>
        <CameraComponent
          style={{ width: '100%', height: '100%' }}
          cameraType={backCameraType}
          scanBarcode={true}
          torchMode={torchOn ? 'on' : 'off'}
          onReadCode={(event: any) => {
            const code = event?.nativeEvent?.codeStringValue;
            if (!code || scanLockRef.current) return;
            scanLockRef.current = true;
            resolveAndAddFriend(code);
          }}
        />

        {/* Animated Scan Overlay */}
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: 184,
              height: 184,
              borderRadius: 18,
              borderWidth: 2,
              borderColor: scanSuccessName ? '#4ADE80' : c.accent,
              overflow: 'hidden',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: scanSuccessName ? 'rgba(16, 185, 129, 0.22)' : 'transparent',
            }}
          >
            {scanSuccessName ? (
              <View style={{ alignItems: 'center', gap: 6 }}>
                <AppIcon name="CheckCircle2" size={36} color="#4ADE80" />
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#FFFFFF' }}>
                  {scanSuccessName}
                </Text>
              </View>
            ) : (
              <Animated.View
                style={{
                  position: 'absolute',
                  left: 8,
                  right: 8,
                  height: 3,
                  borderRadius: 2,
                  backgroundColor: c.accent,
                  transform: [
                    {
                      translateY: scanLineAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [-78, 78],
                      }),
                    },
                  ],
                }}
              />
            )}
          </View>
        </View>

        {/* Camera Controls */}
        <View
          style={{
            position: 'absolute',
            top: 10,
            right: 10,
            flexDirection: 'row',
            gap: 8,
          }}
        >
          <TouchableOpacity
            onPress={() => setTorchOn((v) => !v)}
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: torchOn ? '#FFFFFF' : 'rgba(0,0,0,0.55)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            accessibilityLabel="Toggle flashlight"
            accessibilityState={{ selected: torchOn }}
          >
            <AppIcon
              name={torchOn ? 'Flashlight' : 'FlashlightOff'}
              size={16}
              color={torchOn ? '#0F172A' : '#FFFFFF'}
            />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setCameraOpen(false)}
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: 'rgba(0,0,0,0.55)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            accessibilityLabel="Close camera"
          >
            <AppIcon name="X" size={16} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="80%" maxHeight="88%">
      <View style={{ flex: 1 }}>
        {/* Header */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 20,
              paddingVertical: 12,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: c.border,
            }}
          >
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: c.textPrimary }}>
                Scan & Add via QR
              </Text>
              <Text style={{ fontSize: 12, color: c.textMuted }}>
                Connect instantly with a friend&apos;s Artha QR
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: isDark ? c.midnightCard : c.backgroundSecondary,
              }}
            >
              <AppIcon name="X" size={18} color={c.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 36 }}
            keyboardShouldPersistTaps="handled"
          >
            {/* Viewfinder / Tappable Camera QR Box */}
            <View
              style={{
                borderRadius: 20,
                backgroundColor: isDark ? c.navyCardDark : c.navyDeep,
                padding: cameraOpen ? 8 : 22,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 12,
              }}
            >
              {cameraOpen ? (
                renderCameraScanner()
              ) : (
                <TouchableOpacity
                  onPress={handleOpenCamera}
                  activeOpacity={0.85}
                  accessibilityLabel="Tap to open QR camera scanner"
                  style={{ alignItems: 'center', gap: 12, width: '100%' }}
                >
                  <View
                    style={{
                      width: 168,
                      height: 168,
                      borderRadius: 20,
                      borderWidth: 2,
                      borderColor: c.accent,
                      borderStyle: 'dashed',
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: 'rgba(255, 255, 255, 0.05)',
                      overflow: 'hidden',
                    }}
                  >
                    <AppIcon name="QrCode" size={64} color={c.accent} />
                    <Animated.View
                      style={{
                        position: 'absolute',
                        left: 14,
                        right: 14,
                        height: 2.5,
                        borderRadius: 2,
                        backgroundColor: c.accent,
                        opacity: 0.85,
                        transform: [
                          {
                            translateY: scanLineAnim.interpolate({
                              inputRange: [0, 1],
                              outputRange: [-64, 64],
                            }),
                          },
                        ],
                      }}
                    />
                  </View>
                  <TouchableOpacity
                    onPress={handleOpenCamera}
                    activeOpacity={0.85}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingHorizontal: 14,
                      paddingVertical: 7,
                      borderRadius: 999,
                      backgroundColor: c.accent,
                    }}
                  >
                    <AppIcon name="QrCode" size={14} color={c.onAccent} />
                    <Text style={{ fontSize: 12, fontWeight: '800', color: c.onAccent }}>
                      Tap to Scan QR Code
                    </Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              )}
            </View>

            {/* QR Payload Input */}
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                QR Code Link or @username
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  value={qrInput}
                  onChangeText={setQrInput}
                  placeholder="artha://u/username or @username"
                  placeholderTextColor={c.textMuted}
                  style={[s.input, { flex: 1 }]}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <TouchableOpacity
                  onPress={handleResolve}
                  disabled={resolving}
                  activeOpacity={0.85}
                  style={[s.primaryBtn, { paddingHorizontal: 18, borderRadius: 12 }]}
                >
                  <Text style={s.primaryBtnText}>{resolving ? '...' : 'Find'}</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* How to get individual QR guide */}
            <View
              style={[
                s.card,
                {
                  padding: 16,
                  gap: 12,
                  backgroundColor: isDark ? c.midnightCard : c.surfacePaleBlue,
                  borderColor: isDark ? c.border : 'rgba(245, 138, 7, 0.25)',
                },
              ]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <AppIcon name="QrCode" size={18} color={c.accent} />
                <Text style={{ fontSize: 14, fontWeight: '800', color: c.textPrimary }}>
                  How to get your friend&apos;s QR Code
                </Text>
              </View>

              {[
                {
                  step: '1',
                  text: 'Ask your friend to open the Account tab in Artha.',
                },
                {
                  step: '2',
                  text: 'Have them tap their Profile Photo at the top to open & store their personal Image QR.',
                },
                {
                  step: '3',
                  text: 'Tap Share QR Link on their screen (or scan it) and paste it here to connect.',
                },
              ].map((item) => (
                <View key={item.step} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 11,
                      backgroundColor: c.accent,
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginTop: 1,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: c.onAccent }}>
                      {item.step}
                    </Text>
                  </View>
                  <Text style={{ flex: 1, fontSize: 13, color: c.textSecondary, lineHeight: 19 }}>
                    {item.text}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
        </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 3. Connection Requests Modal
// ---------------------------------------------------------------------------

interface ConnectionRequestsModalProps {
  visible: boolean;
  onClose: () => void;
  onOpenUserProfile: (userId: string) => void;
}

export const ConnectionRequestsModal: React.FC<ConnectionRequestsModalProps> = ({
  visible,
  onClose,
  onOpenUserProfile,
}) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [tab, setTab] = useState<'incoming' | 'outgoing'>('incoming');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [switcherWidth, setSwitcherWidth] = useState(0);
  const slideAnim = useRef(new Animated.Value(0)).current;
  const contentOpacity = useRef(new Animated.Value(1)).current;
  const contentTranslateX = useRef(new Animated.Value(0)).current;
  const { data, isLoading, isError, error, refetch } = useConnectionRequests();

  const handleSwitchTab = useCallback(
    (next: 'incoming' | 'outgoing') => {
      if (next === tab) return;
      const goingRight = next === 'outgoing';
      setTab(next);
      Animated.spring(slideAnim, {
        toValue: goingRight ? 1 : 0,
        tension: 160,
        friction: 18,
        useNativeDriver: true,
      }).start();
      contentOpacity.setValue(0.25);
      contentTranslateX.setValue(goingRight ? 36 : -36);
      Animated.parallel([
        Animated.timing(contentOpacity, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.spring(contentTranslateX, {
          toValue: 0,
          tension: 170,
          friction: 20,
          useNativeDriver: true,
        }),
      ]).start();
    },
    [tab, slideAnim, contentOpacity, contentTranslateX],
  );

  const items = tab === 'incoming' ? data?.incoming ?? [] : data?.outgoing ?? [];

  const handleAccept = async (requestId: string, name: string) => {
    setBusyId(requestId);
    try {
      await socialApi.acceptConnectionRequest(requestId);
      invalidateAllSocialViews();
      toast.success(`You are now connected with ${name}!`, 'Connected');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'accept request');
      toast.error(message, title);
    } finally {
      setBusyId(null);
    }
  };

  const handleDecline = async (requestId: string) => {
    setBusyId(requestId);
    try {
      await socialApi.declineConnectionRequest(requestId);
      invalidateAllSocialViews();
      toast.info('Connection request declined.', 'Declined');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'decline request');
      toast.error(message, title);
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (requestId: string) => {
    setBusyId(requestId);
    try {
      await socialApi.cancelConnectionRequest(requestId);
      invalidateAllSocialViews();
      toast.info('Outgoing request cancelled.', 'Cancelled');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'cancel request');
      toast.error(message, title);
    } finally {
      setBusyId(null);
    }
  };

  const incomingCount = data?.incoming?.length ?? 0;
  const outgoingCount = data?.outgoing?.length ?? 0;

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="82%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader
          title="Friend Requests"
          subtitle={
            tab === 'incoming'
              ? incomingCount > 0
                ? `${incomingCount} pending ${incomingCount === 1 ? 'request' : 'requests'}`
                : 'All caught up'
              : outgoingCount > 0
                ? `${outgoingCount} sent ${outgoingCount === 1 ? 'request' : 'requests'}`
                : 'No outgoing requests'
          }
          onBack={onClose}
        />

        <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 14, flex: 1 }}>
          {/* Modern Full-Pill Segmented Switcher with Sliding Indicator */}
          <View
            onLayout={(e) => setSwitcherWidth(e.nativeEvent.layout.width)}
            style={{
              flexDirection: 'row',
              backgroundColor: isDark ? '#000000' : '#F3F6FC',
              borderWidth: 1,
              borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#DCE3F0',
              borderRadius: 999,
              padding: 4,
              position: 'relative',
            }}
          >
            {switcherWidth > 8 ? (
              <Animated.View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  top: 4,
                  bottom: 4,
                  left: 4,
                  width: (switcherWidth - 10) / 2,
                  borderRadius: 999,
                  backgroundColor: isDark
                    ? 'rgba(255, 255, 255, 0.14)'
                    : '#FFFFFF',
                  borderWidth: 1,
                  borderColor: isDark
                    ? 'rgba(255, 255, 255, 0.18)'
                    : '#E2E8F0',
                  transform: [
                    {
                      translateX: slideAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0, (switcherWidth - 10) / 2],
                      }),
                    },
                  ],
                }}
              />
            ) : null}

            {(['incoming', 'outgoing'] as const).map((t) => {
              const active = tab === t;
              const count = t === 'incoming' ? incomingCount : outgoingCount;
              return (
                <TouchableOpacity
                  key={t}
                  onPress={() => handleSwitchTab(t)}
                  activeOpacity={0.85}
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    paddingVertical: 10,
                    borderRadius: 999,
                  }}
                >
                  <Text
                    style={{
                      fontWeight: active ? '800' : '600',
                      fontSize: 13.5,
                      color: active
                        ? isDark
                          ? '#FFFFFF'
                          : '#0F172A'
                        : isDark
                          ? 'rgba(255, 255, 255, 0.52)'
                          : '#64748B',
                    }}
                  >
                    {t === 'incoming' ? 'Requests' : 'Sent'}
                  </Text>
                  {count > 0 ? (
                    <View
                      style={{
                        minWidth: 20,
                        height: 20,
                        borderRadius: 10,
                        paddingHorizontal: 6,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor:
                          t === 'incoming'
                            ? '#EF4444'
                            : isDark
                              ? 'rgba(255, 255, 255, 0.16)'
                              : '#E2E8F0',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '800',
                          color:
                            t === 'incoming'
                              ? '#FFFFFF'
                              : isDark
                                ? '#FFFFFF'
                                : '#334155',
                        }}
                      >
                        {count > 99 ? '99+' : count}
                      </Text>
                    </View>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>

          <Animated.View
            style={{
              flex: 1,
              opacity: contentOpacity,
              transform: [{ translateX: contentTranslateX }],
            }}
          >
          {isLoading ? (
            <GroupsLoadingBlock label="Loading requests..." />
          ) : isError ? (
            <GroupsErrorState
              message={error?.message || 'Could not load friend requests.'}
              onRetry={() => refetch()}
            />
          ) : items.length === 0 ? (
            <GroupsEmptyState
              icon="UserCheck"
              title={tab === 'incoming' ? 'No friend requests' : 'No sent requests'}
              description={
                tab === 'incoming'
                  ? 'When someone sends you a friend request, it will appear here.'
                  : 'Requests you send to others will appear here until accepted or declined.'
              }
            />
          ) : (
            <FlatList
              data={items}
              keyExtractor={(item) => item.id}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ gap: 12, paddingBottom: 32 }}
              refreshControl={
                <RefreshControl
                  refreshing={isLoading}
                  onRefresh={() => { refetch(); }}
                  tintColor={isDark ? '#FFFFFF' : '#4F46E5'}
                  colors={['#4F46E5']}
                  progressBackgroundColor={isDark ? '#000000' : '#FFFFFF'}
                />
              }
              renderItem={({ item }) => {
                const person = tab === 'incoming' ? item.fromUser : item.toUser;
                if (!person) return null;
                const isBusy = busyId === item.id;
                return (
                  <View
                    style={{
                      backgroundColor: isDark ? '#000000' : '#F3F6FC',
                      borderWidth: 1,
                      borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#DCE3F0',
                      borderRadius: 22,
                      padding: 14,
                      gap: 12,
                    }}
                  >
                    <TouchableOpacity
                      onPress={() => onOpenUserProfile(person.id)}
                      activeOpacity={0.8}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
                    >
                      <Avatar name={person.displayName} avatarUrl={person.avatarUrl} size={48} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text
                          style={{
                            fontSize: 15.5,
                            fontWeight: '800',
                            color: isDark ? '#FFFFFF' : '#0F172A',
                            letterSpacing: -0.2,
                          }}
                          numberOfLines={1}
                        >
                          {person.displayName}
                        </Text>
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '500',
                            color: isDark ? 'rgba(255, 255, 255, 0.56)' : '#64748B',
                          }}
                          numberOfLines={1}
                        >
                          {person.username ? `@${person.username}` : 'Artha member'}
                        </Text>
                      </View>
                      <AppIcon
                        name="ChevronRight"
                        size={17}
                        color={isDark ? 'rgba(255, 255, 255, 0.35)' : '#94A3B8'}
                      />
                    </TouchableOpacity>

                    {tab === 'incoming' ? (
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <TouchableOpacity
                          onPress={() => handleAccept(item.id, person.displayName)}
                          disabled={isBusy}
                          activeOpacity={0.84}
                          style={{
                            flex: 1,
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6,
                            paddingVertical: 11,
                            borderRadius: 999,
                            backgroundColor: isDark ? 'rgba(74, 222, 128, 0.16)' : '#E8F7F0',
                            borderWidth: 1,
                            borderColor: isDark ? 'rgba(74, 222, 128, 0.38)' : '#BFE8D6',
                          }}
                        >
                          {isBusy ? (
                            <ActivityIndicator size="small" color={isDark ? '#4ADE80' : '#059669'} />
                          ) : (
                            <>
                              <AppIcon
                                name="Check"
                                size={15}
                                color={isDark ? '#4ADE80' : '#059669'}
                                strokeWidth={2.6}
                              />
                              <Text
                                style={{
                                  fontSize: 13.5,
                                  fontWeight: '800',
                                  color: isDark ? '#4ADE80' : '#065F46',
                                }}
                              >
                                Accept
                              </Text>
                            </>
                          )}
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => handleDecline(item.id)}
                          disabled={isBusy}
                          activeOpacity={0.84}
                          style={{
                            flex: 1,
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6,
                            paddingVertical: 11,
                            borderRadius: 999,
                            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#FFFFFF',
                            borderWidth: 1,
                            borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : '#DCE3F0',
                          }}
                        >
                          <AppIcon
                            name="X"
                            size={15}
                            color={isDark ? 'rgba(255, 255, 255, 0.78)' : '#475569'}
                            strokeWidth={2.4}
                          />
                          <Text
                            style={{
                              fontSize: 13.5,
                              fontWeight: '700',
                              color: isDark ? 'rgba(255, 255, 255, 0.85)' : '#334155',
                            }}
                          >
                            Decline
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                            paddingHorizontal: 12,
                            paddingVertical: 7,
                            borderRadius: 999,
                            backgroundColor: isDark ? 'rgba(251, 191, 36, 0.14)' : '#FEF3C7',
                            borderWidth: 1,
                            borderColor: isDark ? 'rgba(251, 191, 36, 0.32)' : '#FDE68A',
                          }}
                        >
                          <AppIcon
                            name="Clock"
                            size={13}
                            color={isDark ? '#FBBF24' : '#B45309'}
                          />
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '700',
                              color: isDark ? '#FBBF24' : '#92400E',
                            }}
                          >
                            Pending
                          </Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => handleCancel(item.id)}
                          disabled={isBusy}
                          activeOpacity={0.84}
                          style={{
                            flex: 1,
                            alignItems: 'center',
                            justifyContent: 'center',
                            paddingVertical: 9,
                            borderRadius: 999,
                            backgroundColor: isDark ? 'rgba(248, 113, 113, 0.12)' : '#FEF2F2',
                            borderWidth: 1,
                            borderColor: isDark ? 'rgba(248, 113, 113, 0.32)' : '#FECACA',
                          }}
                        >
                          {isBusy ? (
                            <ActivityIndicator size="small" color={isDark ? '#FCA5A5' : '#DC2626'} />
                          ) : (
                            <Text
                              style={{
                                fontSize: 13,
                                fontWeight: '700',
                                color: isDark ? '#FCA5A5' : '#B91C1C',
                              }}
                            >
                              Cancel Request
                            </Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                );
              }}
            />
          )}
          </Animated.View>
        </View>
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 4. Public User Profile Modal
// ---------------------------------------------------------------------------

interface UserProfileModalProps {
  visible: boolean;
  userId: string | null;
  onClose: () => void;
  onOpenFriendDetail: (userId: string) => void;
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  visible,
  userId,
  onClose,
  onOpenFriendDetail,
}) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [profile, setProfile] = useState<PublicUserProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const p = await socialApi.getUserProfile(userId);
      setProfile(p);
    } catch (err: any) {
      setErrorMsg(describeApiError(err, 'load user profile').message);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (visible && userId) {
      load();
    }
  }, [visible, userId, load]);

  const handleAction = async (action: 'connect' | 'accept' | 'decline' | 'cancel' | 'remove' | 'block' | 'unblock') => {
    if (!profile || busy) return;
    if (action === 'block') {
      const ok = await alert.confirm({
        title: `Block ${profile.displayName}?`,
        message: 'Blocking removes any connection and prevents future connection requests.',
        confirmText: 'Block',
        cancelText: 'Cancel',
        type: 'danger',
      });
      if (!ok) return;
    }
    if (action === 'remove') {
      const ok = await alert.confirm({
        title: `Remove ${profile.displayName}?`,
        message: 'You will no longer be connected, though existing shared group expenses remain.',
        confirmText: 'Remove',
        cancelText: 'Cancel',
        type: 'danger',
      });
      if (!ok) return;
    }

    setBusy(true);
    try {
      if (action === 'connect') await socialApi.sendConnectionRequest(profile.id);
      else if (action === 'accept' && profile.requestId)
        await socialApi.acceptConnectionRequest(profile.requestId);
      else if (action === 'decline' && profile.requestId)
        await socialApi.declineConnectionRequest(profile.requestId);
      else if (action === 'cancel' && profile.requestId)
        await socialApi.cancelConnectionRequest(profile.requestId);
      else if (action === 'remove') await socialApi.removeConnection(profile.id);
      else if (action === 'block') await socialApi.blockUser(profile.id);
      else if (action === 'unblock') await socialApi.unblockUser(profile.id);

      invalidateAllSocialViews();
      await load();
      toast.success('Updated connection status.', 'Done');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'update connection');
      toast.error(message, title);
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} maxHeight="88%">
      <View style={{ maxHeight: '100%' }}>
        <GroupsModalHeader
          title="Profile"
          onBack={onClose}
          rightElement={
            profile?.shareUrl ? (
              <TouchableOpacity
                onPress={() =>
                  Share.share({
                    message: `Connect with ${profile.displayName} on Artha: ${profile.shareUrl}`,
                  })
                }
                accessibilityLabel="Share profile"
                style={{ padding: 8 }}
              >
                <AppIcon name="Share2" size={18} color={c.textPrimary} />
              </TouchableOpacity>
            ) : null
          }
        />

        <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
          {loading ? (
            <GroupsLoadingBlock variant="profile" />
          ) : errorMsg ? (
            <GroupsErrorState message={errorMsg} onRetry={load} />
          ) : profile ? (
            <>
              <View style={[s.card, { alignItems: 'center', gap: 10, paddingVertical: 24 }]}>
                <Avatar name={profile.displayName} avatarUrl={profile.avatarUrl} size={72} />
                <Text style={{ fontSize: 20, fontWeight: '800', color: c.textPrimary }}>
                  {profile.displayName}
                </Text>
                {profile.username ? (
                  <Text style={{ fontSize: 14, color: c.accent, fontWeight: '600' }}>
                    @{profile.username}
                  </Text>
                ) : null}
                <Text style={{ fontSize: 12, color: c.textMuted }}>
                  {profile.mutualGroupsCount} mutual{' '}
                  {profile.mutualGroupsCount === 1 ? 'group' : 'groups'}
                </Text>
              </View>

              {profile.connectionStatus === ConnectionStatus.CONNECTED ? (
                <View style={{ gap: 10 }}>
                  <TouchableOpacity
                    onPress={() => {
                      onClose();
                      onOpenFriendDetail(profile.id);
                    }}
                    style={s.primaryBtn}
                  >
                    <AppIcon name="Wallet" size={18} color={c.onAccent} />
                    <Text style={s.primaryBtnText}>View Shared Balances</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleAction('remove')}
                    disabled={busy}
                    style={s.secondaryBtn}
                  >
                    <AppIcon name="UserX" size={16} color={c.negative} />
                    <Text style={[s.secondaryBtnText, { color: c.negative }]}>
                      Remove Connection
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : profile.connectionStatus === ConnectionStatus.NONE ? (
                <TouchableOpacity
                  onPress={() => handleAction('connect')}
                  disabled={busy}
                  style={s.primaryBtn}
                >
                  <AppIcon name="UserPlus" size={18} color={c.onAccent} />
                  <Text style={s.primaryBtnText}>Send Connection Request</Text>
                </TouchableOpacity>
              ) : profile.connectionStatus === ConnectionStatus.REQUEST_SENT ? (
                <TouchableOpacity
                  onPress={() => handleAction('cancel')}
                  disabled={busy}
                  style={s.secondaryBtn}
                >
                  <Text style={s.secondaryBtnText}>Cancel Connection Request</Text>
                </TouchableOpacity>
              ) : profile.connectionStatus === ConnectionStatus.REQUEST_RECEIVED ? (
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity
                    onPress={() => handleAction('accept')}
                    disabled={busy}
                    style={[s.primaryBtn, { flex: 1 }]}
                  >
                    <Text style={s.primaryBtnText}>Accept Request</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleAction('decline')}
                    disabled={busy}
                    style={[s.secondaryBtn, { flex: 1 }]}
                  >
                    <Text style={s.secondaryBtnText}>Decline</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              <TouchableOpacity
                onPress={() =>
                  handleAction(
                    profile.connectionStatus === ConnectionStatus.BLOCKED ? 'unblock' : 'block',
                  )
                }
                disabled={busy}
                style={[s.secondaryBtn, { marginTop: 8 }]}
              >
                <AppIcon name="Ban" size={16} color={c.textMuted} />
                <Text style={s.secondaryBtnText}>
                  {profile.connectionStatus === ConnectionStatus.BLOCKED
                    ? 'Unblock User'
                    : 'Block User'}
                </Text>
              </TouchableOpacity>
            </>
          ) : null}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 5. Privacy & Social Settings Modal (@username, QR Share, Discoverability)
// ---------------------------------------------------------------------------

interface PrivacyAndSocialSettingsModalProps {
  visible: boolean;
  onClose: () => void;
}

export const PrivacyAndSocialSettingsModal: React.FC<PrivacyAndSocialSettingsModalProps> = ({
  visible,
  onClose,
}) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const { data: profile, isLoading, isError, error, refetch } = useMySocialProfile();
  const [usernameInput, setUsernameInput] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile?.username) {
      setUsernameInput(profile.username);
    }
  }, [profile?.username]);

  const handleSaveUsername = async () => {
    const cleaned = usernameInput.trim().replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9._]{3,30}$/.test(cleaned)) {
      toast.error(
        'Username must be 3-30 characters using letters, numbers, dots, or underscores.',
        'Invalid Username',
      );
      return;
    }
    setSaving(true);
    try {
      await socialApi.updateMyProfile({ username: cleaned });
      invalidateAllSocialViews();
      toast.success(`Your @${cleaned} handle is saved.`, 'Username Updated');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'update username');
      toast.error(message, title);
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePrivacy = async (key: keyof PrivacySettings, value: boolean | string) => {
    if (!profile) return;
    try {
      await socialApi.updateMyProfile({
        privacySettings: { [key]: value },
      });
      invalidateAllSocialViews();
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'update privacy settings');
      toast.error(message, title);
    }
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} maxHeight="88%">
      <View style={{ maxHeight: '100%' }}>
        <GroupsModalHeader
          title="Social & Privacy"
          subtitle="Manage @username, QR sharing & discoverability"
          onBack={onClose}
        />

        <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}>
          {isLoading ? (
            <GroupsLoadingBlock label="Loading social settings..." />
          ) : isError ? (
            <GroupsErrorState
              message={error?.message || 'Failed to load social settings.'}
              onRetry={() => refetch()}
            />
          ) : profile ? (
            <>
              {/* Username & Share Card */}
              <View style={[s.card, { gap: 12 }]}>
                <Text style={s.sectionTitle}>Your Artha Handle</Text>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <TextInput
                    value={usernameInput}
                    onChangeText={setUsernameInput}
                    placeholder="choose_username"
                    placeholderTextColor={c.textMuted}
                    style={[s.input, { flex: 1 }]}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <TouchableOpacity
                    onPress={handleSaveUsername}
                    disabled={saving}
                    style={[s.primaryBtn, { paddingHorizontal: 16, paddingVertical: 12 }]}
                  >
                    <Text style={s.primaryBtnText}>{saving ? '...' : 'Save'}</Text>
                  </TouchableOpacity>
                </View>

                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingTop: 6,
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: c.border,
                  }}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                      Share Profile & QR Link
                    </Text>
                    <Text style={{ fontSize: 12, color: c.textMuted }} numberOfLines={1}>
                      {profile.shareUrl}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() =>
                      Share.share({
                        message: `Add me on Artha to split expenses: ${profile.shareUrl}`,
                      })
                    }
                    style={[s.secondaryBtn, { paddingVertical: 8, paddingHorizontal: 12 }]}
                  >
                    <AppIcon name="Share2" size={15} color={c.textPrimary} />
                    <Text style={s.secondaryBtnText}>Share</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Discoverability Toggles */}
              <View style={[s.card, { gap: 14 }]}>
                <Text style={s.sectionTitle}>Discoverability</Text>
                {(
                  [
                    ['discoverableByUsername', 'Findable by @username'],
                    ['discoverableByDisplayName', 'Findable by display name'],
                    ['discoverableByEmail', 'Findable by exact email'],
                    ['discoverableByPhone', 'Findable by exact phone'],
                    ['allowPaymentReminders', 'Allow payment reminders'],
                  ] as Array<[keyof PrivacySettings, string]>
                ).map(([key, label]) => (
                  <View
                    key={key}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <Text style={{ fontSize: 14, color: c.textPrimary, flex: 1 }}>{label}</Text>
                    <Switch
                      value={Boolean(profile.privacySettings[key])}
                      onValueChange={(val) => handleTogglePrivacy(key, val)}
                      trackColor={{ false: c.border, true: c.accent }}
                    />
                  </View>
                ))}

                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingTop: 6,
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: c.border,
                  }}
                >
                  <Text style={{ fontSize: 14, color: c.textPrimary, flex: 1 }}>
                    Allow incoming connection requests
                  </Text>
                  <Switch
                    value={profile.privacySettings.allowConnectionRequests === 'EVERYONE'}
                    onValueChange={(val) =>
                      handleTogglePrivacy('allowConnectionRequests', val ? 'EVERYONE' : 'NOBODY')
                    }
                    trackColor={{ false: c.border, true: c.accent }}
                  />
                </View>
              </View>
            </>
          ) : null}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};
