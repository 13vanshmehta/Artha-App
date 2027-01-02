import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
  Platform,
  PermissionsAndroid,
  Image,
  Share,
} from 'react-native';
import { pickGroupPhotoDataUrl } from '../../utils/groupPhoto';
import { AccountPageSheetModal } from '../common/AccountPageSheetModal';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { PhoneNumberInput } from '../common/PhoneNumberInput';
import { CompactListSkeleton, FriendsListSkeleton } from '../common/Skeleton';
import { TRANSACTION_BAR } from '../finance/TransactionRow';
import { AppIcon } from '../icons/AppIcon';
import {useAuth} from '../../context/AuthContext';
import {openGroupInvitation,normalizePhoneE164,shareMessage,buildGroupInvitationMessage,copyMessage} from '../../services/whatsapp';
import { getSurfaces } from '../../theme/surfaces';
import { useWalletTheme as useTheme } from '../../theme/useWalletTheme';
import { toast } from '../../context/ToastContext';
import { alert } from '../../context/AlertContext';
import { describeApiError } from '../../utils/apiErrors';
import { groupsApi } from '../../api/groups';
import { socialApi } from '../../api/social';
import {
  GroupCategory,
  GroupDetailView,
  GroupMemberView,
  GroupRole,
  PublicUserSummary,
} from '../../api/groupsTypes';
import {
  invalidateAllGroupsFinancialViews,
  useConnections,
  useGroupsList,
  useInvitations,
} from '../../hooks/useGroupsQueries';
import {
  Avatar,
  GROUP_CATEGORY_META,
  GroupDefaultIcon,
  GroupsEmptyState,
  GroupsErrorState,
  GroupsLoadingBlock,
  GroupsModalHeader,
  makeSharedGroupStyles,
} from './GroupsSharedUI';
import { formatPaise } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'];
const CATEGORIES = Object.values(GroupCategory);
const GUEST_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GUEST_PHONE_RE = /^\+?[0-9][0-9\s-]{6,20}$/;

// ---------------------------------------------------------------------------
// 1. Create Group Modal
// ---------------------------------------------------------------------------

interface CreateGroupModalProps {
  visible: boolean;
  onClose: () => void;
  onCreated?: (group: GroupDetailView) => void;
}

export const CreateGroupModal: React.FC<CreateGroupModalProps> = ({
  visible,
  onClose,
  onCreated,
}) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const { data: connectionsData } = useConnections();

  const [name, setName] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [category, setCategory] = useState<GroupCategory>(GroupCategory.FRIENDS);
  const [currency, setCurrency] = useState('INR');
  const [simplifyDebts, setSimplifyDebts] = useState(false);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [selectedUsersMap, setSelectedUsersMap] = useState<
    Record<string, { displayName: string; username?: string | null; avatarUrl?: string | null }>
  >({});
  const [friendsDropdownOpen, setFriendsDropdownOpen] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestPhone, setGuestPhone] = useState('+91 ');
  const [guests, setGuests] = useState<
    Array<{ displayName: string; email?: string; phoneNumber?: string }>
  >([]);
  const [userQuery, setUserQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicUserSummary[]>([]);
  const [contacts, setContacts] = useState<
    Array<{
      recordID: string;
      displayName: string;
      phone: string | null;
      email: string | null;
      phones: string[];
      emails: string[];
    }>
  >([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactsPermission, setContactsPermission] = useState<
    'unknown' | 'granted' | 'denied' | 'blocked'
  >('unknown');
  const [matchedByContactId, setMatchedByContactId] = useState<Record<string, PublicUserSummary>>({});
  const [submitting, setSubmitting] = useState(false);

  const loadDeviceContacts = useCallback(async () => {
    setContactsLoading(true);
    try {
      let granted = true;
      let blocked = false;
      if (Platform.OS === 'android') {
        const already = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
        );
        if (!already) {
          const res = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
          );
          granted = res === PermissionsAndroid.RESULTS.GRANTED;
          blocked = res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN;
        }
      } else {
        const ContactsMod = require('react-native-contacts');
        const Contacts = ContactsMod.default ?? ContactsMod;
        const perm = await Contacts.requestPermission();
        granted = perm === 'authorized'||perm==='limited';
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
      const rawList = await Contacts.getAllWithoutPhotos();
      const normalized = (Array.isArray(rawList) ? rawList : [])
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
          };
        })
        .filter((ct) => ct.phone || ct.email)
        .sort((a, b) => a.displayName.localeCompare(b.displayName));

      setContacts(normalized);

      if (normalized.length > 0) {
        const payload = normalized.map((ct) => ({
          contactId: ct.recordID,
          phones: ct.phones,
          emails: ct.emails,
        }));
        socialApi
          .matchContacts(payload)
          .then((matches) => setMatchedByContactId(matches))
          .catch(() => {});
      }
    } catch {
      setContactsPermission('denied');
    } finally {
      setContactsLoading(false);
    }
  }, []);

  useEffect(()=>{if(!visible){setContacts([]);setMatchedByContactId({});setContactsPermission('unknown')}},[visible]);

  useEffect(() => {
    if (!visible) return;
    const q = userQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await socialApi.searchUsers(q, undefined, 10);
        setSearchResults(res.items);
      } catch {
        // ignore transient search errors
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [userQuery, visible]);

  const toggleUser = (
    uid: string,
    meta?: { displayName: string; username?: string | null; avatarUrl?: string | null },
  ) => {
    setSelectedUserIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
    if (meta) {
      setSelectedUsersMap((prev) => ({ ...prev, [uid]: meta }));
    }
  };

  const handleAddGuest = () => {
    const trimmed = guestName.trim();
    if (!trimmed) {
      toast.error('Enter a guest name.', 'Missing Name');
      return;
    }
    if (!GUEST_EMAIL_RE.test(guestEmail.trim())) {
      toast.error('Enter a valid email address.', 'Check email');
      return;
    }
    if (!GUEST_PHONE_RE.test(guestPhone.trim())) {
      toast.error('Enter a valid mobile number.', 'Check mobile number');
      return;
    }
    setGuests((prev) => [
      ...prev,
      {
        displayName: trimmed,
        email: guestEmail.trim(),
        phoneNumber: guestPhone.trim(),
      },
    ]);
    setGuestName('');
    setGuestEmail('');
    setGuestPhone('+91 ');
  };

  const resetForm = () => {
    setName('');
    setBannerUrl('');
    setImageUrl('');
    setPhotoError(null);
    setCategory(GroupCategory.FRIENDS);
    setCurrency('INR');
    setSimplifyDebts(false);
    setSelectedUserIds([]);
    setSelectedUsersMap({});
    setFriendsDropdownOpen(false);
    setGuestName('');
    setGuestEmail('');
    setGuestPhone('');
    setGuests([]);
    setUserQuery('');
    setSearchResults([]);
  };

  const handleCreate = async () => {
    if (submitting) return;
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error('Please enter a group name.', 'Missing Name');
      return;
    }
    setSubmitting(true);
    try {
      const created = await groupsApi.createGroup({
        name: trimmed,
        imageUrl: imageUrl || undefined,
        bannerUrl: bannerUrl || undefined,
        category,
        currency,
        simplifyDebts,
        memberUserIds: selectedUserIds,
        guestMembers: guests.length > 0 ? guests : undefined,
      });
      invalidateAllGroupsFinancialViews(created.id);
      toast.success(`Group "${created.name}" created.`, 'Group Created');
      resetForm();
      onClose();
      onCreated?.(created);
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'create group');
      toast.error(message, title);
    } finally {
      setSubmitting(false);
    }
  };

  const connections = useMemo(()=>connectionsData?.items??[],[connectionsData]);
  const connectionIdsSet = useMemo(
    () => new Set(connections.map((conn) => conn.userId)),
    [connections],
  );
  const normalizedQuery = userQuery.trim().toLowerCase();
  const filteredConnections = useMemo(() => {
    if (!normalizedQuery) return connections;
    const cleanQ = normalizedQuery.replace(/^@+/, '');
    return connections.filter(
      (conn) =>
        conn.displayName.toLowerCase().includes(normalizedQuery) ||
        (conn.username ?? '').toLowerCase().includes(cleanQ),
    );
  }, [connections, normalizedQuery]);

  const nonFriendSearchResults = useMemo(
    () => searchResults.filter((u) => !connectionIdsSet.has(u.id)),
    [searchResults, connectionIdsSet],
  );

  const filteredContacts = useMemo(() => {
    if (!normalizedQuery) return contacts.slice(0, 25);
    return contacts
      .filter(
        (ct) =>
          ct.displayName.toLowerCase().includes(normalizedQuery) ||
          (ct.email ?? '').toLowerCase().includes(normalizedQuery) ||
          (ct.phone ?? '').toLowerCase().includes(normalizedQuery),
      )
      .slice(0, 25);
  }, [contacts, normalizedQuery]);

  // Unified non-friend Artha users: combine @username search results + matched contacts
  const unifiedNonFriendUsers = useMemo(() => {
    const map = new Map<string, PublicUserSummary>();
    for (const u of nonFriendSearchResults) {
      map.set(u.id, u);
    }
    for (const ct of filteredContacts) {
      const matched = matchedByContactId[ct.recordID];
      if (matched && !connectionIdsSet.has(matched.id) && !map.has(matched.id)) {
        map.set(matched.id, matched);
      }
    }
    return Array.from(map.values());
  }, [nonFriendSearchResults, filteredContacts, matchedByContactId, connectionIdsSet]);

  const unmatchedFilteredContacts = useMemo(
    () => filteredContacts.filter((ct) => !matchedByContactId[ct.recordID]),
    [filteredContacts, matchedByContactId],
  );

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="84%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader title="Create Group" onBack={onClose} />

        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48 }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[s.card, { gap: 12 }]}>
            <Text style={s.sectionTitle}>Group Info</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <TouchableOpacity
                delayPressIn={0}
                activeOpacity={0.8}
                accessibilityLabel="Pick group photo"
                onPress={async () => {
                  setPhotoError(null);
                  const res = await pickGroupPhotoDataUrl();
                  if (res.status === 'picked') {
                    setImageUrl(res.dataUrl);
                  } else if (res.status === 'error') {
                    setPhotoError(res.message);
                    toast.error(res.message, res.title);
                  }
                }}
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 16,
                  overflow: 'hidden',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {imageUrl ? (
                  <Image
                    source={{ uri: imageUrl }}
                    style={{ width: 56, height: 56 }}
                    resizeMode="cover"
                  />
                ) : (
                  <GroupDefaultIcon category={category} size={56} borderRadius={16} iconSize={24} />
                )}
              </TouchableOpacity>
              <View style={{ flex: 1, gap: 4 }}>
                <TouchableOpacity
                  delayPressIn={0}
                  onPress={async () => {
                    setPhotoError(null);
                    const res = await pickGroupPhotoDataUrl();
                    if (res.status === 'picked') {
                      setImageUrl(res.dataUrl);
                    } else if (res.status === 'error') {
                      setPhotoError(res.message);
                      toast.error(res.message, res.title);
                    }
                  }}
                >
                  <Text style={{ fontSize: 13.5, fontWeight: '700', color: getSurfaces(isDark).ink }}>
                    {imageUrl ? 'Change group photo' : 'Add group photo'}
                  </Text>
                </TouchableOpacity>
                {imageUrl ? (
                  <TouchableOpacity
                    delayPressIn={0}
                    onPress={() => {
                      setImageUrl('');
                      setPhotoError(null);
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '600', color: c.negative }}>
                      Remove photo
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={{ fontSize: 12, color: c.textMuted }}>
                    Optional · JPG or PNG
                  </Text>
                )}
              </View>
            </View>
            {photoError ? (
              <Text style={{ fontSize: 12, fontWeight: '600', color: c.negative }}>
                {photoError}
              </Text>
            ) : null}
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Group name (e.g., Goa Trip, Flat 402)"
              placeholderTextColor={c.textMuted}
              style={s.input}
            />
            <TouchableOpacity
              delayPressIn={0}
              activeOpacity={0.82}
              onPress={async () => {
                const result = await pickGroupPhotoDataUrl();
                if (result.status === 'picked') setBannerUrl(result.dataUrl);
                else if (result.status === 'error') toast.error(result.message, result.title);
              }}
              accessibilityLabel={bannerUrl ? 'Change group banner' : 'Add group banner'}
              style={{
                height: 108,
                borderRadius: 16,
                overflow: 'hidden',
                borderWidth: bannerUrl ? 0 : 1.5,
                borderStyle: 'dashed',
                borderColor: c.border,
                backgroundColor: getSurfaces(isDark).card,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {bannerUrl ? (
                <>
                  <Image
                    source={{ uri: bannerUrl }}
                    style={{ width: '100%', height: '100%' }}
                    resizeMode="cover"
                  />
                  <View
                    style={{
                      position: 'absolute',
                      right: 10,
                      bottom: 10,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 999,
                      backgroundColor: 'rgba(0,0,0,0.62)',
                    }}
                  >
                    <AppIcon name="Pencil" size={13} color="#FFFFFF" />
                    <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' }}>
                      Change banner
                    </Text>
                  </View>
                </>
              ) : (
                <View style={{ alignItems: 'center', gap: 6 }}>
                  <AppIcon name="Plus" size={22} color={c.accent} />
                  <Text style={{ color: c.accent, fontWeight: '700', fontSize: 14 }}>
                    Add group banner
                  </Text>
                </View>
              )}
            </TouchableOpacity>
            {bannerUrl ? (
              <TouchableOpacity
                delayPressIn={0}
                onPress={() => setBannerUrl('')}
                style={{ alignSelf: 'flex-end', minHeight: 36, justifyContent: 'center', paddingHorizontal: 4 }}
              >
                <Text style={{ color: c.textMuted, fontSize: 13, fontWeight: '600' }}>
                  Remove banner
                </Text>
              </TouchableOpacity>
            ) : null}

            <Text style={[s.sectionTitle, { marginTop: 4 }]}>Category</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {CATEGORIES.map((cat) => {
                const active = category === cat;
                const meta = GROUP_CATEGORY_META[cat];
                return (
                  <TouchableOpacity
                    key={cat}
                    onPress={() => setCategory(cat)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 12,
                      backgroundColor: active
                        ? c.accent
                        : isDark
                        ? c.midnightSubtle
                        : c.backgroundSecondary,
                    }}
                    delayPressIn={0}
                  >
                    <AppIcon
                      name={meta.icon}
                      size={14}
                      color={active ? c.onAccent : c.textPrimary}
                    />
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: '600',
                        color: active ? c.onAccent : c.textPrimary,
                      }}
                    >
                      {meta.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={[s.sectionTitle, { marginTop: 4 }]}>Default Currency</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {CURRENCIES.map((cur) => {
                const active = currency === cur;
                return (
                  <TouchableOpacity
                    key={cur}
                    onPress={() => setCurrency(cur)}
                    style={{
                      paddingHorizontal: 14,
                      paddingVertical: 8,
                      borderRadius: 10,
                      backgroundColor: active
                        ? c.accent
                        : isDark
                        ? c.midnightSubtle
                        : c.backgroundSecondary,
                    }}
                    delayPressIn={0}
                  >
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: '700',
                        color: active ? c.onAccent : c.textPrimary,
                      }}
                    >
                      {cur}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

          </View>

          {/* Add Friends Dropdown (Friends + Non-Friend Search via @username or Contacts) */}
          <View style={[s.card, { gap: 10 }]}>
            <TouchableOpacity
              onPress={() => setFriendsDropdownOpen((prev) => !prev)}
              activeOpacity={0.7}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingVertical: 4,
              }}
              delayPressIn={0}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <AppIcon name="Users" size={18} color={c.accent} />
                <Text style={s.sectionTitle}>
                  Add Friends ({selectedUserIds.length} selected)
                </Text>
              </View>
              <AppIcon
                name={friendsDropdownOpen ? 'ChevronUp' : 'ChevronDown'}
                size={18}
                color={c.textMuted}
              />
            </TouchableOpacity>

            {selectedUserIds.length > 0 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {selectedUserIds.map((uid) => {
                  const conn = connections.find((x) => x.userId === uid);
                  const meta = selectedUsersMap[uid] ?? conn;
                  const label = meta?.displayName || 'Member';
                  return (
                    <TouchableOpacity
                      key={uid}
                      onPress={() => toggleUser(uid)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 16,
                        backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                      }}
                      delayPressIn={0}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '600', color: c.textPrimary }}>
                        {label}
                      </Text>
                      <AppIcon name="X" size={13} color={c.textMuted} />
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}

            {friendsDropdownOpen ? (
              <View style={{ gap: 10, marginTop: 4 }}>
                <TextInput
                  value={userQuery}
                  onChangeText={setUserQuery}
                  placeholder="Search friends, @username, or contacts..."
                  placeholderTextColor={c.textMuted}
                  style={s.input}
                  autoCapitalize="none"
                />

                {/* Existing Friends */}
                {filteredConnections.length > 0 ? (
                  <View style={{ gap: 6 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: c.textMuted }}>
                      Your Friends
                    </Text>
                    {filteredConnections.map((conn) => {
                      const selected = selectedUserIds.includes(conn.userId);
                      return (
                        <TouchableOpacity
                          key={conn.userId}
                          onPress={() =>
                            toggleUser(conn.userId, {
                              displayName: conn.displayName,
                              username: conn.username,
                              avatarUrl: conn.avatarUrl,
                            })
                          }
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingVertical: 6,
                          }}
                          delayPressIn={0}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                            <Avatar name={conn.displayName} avatarUrl={conn.avatarUrl} size={32} />
                            <View>
                              <Text style={{ fontSize: 14, fontWeight: '600', color: c.textPrimary }}>
                                {conn.displayName}
                              </Text>
                              {conn.username ? (
                                <Text style={{ fontSize: 12, color: c.textMuted }}>
                                  @{conn.username}
                                </Text>
                              ) : null}
                            </View>
                          </View>
                          <AppIcon
                            name={selected ? 'CheckCircle2' : 'Plus'}
                            size={20}
                            color={selected ? c.positive : c.textMuted}
                          />
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : null}

                {/* Unified Search Results: Non-Friends on Artha (@username + matched contacts) */}
                {unifiedNonFriendUsers.length > 0 ? (
                  <View style={{ gap: 6, marginTop: 4 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: c.textMuted }}>
                      On Artha (Not Friended)
                    </Text>
                    {unifiedNonFriendUsers.map((u) => {
                      const selected = selectedUserIds.includes(u.id);
                      return (
                        <TouchableOpacity
                          key={u.id}
                          onPress={() =>
                            toggleUser(u.id, {
                              displayName: u.displayName,
                              username: u.username,
                              avatarUrl: u.avatarUrl,
                            })
                          }
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingVertical: 6,
                          }}
                          delayPressIn={0}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                            <Avatar name={u.displayName} avatarUrl={u.avatarUrl} size={32} />
                            <View>
                              <Text style={{ fontSize: 14, fontWeight: '600', color: c.textPrimary }}>
                                {u.displayName}
                              </Text>
                              {u.username ? (
                                <Text style={{ fontSize: 12, color: c.textMuted }}>
                                  @{u.username}
                                </Text>
                              ) : null}
                            </View>
                          </View>
                          <AppIcon
                            name={selected ? 'CheckCircle2' : 'Plus'}
                            size={20}
                            color={selected ? c.positive : c.textMuted}
                          />
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : null}

                {/* Unmatched Contacts (Not on Artha yet -> Add as Guest) */}
                {contactsLoading ? (
                  <CompactListSkeleton count={3} />
                ) : contactsPermission !== 'granted' ? (
                  <TouchableOpacity
                    onPress={loadDeviceContacts}
                    style={[s.secondaryBtn, { paddingVertical: 8 }]}
                    delayPressIn={0}
                  >
                    <AppIcon name="UserPlus" size={15} color={c.textPrimary} />
                    <Text style={[s.secondaryBtnText, { fontSize: 12 }]}>
                      Match contact numbers and add guests
                    </Text>
                  </TouchableOpacity>
                ) : unmatchedFilteredContacts.length > 0 && normalizedQuery.length > 0 ? (
                  <View style={{ gap: 6, marginTop: 4 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: c.textMuted }}>
                      From Contacts (Not on Artha — Add as Guest)
                    </Text>
                    {unmatchedFilteredContacts.map((ct) => (
                      <View
                        key={ct.recordID}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          paddingVertical: 6,
                          gap: 8,
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 14, fontWeight: '600', color: c.textPrimary }}>
                            {ct.displayName}
                          </Text>
                          <Text style={{ fontSize: 12, color: c.textMuted }} numberOfLines={1}>
                            {[ct.email, ct.phone].filter(Boolean).join(' · ')}
                          </Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => {
                            setGuests((prev) => [
                              ...prev,
                              {
                                displayName: ct.displayName,
                                email: ct.email ?? undefined,
                                phoneNumber: ct.phone ?? undefined,
                              },
                            ]);
                            toast.success(
                              `Added ${ct.displayName} as a guest. They will auto-link if they join Artha.`,
                              'Guest Added',
                            );
                          }}
                          style={[s.secondaryBtn, { paddingVertical: 5, paddingHorizontal: 10 }]}
                          delayPressIn={0}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '700', color: c.accent }}>
                            + Guest
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>

          {/* Add Guest Members */}
          <View style={[s.card, { gap: 10 }]}>
            <Text style={s.sectionTitle}>Add Guest Members</Text>
            <Text style={{ fontSize: 12, color: c.textMuted }}>
              When they join Artha with this email or number, they'll take over their place in the group.
            </Text>
            <TextInput
              value={guestName}
              onChangeText={setGuestName}
              placeholder="Guest name"
              placeholderTextColor={c.textMuted}
              style={s.input}
            />
            <TextInput
              value={guestEmail}
              onChangeText={setGuestEmail}
              placeholder="Email (required)"
              placeholderTextColor={c.textMuted}
              style={s.input}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <PhoneNumberInput
              value={guestPhone}
              onChangeText={setGuestPhone}
              placeholder="Mobile number (required)"
            />
            <TouchableOpacity onPress={handleAddGuest} style={s.secondaryBtn} delayPressIn={0}>
              <AppIcon name="UserPlus" size={16} color={c.textPrimary} />
              <Text style={s.secondaryBtnText}>Add Guest</Text>
            </TouchableOpacity>
            {guests.map((g, idx) => (
              <View
                key={`${g.displayName}-${idx}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingVertical: 4,
                }}
              >
                <Text style={{ fontSize: 13, color: c.textPrimary, flex: 1 }}>
                  {g.displayName}
                  {g.email || g.phoneNumber
                    ? ` (${[g.email, g.phoneNumber].filter(Boolean).join(' · ')})`
                    : ' (Guest)'}
                </Text>
                <TouchableOpacity
                  onPress={() => setGuests((prev) => prev.filter((_, i) => i !== idx))}
                  delayPressIn={0}
                >
                  <AppIcon name="X" size={16} color={c.negative} />
                </TouchableOpacity>
              </View>
            ))}
          </View>

          <TouchableOpacity
            onPress={handleCreate}
            disabled={submitting}
            style={[s.primaryBtn, submitting && { opacity: 0.6 }]}
            delayPressIn={0}
          >
            <Text style={s.primaryBtnText}>{submitting ? 'Creating...' : 'Create Group'}</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 2. Edit Group Modal
// ---------------------------------------------------------------------------

interface EditGroupModalProps {
  visible: boolean;
  group: GroupDetailView | null;
  onClose: () => void;
}

export const EditGroupModal: React.FC<EditGroupModalProps> = ({ visible, group, onClose }) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [name, setName] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [category, setCategory] = useState<GroupCategory>(GroupCategory.FRIENDS);
  const [currency, setCurrency] = useState('INR');
  const [simplifyDebts, setSimplifyDebts] = useState(false);
  const [saving, setSaving] = useState(false);

  const wasVisibleRef = React.useRef(false);
  const editedGroupIdRef = React.useRef<string | null>(null);

  useEffect(() => {
    const justOpened = visible && !wasVisibleRef.current;
    const switchedGroup = group?.id !== editedGroupIdRef.current;
    wasVisibleRef.current = visible;
    if (!visible) {
      editedGroupIdRef.current = null;
      setPhotoError(null);
      return;
    }
    if (group && (justOpened || switchedGroup)) {
      editedGroupIdRef.current = group.id;
      setName(group.name);
      setBannerUrl(group.bannerUrl ?? '');
      setImageUrl(group.imageUrl ?? '');
      setPhotoError(null);
      setCategory(group.category);
      setCurrency(group.currency);
      setSimplifyDebts(group.simplifyDebts);
    }
  }, [group, visible]);

  const handlePickPhoto = async () => {
    setPhotoError(null);
    const res = await pickGroupPhotoDataUrl();
    if (res.status === 'picked') {
      setImageUrl(res.dataUrl);
    } else if (res.status === 'error') {
      setPhotoError(res.message);
      toast.error(res.message, res.title);
    }
  };

  const handleSave = async () => {
    if (!group || saving) return;
    if (!name.trim()) {
      toast.error('Group name cannot be empty.', 'Invalid Name');
      return;
    }
    setSaving(true);
    try {
      await groupsApi.updateGroup(group.id, {
        name: name.trim(),
        imageUrl: imageUrl.trim() || null,
        bannerUrl: bannerUrl.trim() || null,
        category,
        currency,
        simplifyDebts,
      });
      invalidateAllGroupsFinancialViews(group.id);
      toast.success('Group details updated.', 'Saved');
      onClose();
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'update group');
      toast.error(message, title);
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="84%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader title="Edit Group" onBack={onClose} />
        <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
          <View style={[s.card, { gap: 12 }]}>
            <Text style={s.sectionTitle}>Details</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <TouchableOpacity
                delayPressIn={0}
                activeOpacity={0.8}
                accessibilityLabel="Pick group photo"
                onPress={handlePickPhoto}
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 16,
                  overflow: 'hidden',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {imageUrl ? (
                  <Image
                    source={{ uri: imageUrl }}
                    style={{ width: 56, height: 56 }}
                    resizeMode="cover"
                  />
                ) : (
                  <GroupDefaultIcon category={category} size={56} borderRadius={16} iconSize={24} />
                )}
              </TouchableOpacity>
              <View style={{ flex: 1, gap: 4 }}>
                <TouchableOpacity delayPressIn={0} onPress={handlePickPhoto}>
                  <Text style={{ fontSize: 13.5, fontWeight: '700', color: getSurfaces(isDark).ink }}>
                    {imageUrl ? 'Change group photo' : 'Add group photo'}
                  </Text>
                </TouchableOpacity>
                {imageUrl ? (
                  <TouchableOpacity
                    delayPressIn={0}
                    onPress={() => {
                      setImageUrl('');
                      setPhotoError(null);
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '600', color: c.negative }}>
                      Remove photo
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={{ fontSize: 12, color: c.textMuted }}>
                    JPG or PNG, resized automatically
                  </Text>
                )}
              </View>
            </View>
            {photoError ? (
              <Text style={{ fontSize: 12, fontWeight: '600', color: c.negative }}>
                {photoError}
              </Text>
            ) : null}
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Group name"
              placeholderTextColor={c.textMuted}
              style={s.input}
            />
            <TouchableOpacity
              delayPressIn={0}
              activeOpacity={0.82}
              onPress={async () => {
                const result = await pickGroupPhotoDataUrl();
                if (result.status === 'picked') setBannerUrl(result.dataUrl);
                else if (result.status === 'error') toast.error(result.message, result.title);
              }}
              accessibilityLabel={bannerUrl ? 'Change group banner' : 'Add group banner'}
              style={{
                height: 108,
                borderRadius: 16,
                overflow: 'hidden',
                borderWidth: bannerUrl ? 0 : 1.5,
                borderStyle: 'dashed',
                borderColor: c.border,
                backgroundColor: getSurfaces(isDark).card,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {bannerUrl ? (
                <>
                  <Image
                    source={{ uri: bannerUrl }}
                    style={{ width: '100%', height: '100%' }}
                    resizeMode="cover"
                  />
                  <View
                    style={{
                      position: 'absolute',
                      right: 10,
                      bottom: 10,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 999,
                      backgroundColor: 'rgba(0,0,0,0.62)',
                    }}
                  >
                    <AppIcon name="Pencil" size={13} color="#FFFFFF" />
                    <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' }}>
                      Change banner
                    </Text>
                  </View>
                </>
              ) : (
                <View style={{ alignItems: 'center', gap: 6 }}>
                  <AppIcon name="Plus" size={22} color={c.accent} />
                  <Text style={{ color: c.accent, fontWeight: '700', fontSize: 14 }}>
                    Add group banner
                  </Text>
                </View>
              )}
            </TouchableOpacity>
            {bannerUrl ? (
              <TouchableOpacity
                delayPressIn={0}
                onPress={() => setBannerUrl('')}
                style={{ alignSelf: 'flex-end', minHeight: 36, justifyContent: 'center', paddingHorizontal: 4 }}
              >
                <Text style={{ color: c.textMuted, fontSize: 13, fontWeight: '600' }}>
                  Remove banner
                </Text>
              </TouchableOpacity>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {CATEGORIES.map((cat) => {
                const active = category === cat;
                const meta = GROUP_CATEGORY_META[cat];
                return (
                  <TouchableOpacity
                    key={cat}
                    onPress={() => setCategory(cat)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 10,
                      backgroundColor: active
                        ? c.accent
                        : isDark
                        ? c.midnightSubtle
                        : c.backgroundSecondary,
                    }}
                    delayPressIn={0}
                  >
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: '600',
                        color: active ? c.onAccent : c.textPrimary,
                      }}
                    >
                      {meta.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <TouchableOpacity
            onPress={handleSave}
            disabled={saving}
            style={[s.primaryBtn, saving && { opacity: 0.6 }]}
            delayPressIn={0}
          >
            <Text style={s.primaryBtnText}>{saving ? 'Saving...' : 'Save Changes'}</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 3. Group Members & Add Members Modals
// ---------------------------------------------------------------------------

interface GroupMembersModalProps {
  visible: boolean;
  group: GroupDetailView | null;
  currentUserId: string;
  onClose: () => void;
  onOpenAddMembers: () => void;
}

export const GroupMembersModal: React.FC<GroupMembersModalProps> = ({
  visible,
  group,
  currentUserId,
  onClose,
  onOpenAddMembers,
}) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!group) return null;
  const isOwner = group.myRole === GroupRole.OWNER;
  const canManage = isOwner || group.myRole === GroupRole.ADMIN;

  const handleRemoveMember = async (member: GroupMemberView) => {
    const ok = await alert.confirm({
      title: `Remove ${member.displayName}?`,
      message: 'Members with unsettled balances cannot be removed until settled.',
      confirmText: 'Remove',
      cancelText: 'Cancel',
      type: 'danger',
    });
    if (!ok) return;
    setBusyId(member.id);
    try {
      if (!member.userId) return;
      await groupsApi.removeMember(group.id, member.userId);
      invalidateAllGroupsFinancialViews(group.id);
      toast.success(`${member.displayName} removed from group.`, 'Member Removed');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'remove member');
      toast.error(message, title);
    } finally {
      setBusyId(null);
    }
  };

  const handleTransferOwnership = async (member: GroupMemberView) => {
    const ok = await alert.confirm({
      title: `Transfer ownership to ${member.displayName}?`,
      message: 'You will become an Admin and they will become the Group Owner.',
      confirmText: 'Transfer',
      cancelText: 'Cancel',
      type: 'warning',
    });
    if (!ok) return;
    setBusyId(member.id);
    try {
      if (!member.userId) return;
      await groupsApi.transferOwnership(group.id, member.userId);
      invalidateAllGroupsFinancialViews(group.id);
      toast.success(`Ownership transferred to ${member.displayName}.`, 'Ownership Transferred');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'transfer ownership');
      toast.error(message, title);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleAdmin = async (member: GroupMemberView) => {
    const nextRole = member.role === GroupRole.ADMIN ? GroupRole.MEMBER : GroupRole.ADMIN;
    setBusyId(member.id);
    try {
      if (!member.userId) return;
      await groupsApi.updateMemberRole(group.id, member.userId, nextRole);
      invalidateAllGroupsFinancialViews(group.id);
      toast.success(`${member.displayName} is now ${nextRole}.`, 'Role Updated');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'update member role');
      toast.error(message, title);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="84%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader
          title="Group Members"
          subtitle={`${group.members.length} members`}
          onBack={onClose}
          rightElement={
            canManage ? (
              <TouchableOpacity
                onPress={onOpenAddMembers}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 10,
                  backgroundColor: c.accent,
                }}
                delayPressIn={0}
              >
                <Text style={{ color: c.onAccent, fontWeight: '700', fontSize: 13 }}>+ Add</Text>
              </TouchableOpacity>
            ) : null
          }
        />

        <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }}>
          {group.members.map((m) => {
            const isSelf = m.userId === currentUserId;
            const isBusy = busyId === m.id;
            return (
              <View key={m.id} style={[s.card, { gap: 10 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                    <Avatar
                      name={m.displayName}
                      avatarUrl={m.avatarUrl}
                      isGuest={m.isGuest}
                      size={40}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }}>
                        {m.displayName} {isSelf ? '(You)' : ''}
                      </Text>
                      <Text style={{ fontSize: 12, color: c.textMuted }}>
                        {m.role}
                        {m.isGuest ? ' • Guest' : m.username ? ` • @${m.username}` : ''}
                      </Text>
                    </View>
                  </View>

                  <View style={{ alignItems: 'flex-end' }}>
                    {m.netBalancesByCurrency.length === 0 ? (
                      <Text style={{ fontSize: 12, color: c.textMuted }}>Settled</Text>
                    ) : (
                      m.netBalancesByCurrency.map((b) => (
                        <Text
                          key={b.currency}
                          style={{
                            fontSize: 13,
                            fontWeight: '700',
                            color: b.amountMinor.startsWith('-') ? c.negative : c.positive,
                          }}
                        >
                          {formatPaise(b.amountMinor, {
                            currencySymbol: getCurrencySymbol(b.currency),
                            showSign: true,
                          })}
                        </Text>
                      ))
                    )}
                  </View>
                </View>

                {!isSelf && canManage && m.role !== GroupRole.OWNER ? (
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    {isOwner && !m.isGuest ? (
                      <>
                        <TouchableOpacity
                          onPress={() => handleToggleAdmin(m)}
                          disabled={isBusy}
                          style={[s.secondaryBtn, { paddingVertical: 7, paddingHorizontal: 10 }]}
                          delayPressIn={0}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '600', color: c.textPrimary }}>
                            {m.role === GroupRole.ADMIN ? 'Make Member' : 'Make Admin'}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => handleTransferOwnership(m)}
                          disabled={isBusy}
                          style={[s.secondaryBtn, { paddingVertical: 7, paddingHorizontal: 10 }]}
                          delayPressIn={0}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '600', color: c.textPrimary }}>
                            Transfer Owner
                          </Text>
                        </TouchableOpacity>
                      </>
                    ) : null}
                    {/* Guests stay until they claim their place or are settled. */}
                    {!m.isGuest ? (
                      <TouchableOpacity
                        onPress={() => handleRemoveMember(m)}
                        disabled={isBusy}
                        style={[s.secondaryBtn, { paddingVertical: 7, paddingHorizontal: 10 }]}
                        delayPressIn={0}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '600', color: c.negative }}>
                          Remove
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 4. Add Members Modal (Connections, Search, Invite Link, Guest)
// ---------------------------------------------------------------------------

interface AddMembersModalProps {
  visible: boolean;
  groupId: string | null;
  existingUserIds: string[];
  onClose: () => void;
}

export const AddMembersModal: React.FC<AddMembersModalProps> = ({
  visible,
  groupId,
  existingUserIds,
  onClose,
}) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const { data: connectionsData } = useConnections();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicUserSummary[]>([]);
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestPhone, setGuestPhone] = useState('+91 ');
  const {user}=useAuth();
  const [invitePhone,setInvitePhone]=useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [joinCode, setJoinCode] = useState<import('../../api/groupsTypes').JoinCodeView | null>(null);
  const [joinCodeLoading, setJoinCodeLoading] = useState(false);
  const [groupName, setGroupName] = useState('this group');

  useEffect(() => {
    if (!visible) return;
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await socialApi.searchUsers(q, undefined, 15);
        setResults(res.items);
      } catch {}
    }, 350);
    return () => clearTimeout(timer);
  }, [query, visible]);

  useEffect(() => {
    if (!visible || !groupId) return;
    let active = true;
    setJoinCodeLoading(true);
    Promise.all([groupsApi.getJoinCode(groupId), groupsApi.getGroup(groupId)])
      .then(([code, group]) => {
        if (!active) return;
        setJoinCode(code);
        setGroupName(group.name);
      })
      .catch((err) => {
        if (active) toast.error(describeApiError(err, 'load join code').message, 'Join code');
      })
      .finally(() => {
        if (active) setJoinCodeLoading(false);
      });
    return () => {
      active = false;
    };
  }, [visible, groupId]);

  if (!groupId) return null;

  const availableConnections = (connectionsData?.items ?? []).filter(
    (conn) => !existingUserIds.includes(conn.userId),
  );

  const handleAddUser = async (userId: string, label: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await groupsApi.addMember(groupId, { userId });
      invalidateAllGroupsFinancialViews(groupId);
      toast.success(`Added ${label} to the group.`, 'Member Added');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'add member');
      toast.error(message, title);
    } finally {
      setBusy(false);
    }
  };

  const handleAddGuest = async () => {
    if (!guestName.trim() || busy) return;
    if (!GUEST_EMAIL_RE.test(guestEmail.trim())) {
      toast.error('Enter a valid email address.', 'Check email');
      return;
    }
    if (!GUEST_PHONE_RE.test(guestPhone.trim())) {
      toast.error('Enter a valid mobile number.', 'Check mobile number');
      return;
    }
    setBusy(true);
    try {
      const added = await groupsApi.addGuest(groupId, {
        displayName: guestName.trim(),
        email: guestEmail.trim(),
        phoneNumber: guestPhone.trim(),
      });
      invalidateAllGroupsFinancialViews(groupId);
      if (!added.autoLinked) {
        toast.success(`Added guest "${guestName.trim()}".`, 'Guest Added');
      } else {
        toast.success(
          "They're already on Artha — added to the group.",
          'Member Linked',
        );
      }
      setGuestName('');
      setGuestEmail('');
      setGuestPhone('+91 ');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'add guest');
      toast.error(message, title);
    } finally {
      setBusy(false);
    }
  };

  const handleShareInviteLink = async () => {
    try {
      if(busy)return;
      const phone=normalizePhoneE164(invitePhone);
      if(invitePhone&&!phone)throw new Error('Invalid phone number');
      setBusy(true);
      const group=await groupsApi.getGroup(groupId);
      const {shareUrl}=await groupsApi.createInviteLink(groupId);
      const input={groupName:group.name,memberCount:group.memberCount,inviterName:user?.displayName??'A friend',groupInvitationUrl:shareUrl,recipientPhoneE164:phone??undefined};
      if(!(await openGroupInvitation(input)).ok&&phone)await shareMessage(buildGroupInvitationMessage(input));
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'generate invite link');
      toast.error(message, title);
    }finally{setBusy(false)}
  };

  const handleInviteByEmail = async () => {
    if (!inviteEmail.trim()) return;
    setBusy(true);
    try {
      await groupsApi.createInvitation(groupId, { email: inviteEmail.trim() });
      setInviteEmail('');
      invalidateAllGroupsFinancialViews(groupId);
      toast.success('Invitation sent!', 'Invited');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'send invitation');
      toast.error(message, title);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyJoinCode = async () => {
    if (!joinCode) return;
    if (await copyMessage(joinCode.code)) toast.success('Join code copied.', 'Copied');
    else toast.error('Could not copy the code. You can share it instead.', 'Copy failed');
  };

  const handleShareJoinCode = async () => {
    if (!joinCode) return;
    await Share.share({
      message: `Join my group '${groupName}' on Artha with code ${joinCode.code}`,
    });
  };

  const handleRotateJoinCode = async () => {
    if (!groupId || busy) return;
    const ok = await alert.confirm({
      title: 'Get a new join code?',
      message: 'The old code will stop working for anyone who has not joined yet.',
      confirmText: 'Get new code',
      cancelText: 'Keep this code',
      type: 'warning',
    });
    if (!ok) return;
    setBusy(true);
    try {
      setJoinCode(await groupsApi.rotateJoinCode(groupId));
      toast.success('A new join code is ready.', 'Code changed');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'rotate join code');
      toast.error(message, title);
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="84%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader title="Add Members" onBack={onClose} />
        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48 }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[s.card, { gap: 12 }]}>
            <Text style={s.sectionTitle}>Three ways to add people</Text>
            <Text style={{ fontSize: 12, color: c.textMuted }}>From friends · Join code · Add a guest</Text>
          </View>

          <View style={[s.card, { gap: 12 }]}>
            <Text style={s.sectionTitle}>Join code</Text>
            {joinCodeLoading ? (
              <CompactListSkeleton count={1} />
            ) : joinCode ? (
              <>
                <Text style={{ fontSize: 30, fontWeight: '800', letterSpacing: 2, color: c.textPrimary, textAlign: 'center' }}>
                  {joinCode.code}
                </Text>
                <Text style={{ fontSize: 12, color: c.textMuted, textAlign: 'center' }}>
                  Share this code with someone who wants to join {groupName}.
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity onPress={handleCopyJoinCode} style={[s.secondaryBtn, { flex: 1 }]} delayPressIn={0}>
                    <Text style={s.secondaryBtnText}>Copy</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={handleShareJoinCode} style={[s.primaryBtn, { flex: 1 }]} delayPressIn={0}>
                    <Text style={s.primaryBtnText}>Share</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity onPress={handleRotateJoinCode} disabled={busy} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }} delayPressIn={0}>
                  <Text style={{ color: c.accent, fontWeight: '700', fontSize: 13 }}>Get a new code</Text>
                </TouchableOpacity>
              </>
            ) : null}
          </View>

          <Text style={s.sectionTitle}>From friends</Text>
          <TextInput style={s.input} keyboardType="phone-pad" placeholder="WhatsApp number (optional)" placeholderTextColor={c.textMuted} value={invitePhone} onChangeText={setInvitePhone}/>
          <TouchableOpacity onPress={handleShareInviteLink} style={s.primaryBtn} delayPressIn={0}>
            <AppIcon name="Link" size={18} color={c.onAccent} />
            <Text style={s.primaryBtnText}>Share Group Invite Link</Text>
          </TouchableOpacity>

          {availableConnections.length > 0 ? (
            <View style={[s.card, { gap: 10 }]}>
              <Text style={s.sectionTitle}>Your Connections</Text>
              {availableConnections.map((conn) => (
                <View
                  key={conn.userId}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Avatar name={conn.displayName} avatarUrl={conn.avatarUrl} size={34} />
                    <Text style={{ fontSize: 14, fontWeight: '600', color: c.textPrimary }}>
                      {conn.displayName}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => handleAddUser(conn.userId, conn.displayName)}
                    disabled={busy}
                    style={[s.secondaryBtn, { paddingVertical: 6, paddingHorizontal: 12 }]}
                    delayPressIn={0}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: c.accent }}>Add</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          ) : null}

          <View style={[s.card, { gap: 10 }]}>
            <Text style={s.sectionTitle}>Search Registered Users</Text>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search @username or name..."
              placeholderTextColor={c.textMuted}
              style={s.input}
              autoCapitalize="none"
            />
            {results
              .filter((u) => !existingUserIds.includes(u.id))
              .map((u) => (
                <View
                  key={u.id}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Avatar name={u.displayName} avatarUrl={u.avatarUrl} size={34} />
                    <Text style={{ fontSize: 14, fontWeight: '600', color: c.textPrimary }}>
                      {u.displayName}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => handleAddUser(u.id, u.displayName)}
                    disabled={busy}
                    style={[s.secondaryBtn, { paddingVertical: 6, paddingHorizontal: 12 }]}
                    delayPressIn={0}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: c.accent }}>Add</Text>
                  </TouchableOpacity>
                </View>
              ))}
          </View>

          <View style={[s.card, { gap: 10 }]}>
            <Text style={s.sectionTitle}>Invite External User by Email</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                value={inviteEmail}
                onChangeText={setInviteEmail}
                placeholder="friend@example.com"
                placeholderTextColor={c.textMuted}
                style={[s.input, { flex: 1 }]}
                autoCapitalize="none"
                keyboardType="email-address"
              />
              <TouchableOpacity
                onPress={handleInviteByEmail}
                disabled={busy}
                style={[s.primaryBtn, { paddingHorizontal: 16 }]}
                delayPressIn={0}
              >
                <Text style={s.primaryBtnText}>Invite</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={[s.card, { gap: 10 }]}>
            <Text style={s.sectionTitle}>Add a guest</Text>
            <TextInput
              value={guestName}
              onChangeText={setGuestName}
              placeholder="Guest display name"
              placeholderTextColor={c.textMuted}
              style={s.input}
            />
            <TextInput
              value={guestEmail}
              onChangeText={setGuestEmail}
              placeholder="Guest email (required)"
              placeholderTextColor={c.textMuted}
              style={s.input}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <PhoneNumberInput
              value={guestPhone}
              onChangeText={setGuestPhone}
              placeholder="Guest mobile number (required)"
            />
            <TouchableOpacity onPress={handleAddGuest} disabled={busy} style={s.secondaryBtn} delayPressIn={0}>
              <Text style={s.secondaryBtnText}>Add Guest Member</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 5. Group Settings Modal
// ---------------------------------------------------------------------------

interface GroupSettingsModalProps {
  visible: boolean;
  group: GroupDetailView | null;
  onClose: () => void;
  onEditGroup: () => void;
  onOpenMembers: () => void;
  onGroupExited: () => void;
}

export const GroupSettingsModal: React.FC<GroupSettingsModalProps> = ({
  visible,
  group,
  onClose,
  onEditGroup,
  onOpenMembers,
  onGroupExited,
}) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [busy, setBusy] = useState(false);

  if (!group) return null;
  const isOwner = group.myRole === GroupRole.OWNER;

  const handleToggleSimplify = async (val: boolean) => {
    try {
      await groupsApi.updateGroup(group.id, { simplifyDebts: val });
      invalidateAllGroupsFinancialViews(group.id);
      toast.success(val ? 'Debt simplification enabled.' : 'Debt simplification disabled.', 'Updated');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'update debt simplification');
      toast.error(message, title);
    }
  };

  const handleArchiveToggle = async () => {
    setBusy(true);
    try {
      if (group.isArchived) {
        await groupsApi.restoreGroup(group.id);
        toast.success('Group restored.', 'Restored');
      } else {
        await groupsApi.archiveGroup(group.id);
        toast.success('Group archived.', 'Archived');
      }
      invalidateAllGroupsFinancialViews(group.id);
      onClose();
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'archive group');
      toast.error(message, title);
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    const ok = await alert.confirm({
      title: `Leave "${group.name}"?`,
      message: 'You can only leave when your balance in this group is ₹0 and ownership is transferred if you are the Owner.',
      confirmText: 'Leave Group',
      cancelText: 'Cancel',
      type: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await groupsApi.leaveGroup(group.id);
      invalidateAllGroupsFinancialViews(group.id);
      toast.info(`You left "${group.name}".`, 'Left Group');
      onClose();
      onGroupExited();
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'leave group');
      toast.error(message, title);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    const ok = await alert.confirm({
      title: `Delete "${group.name}"?`,
      message: 'Groups can only be deleted when all member balances are settled.',
      confirmText: 'Delete',
      cancelText: 'Cancel',
      type: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await groupsApi.deleteGroup(group.id);
      invalidateAllGroupsFinancialViews(group.id);
      toast.success(`Deleted "${group.name}".`, 'Deleted');
      onClose();
      onGroupExited();
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'delete group');
      toast.error(message, title);
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="84%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader title="Group Settings" subtitle={group.name} onBack={onClose} />
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
          <TouchableOpacity
            onPress={() => {
              onClose();
              onEditGroup();
            }}
            style={[s.card, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}
            delayPressIn={0}
          >
            <Text style={{ fontSize: 15, fontWeight: '600', color: c.textPrimary }}>
              Edit Group Details
            </Text>
            <AppIcon name="ChevronRight" size={18} color={c.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              onClose();
              onOpenMembers();
            }}
            style={[s.card, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}
            delayPressIn={0}
          >
            <Text style={{ fontSize: 15, fontWeight: '600', color: c.textPrimary }}>
              Members & Roles ({group.members.length})
            </Text>
            <AppIcon name="ChevronRight" size={18} color={c.textMuted} />
          </TouchableOpacity>

          <View
            style={[
              s.card,
              { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
            ]}
          >
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={{ fontSize: 15, fontWeight: '600', color: c.textPrimary }}>
                Simplify Group Debts
              </Text>
              <Text style={{ fontSize: 12, color: c.textMuted }}>
                Minimizes number of repayments without altering expense history
              </Text>
            </View>
            <Switch
              value={group.simplifyDebts}
              onValueChange={handleToggleSimplify}
              trackColor={{ false: c.border, true: c.positive }}
            />
          </View>

          <TouchableOpacity
            onPress={handleArchiveToggle}
            disabled={busy}
            style={[s.secondaryBtn, { marginTop: 8 }]}
            delayPressIn={0}
          >
            <AppIcon name={group.isArchived ? 'RotateCcw' : 'Archive'} size={16} color={c.textPrimary} />
            <Text style={s.secondaryBtnText}>
              {group.isArchived ? 'Restore Group' : 'Archive Group'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={handleLeave} disabled={busy} style={s.secondaryBtn} delayPressIn={0}>
            <AppIcon name="LogOut" size={16} color={c.negative} />
            <Text style={[s.secondaryBtnText, { color: c.negative }]}>Leave Group</Text>
          </TouchableOpacity>

          {isOwner ? (
            <TouchableOpacity onPress={handleDelete} disabled={busy} style={s.secondaryBtn} delayPressIn={0}>
              <AppIcon name="Trash2" size={16} color={c.negative} />
              <Text style={[s.secondaryBtnText, { color: c.negative }]}>Delete Group</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 6. Invitations & Archived Groups Modals
// ---------------------------------------------------------------------------

export const InvitationsModal: React.FC<{
  visible: boolean;
  onClose: () => void;
  onAcceptedGroup: (groupId: string) => void;
}> = ({ visible, onClose, onAcceptedGroup }) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const { data, isLoading, isError, error, refetch } = useInvitations();
  const [busyToken, setBusyToken] = useState<string | null>(null);

  const handleAccept = async (token: string) => {
    setBusyToken(token);
    try {
      const grp = await groupsApi.acceptInvitation(token);
      invalidateAllGroupsFinancialViews(grp.id);
      toast.success(`Joined "${grp.name}"!`, 'Invitation Accepted');
      onClose();
      onAcceptedGroup(grp.id);
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'accept invitation');
      toast.error(message, title);
    } finally {
      setBusyToken(null);
    }
  };

  const handleDecline = async (token: string) => {
    setBusyToken(token);
    try {
      await groupsApi.declineInvitation(token);
      invalidateAllGroupsFinancialViews();
      toast.info('Invitation declined.', 'Declined');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'decline invitation');
      toast.error(message, title);
    } finally {
      setBusyToken(null);
    }
  };

  const incoming = data?.incoming ?? [];

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="84%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader title="Group Invitations" onBack={onClose} />
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
          {isLoading ? (
            <GroupsLoadingBlock label="Loading invitations..." />
          ) : isError ? (
            <GroupsErrorState
              message={error?.message || 'Unable to load invitations.'}
              onRetry={() => refetch()}
            />
          ) : incoming.length === 0 ? (
            <GroupsEmptyState
              icon="Mail"
              title="No pending invitations"
              description="Group invitations sent to you will appear here."
            />
          ) : (
            incoming.map((inv) => {
              const isBusy = busyToken === inv.token;
              return (
                <View key={inv.id} style={[s.card, { gap: 10 }]}>
                  <Text style={{ fontSize: 16, fontWeight: '700', color: c.textPrimary }}>
                    {inv.groupName}
                  </Text>
                  <Text style={{ fontSize: 13, color: c.textMuted }}>
                    Invited by {inv.inviterName}
                    {inv.inviterUsername ? ` (@${inv.inviterUsername})` : ''}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <TouchableOpacity
                      onPress={() => handleAccept(inv.token)}
                      disabled={isBusy}
                      style={[s.primaryBtn, { flex: 1, paddingVertical: 10 }]}
                      delayPressIn={0}
                    >
                      <Text style={s.primaryBtnText}>Accept</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleDecline(inv.token)}
                      disabled={isBusy}
                      style={[s.secondaryBtn, { flex: 1, paddingVertical: 10 }]}
                      delayPressIn={0}
                    >
                      <Text style={s.secondaryBtnText}>Decline</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};

export const ArchivedGroupsModal: React.FC<{
  visible: boolean;
  onClose: () => void;
  onSelectGroup: (groupId: string) => void;
}> = ({ visible, onClose, onSelectGroup }) => {
  const { isDark } = useTheme();
  const s = getSurfaces(isDark);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const { data, isLoading, isError, error, refetch } = useGroupsList(true);

  const archived = (data?.groups ?? []).filter((g) => g.isArchived);

  const handleRestore = async (groupId: string, name: string) => {
    if (restoringId) return;
    setRestoringId(groupId);
    try {
      await groupsApi.restoreGroup(groupId);
      invalidateAllGroupsFinancialViews(groupId);
      toast.success(`Restored "${name}".`, 'Restored');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'restore group');
      toast.error(message, title);
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <AccountPageSheetModal
      visible={visible}
      onClose={onClose}
      topLabel="ARCHIVED"
      title="Archived Groups"
      closeButtonTestID="archived-groups-close-btn"
      testID="archived-groups-sheet"
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 36, gap: 10 }}
      >
        {isLoading && !data ? (
          <FriendsListSkeleton count={3} />
        ) : isError && !data ? (
          <GroupsErrorState
            message={error?.message || 'Unable to load archived groups.'}
            onRetry={() => refetch()}
          />
        ) : archived.length === 0 ? (
          <GroupsEmptyState
            icon="Archive"
            title="No archived groups"
            description="Groups you archive leave your main list and wait here. You can restore them any time."
          />
        ) : (
          <>
            <Text style={{ fontSize: 13.5, color: s.muted, paddingHorizontal: 4, paddingBottom: 4 }}>
              Restore a group to bring it back to your list.
            </Text>
            {archived.map((g) => {
              const settled = g.balanceDirection === 'SETTLED';
              const owed = g.balanceDirection === 'YOU_ARE_OWED';
              const amount = formatPaise(g.myNetBalanceMinor.replace(/^-/, ''), {
                currencySymbol: getCurrencySymbol(g.currency),
              });
              return (
                <TouchableOpacity
                  key={g.id}
                  testID={`archived-group-${g.id}`}
                  delayPressIn={0}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  onPress={() => {
                    onClose();
                    onSelectGroup(g.id);
                  }}
                  style={[TRANSACTION_BAR, { backgroundColor: s.card, borderColor: s.cardBorder, paddingRight: 14 }]}
                >
                  {g.imageUrl ? (
                    <Image
                      source={{ uri: g.imageUrl }}
                      style={{ width: 46, height: 46, borderRadius: 23 }}
                      resizeMode="cover"
                    />
                  ) : (
                    <GroupDefaultIcon category={g.category} size={46} borderRadius={23} iconSize={20} bordered={false} />
                  )}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={{ fontSize: 16, fontWeight: '600', letterSpacing: -0.2, color: s.ink }}
                      numberOfLines={1}
                    >
                      {g.name}
                    </Text>
                    <Text
                      style={{
                        fontSize: 13,
                        marginTop: 3,
                        fontWeight: settled ? '400' : '600',
                        color: settled ? s.muted : owed ? s.green : s.coral,
                      }}
                      numberOfLines={1}
                    >
                      {settled ? 'Settled up' : owed ? `Get back ${amount}` : `Need to pay ${amount}`}
                    </Text>
                  </View>
                  <TouchableOpacity
                    testID={`archived-restore-${g.id}`}
                    delayPressIn={0}
                    activeOpacity={0.8}
                    hitSlop={4}
                    disabled={restoringId !== null}
                    onPress={() => handleRestore(g.id, g.name)}
                    accessibilityRole="button"
                    accessibilityLabel={`Restore ${g.name}`}
                    style={{
                      height: 40,
                      borderRadius: 20,
                      paddingHorizontal: 14,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      backgroundColor: s.solid,
                      opacity: restoringId === g.id ? 0.5 : 1,
                    }}
                  >
                    <AppIcon name="RotateCcw" size={15} color={s.onSolid} />
                    <Text style={{ fontSize: 14, fontWeight: '600', color: s.onSolid }}>Restore</Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            })}
          </>
        )}
      </ScrollView>
    </AccountPageSheetModal>
  );
};
