import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  RefreshControl,
  ActivityIndicator,
  Image,
} from 'react-native';
import { Camera } from 'lucide-react-native';
import { pickGroupPhotoDataUrl } from '../../utils/groupPhoto';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { LoadMoreSkeleton } from '../common/Skeleton';
import { AppIcon } from '../icons/AppIcon';
import { getCategoryIconConfig } from '../icons/categoryIcons';
import {useRequests} from './RequestSheet';
import { PaidForContext, PaidForSheet } from './PaidForSheet';
import { paidForLabel } from '../../utils/paidFor';
import { useTheme } from '../../context/ThemeContext';
import { formatPaise, toPaiseBigInt } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import { sharedExpensesApi } from '../../api/sharedExpenses';
import { balancesAndSettlementsApi } from '../../api/balancesAndSettlements';
import { groupsApi } from '../../api/groups';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../context/ToastContext';
import { alert } from '../../context/AlertContext';
import { describeApiError } from '../../utils/apiErrors';
import { generateClientTransactionId } from '../../utils/idempotency';
import {
  GroupCategory,
  GroupDetailView as GroupDetailType,
  GroupInsightsView,
  GroupRole,
  PairwiseDebtView,
  SettlementPaymentMethod,
  SettlementView,
  SharedExpenseView,
} from '../../api/groupsTypes';
import {
  groupsQueryKeys,
  invalidateAllGroupsFinancialViews,
  useGroupBalances,
  useGroupDetail,
} from '../../hooks/useGroupsQueries';
import { queryClient } from '../../state/queryClient';
import {
  Avatar,
  GROUP_CATEGORY_META,
  GroupDefaultBanner,
  GroupDefaultIcon,
  GroupsEmptyState,
  GroupsErrorState,
  GroupsLoadingBlock,
  makeSharedGroupStyles,
} from './GroupsSharedUI';
import { SettleUpPrefill } from './BalancesAndSettleModals';
import { PayPersonRequest, PayPersonSheet } from './PayPersonSheet';

interface GroupDetailModalProps {
  visible: boolean;
  groupId: string | null;
  onClose: () => void;
  onAddExpense: (group: GroupDetailType) => void;
  onOpenExpense: (expenseId: string) => void;
  onOpenBalances: (group: GroupDetailType) => void;
  onSettleUp: (prefill: SettleUpPrefill) => void;
  onOpenMembers: (group: GroupDetailType) => void;
  onOpenSettings: (group: GroupDetailType) => void;
  onOpenInsights: (group: GroupDetailType) => void;
  onOpenChat?: (groupId: string) => void;
}

export const GroupDetailModal: React.FC<GroupDetailModalProps> = React.memo(({
  visible,
  groupId,
  onClose,
  onAddExpense,
  onOpenExpense,
  // Balances, settle, settings and insights are in-sheet panels now; the
  // callbacks remain in the props for API compatibility.
  onOpenBalances: _onOpenBalances,
  onSettleUp: _onSettleUp,
  onOpenMembers,
  onOpenSettings: _onOpenSettings,
  onOpenInsights: _onOpenInsights,
  onOpenChat,
}) => {
  const requests=useRequests();
  const [paidForCtx, setPaidForCtx] = useState<PaidForContext | null>(null);
  const { colors: c, isDark } = useTheme();
  const { user } = useAuth();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  // Retain the last groupId during the closing slide-out animation so content doesn't flash blank.
  const [stickyGroupId, setStickyGroupId] = useState<string | null>(groupId);
  useEffect(() => {
    if (groupId) setStickyGroupId(groupId);
  }, [groupId]);
  const activeGroupId = groupId ?? stickyGroupId;

  const { data: group, isLoading, isError, error, refetch } = useGroupDetail(
    visible ? activeGroupId : null,
  );
  const { data: balancesData, isLoading: balancesLoading, refetch: refetchBalances } =
    useGroupBalances(visible ? activeGroupId : null);

  const [activePanel, setActivePanel] = useState<'timeline' | 'charts' | 'balances' | 'members' | 'settle'>('timeline');
  const [expandedBalanceMemberId, setExpandedBalanceMemberId] = useState<string | null>(null);
  const [enablingSimplify, setEnablingSimplify] = useState(false);
  const [isEditingGroup, setIsEditingGroup] = useState(false);
  const [showOtherGroupDebts, setShowOtherGroupDebts] = useState(false);
  const [insights, setInsights] = useState<GroupInsightsView | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);

  // In-place Group Settings state
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState<GroupCategory>(GroupCategory.FRIENDS);
  const [editImageUrl, setEditImageUrl] = useState('');
  const [editBannerUrl, setEditBannerUrl] = useState('');
  const [editSimplify, setEditSimplify] = useState(true);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const wasEditingGroupRef = useRef(false);
  const editingGroupIdRef = useRef<string | null>(null);

  // Inline Settle Up state (driven by real expense balances)

  const [search, setSearch] = useState('');
  const [expenses, setExpenses] = useState<SharedExpenseView[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingExp, setLoadingExp] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [settlements, setSettlements] = useState<SettlementView[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const loadExpenses = useCallback(
    async (cursor?: string | null) => {
      if (!groupId) return;
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      if (cursor) setLoadingMore(true);
      else setLoadingExp(true);
      try {
        const res = await sharedExpensesApi.listGroupExpenses(
          groupId,
          { search: search.trim() || undefined, cursor, limit: 25 },
          ctrl.signal,
        );
        if (cursor) setExpenses((prev) => [...prev, ...res.items]);
        else setExpenses(res.items);
        setNextCursor(res.nextCursor);
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          // handled silently if group detail already shows error
        }
      } finally {
        setLoadingExp(false);
        setLoadingMore(false);
      }
    },
    [groupId, search],
  );

  const loadSecondaryTabs = useCallback(async () => {
    if (!groupId) return;
    try {
      const setRes = await balancesAndSettlementsApi.listSettlements({ groupId });
      setSettlements(setRes.items);
    } catch {}
  }, [groupId]);

  // Seed the edit draft ONLY when entering edit mode or switching groups so
  // background React Query refetches (e.g. returning from the OS photo picker)
  // never wipe out an unsaved photo or name edit.
  useEffect(() => {
    const justEnteredEdit = isEditingGroup && !wasEditingGroupRef.current;
    const switchedGroup = group?.id !== editingGroupIdRef.current;
    wasEditingGroupRef.current = isEditingGroup;

    if (!isEditingGroup) {
      editingGroupIdRef.current = null;
      setEditError(null);
      return;
    }

    if (group && (justEnteredEdit || switchedGroup)) {
      editingGroupIdRef.current = group.id;
      setEditName(group.name);
      setEditCategory(group.category);
      setEditImageUrl(group.imageUrl ?? '');
      setEditBannerUrl(group.bannerUrl ?? '');
      setEditSimplify(group.simplifyDebts);
      setEditError(null);
    }
  }, [group, isEditingGroup]);

  const handlePickGroupImage = async () => {
    setEditError(null);
    const result = await pickGroupPhotoDataUrl();
    if (result.status === 'picked') {
      setEditImageUrl(result.dataUrl);
      toast.info('Photo selected. Tap Save to apply.', 'Group Photo');
      return;
    }
    if (result.status === 'cancelled') return;
    setEditError(result.message);
    toast.error(result.message, result.title);
  };

  const handleSaveSettings = async () => {
    if (!group || savingSettings) return;
    if (!editName.trim()) {
      setEditError('Group name cannot be empty.');
      toast.error('Group name cannot be empty.', 'Invalid Name');
      return;
    }
    setEditError(null);
    setSavingSettings(true);
    try {
      await groupsApi.updateGroup(group.id, {
        name: editName.trim(),
        category: editCategory,
        imageUrl: editImageUrl.trim() || null,
        bannerUrl: editBannerUrl.trim() || null,
      });
      invalidateAllGroupsFinancialViews(group.id);
      await Promise.all([refetch(), refetchBalances()]);
      setIsEditingGroup(false);
      toast.success('Group updated.', 'Saved');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'update group');
      setEditError(message);
      toast.error(message, title);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleArchiveToggle = async () => {
    if (!group || settingsBusy) return;
    setSettingsBusy(true);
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
      setSettingsBusy(false);
    }
  };

  const handleLeaveGroup = async () => {
    if (!group || settingsBusy) return;
    const ok = await alert.confirm({
      title: `Leave "${group.name}"?`,
      message: 'You can only leave when your balance in this group is ₹0 and ownership is transferred if you are the Owner.',
      confirmText: 'Leave Group',
      cancelText: 'Cancel',
      type: 'danger',
    });
    if (!ok) return;
    setSettingsBusy(true);
    try {
      await groupsApi.leaveGroup(group.id);
      invalidateAllGroupsFinancialViews(group.id);
      toast.info(`You left "${group.name}".`, 'Left Group');
      onClose();
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'leave group');
      toast.error(message, title);
    } finally {
      setSettingsBusy(false);
    }
  };

  const handleDeleteGroup = async () => {
    if (!group || settingsBusy) return;
    const ok = await alert.confirm({
      title: `Delete "${group.name}"?`,
      message: 'Groups can only be deleted when all member balances are settled.',
      confirmText: 'Delete',
      cancelText: 'Cancel',
      type: 'danger',
    });
    if (!ok) return;
    setSettingsBusy(true);
    try {
      await groupsApi.deleteGroup(group.id);
      invalidateAllGroupsFinancialViews(group.id);
      toast.success(`Deleted "${group.name}".`, 'Deleted');
      onClose();
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'delete group');
      toast.error(message, title);
    } finally {
      setSettingsBusy(false);
    }
  };

  useEffect(() => {
    if (!visible) {
      setActivePanel('timeline');
      setIsEditingGroup(false);
      setShowOtherGroupDebts(false);
      return;
    }
    if (groupId && activePanel === 'charts' && !insights) {
      setInsightsLoading(true);
      groupsApi
        .getGroupInsights(groupId, 'ALL_TIME')
        .then((res) => setInsights(res))
        .catch(() => {})
        .finally(() => setInsightsLoading(false));
    }
  }, [visible, groupId, activePanel, insights]);

  const [payDebt, setPayDebt] = useState<PairwiseDebtView | null>(null);

  const payRequest: PayPersonRequest | null = useMemo(() => {
    if (!payDebt || !group) return null;
    const iOwe = payDebt.fromUserId === user?.id;
    return {
      direction: iOwe ? 'YOU_PAY' : 'THEY_PAY',
      counterpartyName: iOwe ? payDebt.toDisplayName : payDebt.fromDisplayName,
      isGuest: iOwe ? !payDebt.toUserId : !payDebt.fromUserId,
      upiId: iOwe ? (payDebt.toUpiId ?? null) : null,
      amountMinor: payDebt.amountMinor,
      currency: payDebt.currency,
      contextLabel: group.name,
      allowPartial: true,
    };
  }, [payDebt, group, user?.id]);

  /** Records a payment for one suggested repayment, after the sheet confirmed it. */
  const recordGroupPayment = async (params: {
    amountMinor: string;
    paymentMethod: SettlementPaymentMethod;
  }) => {
    if (!group || !payDebt) return;
    if (toPaiseBigInt(params.amountMinor) <= 0n) return;
    await balancesAndSettlementsApi.createSettlement({
      clientRequestId: generateClientTransactionId(),
      groupId: group.id,
      fromUserId: payDebt.fromUserId,
      fromGuestId: payDebt.fromGuestId ?? null,
      toUserId: payDebt.toUserId,
      toGuestId: payDebt.toGuestId ?? null,
      amountMinor: params.amountMinor,
      currency: payDebt.currency,
      settledAt: new Date().toISOString(),
      paymentMethod: params.paymentMethod,
    });
    const label = formatPaise(params.amountMinor, {
      currencySymbol: getCurrencySymbol(payDebt.currency),
    });
    setPayDebt(null);
    invalidateAllGroupsFinancialViews(group.id);
    await Promise.all([refetch(), refetchBalances(), loadSecondaryTabs()]);
    toast.success(`Recorded ${label}.`, 'Settled');
  };

  useEffect(() => {
    if (!visible || !groupId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const raf = requestAnimationFrame(() => {
      if (cancelled) return;
      if (search.trim()) {
        timer = setTimeout(() => {
          if (!cancelled) loadExpenses();
        }, 250);
      } else {
        loadExpenses();
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
    };
  }, [visible, groupId, search, loadExpenses]);

  useEffect(() => {
    if (!visible || !groupId) return;
    let cancelled = false;
    const raf = requestAnimationFrame(() => {
      if (!cancelled) loadSecondaryTabs();
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [visible, groupId, loadSecondaryTabs]);

  // Real-time refresh whenever expenses or group balances are invalidated
  useEffect(() => {
    if (!groupId) return;
    const unsub = queryClient.subscribe(groupsQueryKeys.groupExpenses(groupId), () => {
      loadExpenses();
      loadSecondaryTabs();
      refetch();
      refetchBalances();
    });
    return unsub;
  }, [groupId, loadExpenses, loadSecondaryTabs, refetch, refetchBalances]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([refetch(), loadExpenses(), loadSecondaryTabs()]);
    setRefreshing(false);
  };

  type TimelineItem =
    | { kind: 'expense'; date: Date; data: SharedExpenseView }
    | { kind: 'settlement'; date: Date; data: SettlementView };

  const monthSections = useMemo(() => {
    const items: TimelineItem[] = [];
    for (const exp of expenses) {
      const dateStr = exp.occurredAt || (exp as any).expenseDate || exp.createdAt;
      items.push({ kind: 'expense', date: new Date(dateStr), data: exp });
    }
    if (!search.trim()) {
      for (const st of settlements) {
        items.push({ kind: 'settlement', date: new Date(st.settledAt), data: st });
      }
    }
    items.sort((a, b) => b.date.getTime() - a.date.getTime());

    const sections: Array<{
      monthKey: string;
      monthLabel: string;
      items: TimelineItem[];
    }> = [];
    for (const item of items) {
      const valid = !Number.isNaN(item.date.getTime());
      const monthKey = valid
        ? `${item.date.getFullYear()}-${String(item.date.getMonth() + 1).padStart(2, '0')}`
        : '0000-00';
      const monthLabel = valid
        ? item.date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
        : 'Recent';
      const last = sections[sections.length - 1];
      if (last && last.monthKey === monthKey) {
        last.items.push(item);
      } else {
        sections.push({ monthKey, monthLabel, items: [item] });
      }
    }
    return sections;
  }, [expenses, settlements, search]);

  const catMeta = group
    ? GROUP_CATEGORY_META[group.category] ?? GROUP_CATEGORY_META[GroupCategory.OTHER]
    : GROUP_CATEGORY_META[GroupCategory.OTHER];

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="88%" maxHeight="92%">
      <View style={{ flex: 1 }}>
        {isLoading && !group ? (
          <View style={{ padding: 16 }}>
            <GroupsLoadingBlock variant="groupDetail" />
          </View>
        ) : isError ? (
          <View style={{ padding: 16 }}>
            <GroupsErrorState
              message={error?.message || 'Unable to load group.'}
              onRetry={() => refetch()}
            />
          </View>
        ) : group ? (
          <View style={{ flex: 1 }}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 92 }}
              refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
              }
            >
              {/* 1. Artha-themed Group Banner */}
              {(() => {
                const bannerImageUrl = ((isEditingGroup ? (editBannerUrl.trim() || editImageUrl.trim()) : (group.bannerUrl || group.imageUrl)) || '').trim();
                const bannerCategory = isEditingGroup ? editCategory : group.category;
                const useLightBanner = !isDark && !bannerImageUrl;
                const bannerFg = useLightBanner ? '#18181B' : '#FFFFFF';
                const bannerMuted = useLightBanner ? '#52525B' : 'rgba(255, 255, 255, 0.82)';
                const bannerPlaceholder = useLightBanner ? '#71717A' : 'rgba(255, 255, 255, 0.55)';
                const bannerCtrlBg = useLightBanner ? 'rgba(255, 255, 255, 0.78)' : 'rgba(0, 0, 0, 0.32)';
                const bannerCtrlBorder = useLightBanner ? 'rgba(24, 24, 27, 0.08)' : 'transparent';
                const bannerPillBg = useLightBanner ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 255, 255, 0.14)';
                const bannerPillBorder = useLightBanner ? 'rgba(24, 24, 27, 0.08)' : 'rgba(255, 255, 255, 0.2)';
                const bannerInputBg = useLightBanner ? 'rgba(255, 255, 255, 0.84)' : 'rgba(255, 255, 255, 0.12)';
                const bannerInputBorder = useLightBanner ? 'rgba(24, 24, 27, 0.14)' : 'rgba(255, 255, 255, 0.28)';

                return (
              <View
                style={{
                  backgroundColor: isDark ? '#141416' : '#FFFFFF',
                  paddingTop: 12,
                  paddingBottom: 20,
                  paddingHorizontal: 18,
                  gap: 14,
                  overflow: 'hidden',
                  borderBottomWidth: useLightBanner ? 1 : 0,
                  borderBottomColor: 'rgba(24, 24, 27, 0.06)',
                }}
              >
                {bannerImageUrl ? (
                  <>
                    <Image
                      source={{ uri: bannerImageUrl }}
                      style={{
                        position: 'absolute',
                        top: 0,
                        right: 0,
                        bottom: 0,
                        left: 0,
                      }}
                      resizeMode="cover"
                    />
                    <View
                      pointerEvents="none"
                      style={{
                        position: 'absolute',
                        top: 0,
                        right: 0,
                        bottom: 0,
                        left: 0,
                        backgroundColor: 'rgba(12, 12, 14, 0.56)',
                      }}
                    />
                  </>
                ) : (
                  <GroupDefaultBanner category={bannerCategory} />
                )}

                {/* Top Controls: Back + In-Place Edit / Save & Cancel */}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  {isEditingGroup ? (
                    <TouchableOpacity
                      onPress={() => setIsEditingGroup(false)}
                      disabled={savingSettings}
                      accessibilityRole="button"
                      accessibilityLabel="Cancel editing"
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 5,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        borderRadius: 999,
                        backgroundColor: bannerCtrlBg,
                        borderWidth: useLightBanner ? 1 : 0,
                        borderColor: bannerCtrlBorder,
                      }}
                      delayPressIn={0}
                    >
                      <AppIcon name="X" size={15} color={bannerFg} />
                      <Text style={{ fontSize: 13, fontWeight: '700', color: bannerFg }}>Cancel</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      onPress={onClose}
                      accessibilityRole="button"
                      accessibilityLabel="Go back"
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 19,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: bannerCtrlBg,
                        borderWidth: useLightBanner ? 1 : 0,
                        borderColor: bannerCtrlBorder,
                      }}
                      delayPressIn={0}
                    >
                      <AppIcon name="ChevronLeft" size={20} color={bannerFg} />
                    </TouchableOpacity>
                  )}

                  {isEditingGroup ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      {editImageUrl.trim() ? (
                        <TouchableOpacity
                          onPress={() => setEditImageUrl('')}
                          accessibilityLabel="Remove photo"
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 17,
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: bannerCtrlBg,
                            borderWidth: useLightBanner ? 1 : 0,
                            borderColor: bannerCtrlBorder,
                          }}
                          delayPressIn={0}
                        >
                          <AppIcon name="Trash2" size={15} color={bannerFg} />
                        </TouchableOpacity>
                      ) : null}
                      <TouchableOpacity
                        onPress={handlePickGroupImage}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 5,
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                          borderRadius: 999,
                          backgroundColor: bannerCtrlBg,
                          borderWidth: useLightBanner ? 1 : 0,
                          borderColor: bannerCtrlBorder,
                        }}
                        delayPressIn={0}
                      >
                        <Camera size={14} color={bannerFg} />
                        <Text style={{ fontSize: 12, fontWeight: '700', color: bannerFg }}>
                          Cover
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={handleSaveSettings}
                        disabled={savingSettings}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 5,
                          paddingHorizontal: 15,
                          paddingVertical: 8,
                          borderRadius: 999,
                          backgroundColor: isDark ? '#000000' : '#FAE8FF',
                          borderWidth: 1,
                          borderColor: isDark ? 'rgba(232, 121, 249, 0.4)' : '#F0ABFC',
                          opacity: savingSettings ? 0.65 : 1,
                        }}
                        delayPressIn={0}
                      >
                        <AppIcon name="Check" size={14} color={isDark ? '#F5D0FE' : '#86198F'} />
                        <Text style={{ fontSize: 13, fontWeight: '700', color: isDark ? '#F5D0FE' : '#86198F' }}>
                          {savingSettings ? 'Saving...' : 'Save'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ) : group.myRole === GroupRole.OWNER || group.myRole === GroupRole.ADMIN ? (
                    <TouchableOpacity
                      onPress={() => setIsEditingGroup(true)}
                      accessibilityLabel="Edit group settings"
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 19,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: bannerCtrlBg,
                        borderWidth: useLightBanner ? 1 : 0,
                        borderColor: bannerCtrlBorder,
                      }}
                      delayPressIn={0}
                    >
                      <AppIcon name="Settings" size={18} color={bannerFg} />
                    </TouchableOpacity>
                  ) : null}
                </View>

                {/* Group Profile Photo + Name + Metadata Pills (In-Place Editable) */}
                <View style={{ gap: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <TouchableOpacity
                      activeOpacity={isEditingGroup ? 0.75 : 1}
                      disabled={!isEditingGroup}
                      onPress={handlePickGroupImage}
                      style={{
                        width: isEditingGroup ? 54 : 48,
                        height: isEditingGroup ? 54 : 48,
                        borderRadius: 14,
                        overflow: 'hidden',
                        backgroundColor: bannerImageUrl ? 'rgba(255, 255, 255, 0.16)' : 'transparent',
                        borderWidth: bannerImageUrl ? 1.5 : 0,
                        borderColor: isEditingGroup
                          ? 'rgba(255, 255, 255, 0.7)'
                          : 'rgba(255, 255, 255, 0.35)',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      delayPressIn={0}
                    >
                      {bannerImageUrl ? (
                        <Image
                          source={{ uri: bannerImageUrl }}
                          style={{ width: isEditingGroup ? 54 : 48, height: isEditingGroup ? 54 : 48 }}
                          resizeMode="cover"
                        />
                      ) : (
                        <GroupDefaultIcon
                          category={bannerCategory}
                          size={isEditingGroup ? 54 : 48}
                          borderRadius={14}
                          iconSize={22}
                        />
                      )}
                      {isEditingGroup ? (
                        <View
                          style={{
                            position: 'absolute',
                            bottom: 2,
                            right: 2,
                            width: 20,
                            height: 20,
                            borderRadius: 10,
                            backgroundColor: 'rgba(0, 0, 0, 0.65)',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Camera size={11} color="#FFFFFF" />
                        </View>
                      ) : null}
                    </TouchableOpacity>

                    {isEditingGroup ? (
                      <TextInput
                        value={editName}
                        onChangeText={setEditName}
                        placeholder="Group name"
                        placeholderTextColor={bannerPlaceholder}
                        style={{
                          flex: 1,
                          fontSize: 22,
                          fontWeight: '800',
                          color: bannerFg,
                          letterSpacing: -0.3,
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 10,
                          backgroundColor: bannerInputBg,
                          borderWidth: 1,
                          borderColor: bannerInputBorder,
                        }}
                      />
                    ) : (
                      <Text
                        style={{
                          flex: 1,
                          fontSize: 23,
                          fontWeight: '800',
                          color: bannerFg,
                          letterSpacing: -0.3,
                        }}
                        numberOfLines={2}
                      >
                        {group.name}
                      </Text>
                    )}
                  </View>

                  {isEditingGroup ? (
                    <View style={{ gap: 8 }}>
                      {editError ? (
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 6,
                            paddingHorizontal: 10,
                            paddingVertical: 7,
                            borderRadius: 10,
                            backgroundColor: 'rgba(220, 38, 38, 0.85)',
                          }}
                        >
                          <AppIcon name="CircleAlert" size={14} color="#FFFFFF" />
                          <Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: '#FFFFFF' }}>
                            {editError}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  {isEditingGroup ? (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
                      {(Object.keys(GROUP_CATEGORY_META) as GroupCategory[]).map((cat) => {
                        const active = editCategory === cat;
                        const meta = GROUP_CATEGORY_META[cat];
                        return (
                          <TouchableOpacity
                            key={cat}
                            onPress={() => setEditCategory(cat)}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 5,
                              paddingHorizontal: 11,
                              paddingVertical: 6,
                              borderRadius: 999,
                              backgroundColor: active
                                ? useLightBanner ? '#18181B' : '#FFFFFF'
                                : bannerPillBg,
                              borderWidth: 1,
                              borderColor: active
                                ? useLightBanner ? '#18181B' : '#FFFFFF'
                                : bannerPillBorder,
                            }}
                            delayPressIn={0}
                          >
                            <AppIcon
                              name={meta.icon}
                              size={12}
                              color={active ? (useLightBanner ? '#FFFFFF' : '#18181B') : bannerFg}
                            />
                            <Text
                              style={{
                                fontSize: 12,
                                fontWeight: '700',
                                color: active ? (useLightBanner ? '#FFFFFF' : '#18181B') : bannerFg,
                              }}
                            >
                              {meta.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  ) : (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                          borderRadius: 999,
                          backgroundColor: bannerPillBg,
                          borderWidth: 1,
                          borderColor: bannerPillBorder,
                        }}
                      >
                        <AppIcon name={catMeta.icon} size={13} color={bannerFg} />
                        <Text style={{ fontSize: 12, fontWeight: '700', color: bannerFg }}>
                          {catMeta.label}
                        </Text>
                      </View>

                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                          borderRadius: 999,
                          backgroundColor: bannerPillBg,
                          borderWidth: 1,
                          borderColor: bannerPillBorder,
                        }}
                      >
                        <AppIcon name="Users" size={13} color={bannerFg} />
                        <Text style={{ fontSize: 12, fontWeight: '700', color: bannerFg }}>
                          {group.memberCount} {group.memberCount === 1 ? 'person' : 'people'}
                        </Text>
                      </View>
                    </View>
                  )}
                </View>
              </View>
                );
              })()}

              {/* 2. Per-Person / Overall Group Status Line */}
              <View style={{ paddingHorizontal: 18, paddingTop: 14, gap: 4 }}>
                {(() => {
                  const myDebts = (balancesData?.suggestedRepayments ?? []).filter(
                    (d) => Boolean(user?.id) && (d.fromUserId === user?.id || d.toUserId === user?.id),
                  );
                  if (myDebts.length > 0) {
                    return myDebts.map((d, idx) => {
                      const iOwe = d.fromUserId === user?.id;
                      const amt = formatPaise(d.amountMinor, {
                        currencySymbol: getCurrencySymbol(d.currency),
                      });
                      return (
                        <Text
                          key={`${d.fromMemberId}-${d.toMemberId}-${idx}`}
                          style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }}
                        >
                          {iOwe ? `You owe ${d.toDisplayName} ` : `${d.fromDisplayName} owes you `}
                          <Text style={{ color: iOwe ? c.negative : c.positive }}>{amt}</Text>
                        </Text>
                      );
                    });
                  }
                  if (group.balanceDirection === 'SETTLED' || group.myNetBalanceMinor === '0') {
                    return (
                      <Text style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }}>
                        You are all settled up in this group.
                      </Text>
                    );
                  }
                  return (
                    <Text
                      style={{
                        fontSize: 15,
                        fontWeight: '700',
                        color: group.balanceDirection === 'YOU_ARE_OWED' ? c.positive : c.negative,
                      }}
                    >
                      {group.balanceDirection === 'YOU_ARE_OWED'
                        ? `Overall, you'll get back ${formatPaise(group.myNetBalanceMinor, {
                            currencySymbol: getCurrencySymbol(group.currency),
                          })}`
                        : `Overall, you need to pay ${formatPaise(
                            group.myNetBalanceMinor.replace('-', ''),
                            { currencySymbol: getCurrencySymbol(group.currency) },
                          )}`}
                    </Text>
                  );
                })()}
                {group.myBalancesByCurrency
                  .filter((b) => b.currency !== group.currency && b.netMinor !== '0')
                  .map((b) => (
                    <Text
                      key={b.currency}
                      style={{
                        fontSize: 13,
                        fontWeight: '600',
                        color: b.direction === 'YOU_ARE_OWED' ? c.positive : c.negative,
                      }}
                    >
                      {b.direction === 'YOU_ARE_OWED' ? 'Also owed to you: ' : 'You also owe: '}
                      {formatPaise(b.netMinor.replace('-', ''), {
                        currencySymbol: getCurrencySymbol(b.currency),
                      })}
                    </Text>
                  ))}
                <Text style={{ fontSize: 12, color: c.textMuted }}>
                  Total group spending:{' '}
                  {(group.totalSpendingByCurrency.length > 0
                    ? group.totalSpendingByCurrency
                    : [{ currency: group.currency, amountMinor: group.totalSpendingMinor }]
                  )
                    .map((t) =>
                      formatPaise(t.amountMinor, { currencySymbol: getCurrencySymbol(t.currency) }),
                    )
                    .join(' + ')}
                </Text>
              </View>

              {/* 3. Horizontal In-Place Action Pills */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{
                  paddingHorizontal: 18,
                  paddingVertical: 14,
                  gap: 10,
                }}
              >
                <TouchableOpacity
                  onPress={() => setActivePanel('timeline')}
                  activeOpacity={0.85}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 16,
                    paddingVertical: 9,
                    borderRadius: 999,
                    backgroundColor:
                      activePanel === 'timeline'
                        ? c.accent
                        : isDark
                          ? c.midnightCard
                          : c.surface,
                    borderWidth: activePanel === 'timeline' ? 0 : 1,
                    borderColor: c.border,
                  }}
                  delayPressIn={0}
                >
                  <AppIcon
                    name="Receipt"
                    size={15}
                    color={activePanel === 'timeline' ? c.onAccent : c.textPrimary}
                  />
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '700',
                      color: activePanel === 'timeline' ? c.onAccent : c.textPrimary,
                    }}
                  >
                    Expenses
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setActivePanel('settle')}
                  activeOpacity={0.85}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 16,
                    paddingVertical: 9,
                    borderRadius: 999,
                    backgroundColor:
                      activePanel === 'settle'
                        ? c.accent
                        : isDark
                          ? c.midnightCard
                          : c.surface,
                    borderWidth: activePanel === 'settle' ? 0 : 1,
                    borderColor: c.border,
                  }}
                  delayPressIn={0}
                >
                  <AppIcon
                    name="Check"
                    size={15}
                    color={activePanel === 'settle' ? c.onAccent : c.accent}
                  />
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '700',
                      color: activePanel === 'settle' ? c.onAccent : c.textPrimary,
                    }}
                  >
                    Settle up
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() =>
                    setActivePanel((p) => (p === 'charts' ? 'timeline' : 'charts'))
                  }
                  activeOpacity={0.85}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 16,
                    paddingVertical: 9,
                    borderRadius: 999,
                    backgroundColor:
                      activePanel === 'charts'
                        ? c.accent
                        : isDark
                          ? c.midnightCard
                          : c.surface,
                    borderWidth: activePanel === 'charts' ? 0 : 1,
                    borderColor: c.border,
                  }}
                  delayPressIn={0}
                >
                  <AppIcon
                    name="BarChart3"
                    size={15}
                    color={activePanel === 'charts' ? c.onAccent : c.accent}
                  />
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '700',
                      color: activePanel === 'charts' ? c.onAccent : c.textPrimary,
                    }}
                  >
                    Charts
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() =>
                    setActivePanel((p) => (p === 'balances' ? 'timeline' : 'balances'))
                  }
                  activeOpacity={0.85}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 16,
                    paddingVertical: 9,
                    borderRadius: 999,
                    backgroundColor:
                      activePanel === 'balances'
                        ? c.accent
                        : isDark
                          ? c.midnightCard
                          : c.surface,
                    borderWidth: activePanel === 'balances' ? 0 : 1,
                    borderColor: c.border,
                  }}
                  delayPressIn={0}
                >
                  <AppIcon
                    name="Scale"
                    size={15}
                    color={activePanel === 'balances' ? c.onAccent : c.textPrimary}
                  />
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '700',
                      color: activePanel === 'balances' ? c.onAccent : c.textPrimary,
                    }}
                  >
                    Balances
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() =>
                    setActivePanel((p) => (p === 'members' ? 'timeline' : 'members'))
                  }
                  activeOpacity={0.85}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 16,
                    paddingVertical: 9,
                    borderRadius: 999,
                    backgroundColor:
                      activePanel === 'members'
                        ? c.accent
                        : isDark
                          ? c.midnightCard
                          : c.surface,
                    borderWidth: activePanel === 'members' ? 0 : 1,
                    borderColor: c.border,
                  }}
                  delayPressIn={0}
                >
                  <AppIcon
                    name="Users"
                    size={15}
                    color={activePanel === 'members' ? c.onAccent : c.textPrimary}
                  />
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '700',
                      color: activePanel === 'members' ? c.onAccent : c.textPrimary,
                    }}
                  >
                    Members
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => onOpenChat?.(group.id)}
                  activeOpacity={0.85}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 16,
                    paddingVertical: 9,
                    borderRadius: 999,
                    backgroundColor: isDark ? c.midnightCard : c.surface,
                    borderWidth: 1,
                    borderColor: c.border,
                  }}
                  delayPressIn={0}
                >
                  <AppIcon name="MessageSquare" size={15} color={c.accent} />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>Chat</Text>
                </TouchableOpacity>
              </ScrollView>

              {/* 4. In-Place Active Panel */}
              {activePanel === 'settle' ? (
                <View style={{ paddingHorizontal: 18, gap: 12 }}>
                  {(() => {
                    const stat = balancesData?.stats?.find((x) => x.currency === group.currency);
                    if (!stat || stat.rawPaymentCount === 0) return null;
                    const saves = stat.rawPaymentCount - stat.simplifiedPaymentCount;
                    const isSimplified = Boolean(balancesData?.simplifyDebts ?? group.simplifyDebts);
                    const toggleSimplify = async (next: boolean) => {
                      if (enablingSimplify || next === isSimplified) return;
                      setEnablingSimplify(true);
                      try {
                        await groupsApi.updateGroup(group.id, { simplifyDebts: next });
                        invalidateAllGroupsFinancialViews(group.id);
                        await Promise.all([refetch(), refetchBalances()]);
                        toast.success(
                          next ? 'Smart Settle enabled.' : 'Smart Settle disabled.',
                          next ? 'Smart Settle Enabled' : 'Smart Settle Disabled',
                        );
                      } catch (err: any) {
                        const { title, message } = describeApiError(err, 'update smart settle');
                        toast.error(message, title);
                      } finally {
                        setEnablingSimplify(false);
                      }
                    };

                    return (
                      <View
                        style={[
                          s.card,
                          {
                            gap: 10,
                            padding: 14,
                          },
                        ]}
                      >
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                          }}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <AppIcon name="Sparkles" size={16} color={c.accent} />
                            <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>
                              Smart Settle
                            </Text>
                          </View>

                          <View
                            style={{
                              flexDirection: 'row',
                              padding: 3,
                              borderRadius: 999,
                              backgroundColor: isDark
                                ? c.midnightSubtle
                                : c.backgroundSecondary,
                              borderWidth: 1,
                              borderColor: c.border,
                            }}
                          >
                            <TouchableOpacity
                              disabled={enablingSimplify}
                              onPress={() => toggleSimplify(true)}
                              activeOpacity={0.75}
                              style={{
                                paddingHorizontal: 12,
                                paddingVertical: 5,
                                borderRadius: 999,
                                backgroundColor: isSimplified ? c.accent : 'transparent',
                              }}
                              delayPressIn={0}
                            >
                              <Text
                                style={{
                                  fontSize: 12,
                                  fontWeight: '700',
                                  color: isSimplified ? c.onAccent : c.textMuted,
                                }}
                              >
                                Enable
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              disabled={enablingSimplify}
                              onPress={() => toggleSimplify(false)}
                              activeOpacity={0.75}
                              style={{
                                paddingHorizontal: 12,
                                paddingVertical: 5,
                                borderRadius: 999,
                                backgroundColor: !isSimplified
                                  ? isDark
                                    ? '#FFFFFF'
                                    : c.navyPrimary
                                  : 'transparent',
                              }}
                              delayPressIn={0}
                            >
                              <Text
                                style={{
                                  fontSize: 12,
                                  fontWeight: '700',
                                  color: !isSimplified
                                    ? isDark
                                      ? '#000000'
                                      : '#FFFFFF'
                                    : c.textMuted,
                                }}
                              >
                                Disable
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>

                        <Text style={{ fontSize: 12, color: c.textMuted, lineHeight: 17 }}>
                          {isSimplified
                            ? saves > 0
                              ? `Simplified ${stat.rawPaymentCount} payments into ${stat.simplifiedPaymentCount} for ${group.name}. Everyone's net balance stays the same.`
                              : `Active for ${group.name} (${stat.simplifiedPaymentCount} ${stat.simplifiedPaymentCount === 1 ? 'payment' : 'payments'} total).`
                            : saves > 0
                              ? `Simplifies ${stat.rawPaymentCount} payments down to ${stat.simplifiedPaymentCount} for ${group.name} while keeping everyone's net balance identical.`
                              : `${group.name} is already at the minimum ${stat.rawPaymentCount} ${stat.rawPaymentCount === 1 ? 'payment' : 'payments'}.`}
                        </Text>
                      </View>
                    );
                  })()}

                  {balancesLoading ? (
                    <GroupsLoadingBlock variant="list" />
                  ) : (balancesData?.suggestedRepayments ?? []).length === 0 ? (
                    <GroupsEmptyState
                      icon="CheckCircle2"
                      title="All settled up!"
                      description="There are no pending expense balances to settle in this group."
                    />
                  ) : (
                    (() => {
                      const allDebts = balancesData?.suggestedRepayments ?? [];
                      const myDebts = allDebts.filter(
                        (d) => Boolean(user?.id) && (d.fromUserId === user?.id || d.toUserId === user?.id),
                      );
                      const otherDebts = allDebts.filter(
                        (d) => !(Boolean(user?.id) && (d.fromUserId === user?.id || d.toUserId === user?.id)),
                      );
                      const visibleDebts = showOtherGroupDebts ? allDebts : myDebts.length > 0 ? myDebts : allDebts;

                      return (
                        <View style={{ gap: 10 }}>
                          <Text style={{ fontSize: 14, fontWeight: '800', color: c.textPrimary }}>
                            Select a balance to settle
                          </Text>

                          {visibleDebts.map((debt, idx) => {
                            const sym = getCurrencySymbol(debt.currency);
                            const amtText = formatPaise(debt.amountMinor, { currencySymbol: sym });
                            const iOwe = Boolean(user?.id) && debt.fromUserId === user?.id;
                            const owedToMe = Boolean(user?.id) && debt.toUserId === user?.id;
                            const counterpartyName = iOwe ? debt.toDisplayName : debt.fromDisplayName;
                            const rowKey = `${debt.fromMemberId}-${debt.toMemberId}-${debt.currency}-${idx}`;

                            return (
                              <TouchableOpacity
                                key={rowKey}
                                testID={`settle-row-${idx}`}
                                onPress={() => {
                                  if (iOwe || owedToMe) setPayDebt(debt);
                                }}
                                activeOpacity={iOwe || owedToMe ? 0.8 : 1}
                                style={[
                                  s.card,
                                  {
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 12,
                                    padding: 14,
                                  },
                                ]}
                                delayPressIn={0}
                              >
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                                  <Avatar name={counterpartyName} size={40} />
                                  <View style={{ flex: 1 }}>
                                    <Text style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }} numberOfLines={1}>
                                      {iOwe || owedToMe
                                        ? counterpartyName
                                        : `${debt.fromDisplayName} → ${debt.toDisplayName}`}
                                    </Text>
                                    {!(iOwe || owedToMe) ? (
                                      <Text style={{ fontSize: 12, color: c.textMuted }}>Other group balance</Text>
                                    ) : null}
                                  </View>
                                </View>

                                <View style={{ alignItems: 'flex-end' }}>
                                  <Text
                                    style={{
                                      fontSize: 11,
                                      fontWeight: '600',
                                      color: iOwe ? c.negative : owedToMe ? c.positive : c.textMuted,
                                    }}
                                  >
                                    {iOwe ? 'you owe' : owedToMe ? 'you are owed' : 'owes'}
                                  </Text>
                                  <Text
                                    style={{
                                      fontSize: 15,
                                      fontWeight: '800',
                                      color: iOwe ? c.negative : owedToMe ? c.positive : c.textSecondary,
                                    }}
                                  >
                                    {amtText}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            );
                          })}

                          {otherDebts.length > 0 && myDebts.length > 0 ? (
                            <TouchableOpacity
                              onPress={() => setShowOtherGroupDebts((v) => !v)}
                              style={{ paddingVertical: 6, alignSelf: 'flex-start' }}
                              delayPressIn={0}
                            >
                              <Text style={{ fontSize: 13, fontWeight: '700', color: c.accent }}>
                                {showOtherGroupDebts ? 'Hide other balances' : 'More options'}
                              </Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      );
                    })()
                  )}
                </View>
              ) : activePanel === 'charts' ? (
                <View style={{ paddingHorizontal: 18, gap: 12 }}>
                  {insightsLoading ? (
                    <GroupsLoadingBlock variant="insights" />
                  ) : insights ? (() => {
                    const sym = getCurrencySymbol(group.currency);
                    const totalEntry =
                      insights.totalSpendingByCurrency.find((t) => t.currency === group.currency) ??
                      insights.totalSpendingByCurrency[0];
                    const totalMinor = BigInt(totalEntry?.amountMinor ?? '0');
                    const memberCount = Math.max(1, group.memberCount);
                    const perPersonMinor = totalMinor / BigInt(memberCount);
                    const cats = insights.categoryBreakdown ?? [];
                    const topCat = cats[0];
                    const CHART_PALETTE = [
                      c.accent,
                      '#10B981',
                      '#3B82F6',
                      '#8B5CF6',
                      '#EC4899',
                      '#14B8A6',
                    ];
                    const membersSorted = [...(insights.memberSpending ?? [])].sort((a, b) => {
                      const diff = BigInt(b.paidMinor) - BigInt(a.paidMinor);
                      return diff > 0n ? 1 : diff < 0n ? -1 : 0;
                    });
                    const maxPaid = membersSorted.reduce(
                      (mx, m) => (BigInt(m.paidMinor) > mx ? BigInt(m.paidMinor) : mx),
                      1n,
                    );
                    const topPayer = membersSorted[0];

                    return (
                      <>
                        {/* 1. Key Spending Metrics */}
                        <View style={[s.card, { gap: 12, padding: 14 }]}>
                          <Text style={s.sectionTitle}>Spending Summary</Text>
                          <View style={{ flexDirection: 'row', gap: 10 }}>
                            <View
                              style={{
                                flex: 1,
                                padding: 10,
                                borderRadius: 12,
                                backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                                gap: 2,
                              }}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '600', color: c.textMuted }}>
                                Total Spend
                              </Text>
                              <Text style={{ fontSize: 17, fontWeight: '800', color: c.textPrimary }}>
                                {formatPaise(totalMinor.toString(), { currencySymbol: sym })}
                              </Text>
                            </View>
                            <View
                              style={{
                                flex: 1,
                                padding: 10,
                                borderRadius: 12,
                                backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                                gap: 2,
                              }}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '600', color: c.textMuted }}>
                                Avg / Person
                              </Text>
                              <Text style={{ fontSize: 17, fontWeight: '800', color: c.accent }}>
                                {formatPaise(perPersonMinor.toString(), { currencySymbol: sym })}
                              </Text>
                            </View>
                          </View>

                          {(topCat || topPayer) ? (
                            <View style={{ flexDirection: 'row', gap: 10 }}>
                              {topCat ? (
                                <View
                                  style={{
                                    flex: 1,
                                    padding: 10,
                                    borderRadius: 12,
                                    backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                                    gap: 2,
                                  }}
                                >
                                  <Text style={{ fontSize: 11, fontWeight: '600', color: c.textMuted }}>
                                    Top Category
                                  </Text>
                                  <Text
                                    style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}
                                    numberOfLines={1}
                                  >
                                    {topCat.category} ({Math.round(topCat.percentage)}%)
                                  </Text>
                                </View>
                              ) : null}
                              {topPayer && BigInt(topPayer.paidMinor) > 0n ? (
                                <View
                                  style={{
                                    flex: 1,
                                    padding: 10,
                                    borderRadius: 12,
                                    backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                                    gap: 2,
                                  }}
                                >
                                  <Text style={{ fontSize: 11, fontWeight: '600', color: c.textMuted }}>
                                    Top Payer
                                  </Text>
                                  <Text
                                    style={{ fontSize: 13, fontWeight: '700', color: c.positive }}
                                    numberOfLines={1}
                                  >
                                    {topPayer.displayName}
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                          ) : null}
                        </View>

                        {/* 2. Category Breakdown with Segmented Bar */}
                        <View style={[s.card, { gap: 12, padding: 14 }]}>
                          <Text style={s.sectionTitle}>Category Breakdown</Text>
                          {cats.length === 0 ? (
                            <Text style={{ fontSize: 13, color: c.textMuted }}>
                              No category spending yet.
                            </Text>
                          ) : (
                            <>
                              <View
                                style={{
                                  flexDirection: 'row',
                                  height: 10,
                                  borderRadius: 5,
                                  overflow: 'hidden',
                                  gap: 2,
                                }}
                              >
                                {cats.map((cat, idx) => (
                                  <View
                                    key={`seg-${cat.category}`}
                                    style={{
                                      flex: Math.max(2, cat.percentage),
                                      backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length],
                                    }}
                                  />
                                ))}
                              </View>

                              {cats.map((cat, idx) => {
                                const barColor = CHART_PALETTE[idx % CHART_PALETTE.length];
                                return (
                                  <View key={cat.category} style={{ gap: 5 }}>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                                        <View
                                          style={{
                                            width: 8,
                                            height: 8,
                                            borderRadius: 4,
                                            backgroundColor: barColor,
                                          }}
                                        />
                                        <Text style={{ fontSize: 13, fontWeight: '600', color: c.textPrimary }}>
                                          {cat.category}
                                        </Text>
                                      </View>
                                      <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                                        {formatPaise(cat.amountMinor, { currencySymbol: sym })}{' '}
                                        <Text style={{ color: c.textMuted, fontWeight: '600' }}>
                                          ({Math.round(cat.percentage)}%)
                                        </Text>
                                      </Text>
                                    </View>
                                    <View
                                      style={{
                                        height: 6,
                                        borderRadius: 3,
                                        backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                                        overflow: 'hidden',
                                      }}
                                    >
                                      <View
                                        style={{
                                          width: `${Math.min(100, Math.max(4, cat.percentage))}%`,
                                          height: '100%',
                                          backgroundColor: barColor,
                                        }}
                                      />
                                    </View>
                                  </View>
                                );
                              })}
                            </>
                          )}
                        </View>

                        {/* 3. Member Contributions (Paid vs Fair Share) */}
                        {membersSorted.length > 0 ? (
                          <View style={[s.card, { gap: 12, padding: 14 }]}>
                            <Text style={s.sectionTitle}>Who Paid vs. Fair Share</Text>
                            {membersSorted.map((m) => {
                              const paid = BigInt(m.paidMinor);
                              const share = BigInt(m.shareMinor);
                              const pctOfTop =
                                maxPaid > 0n ? Number((paid * 100n) / maxPaid) : 0;
                              const net = paid - share;
                              const isPositive = net > 0n;
                              const isNegative = net < 0n;
                              return (
                                <View key={m.memberId} style={{ gap: 5 }}>
                                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                                      {m.displayName}
                                    </Text>
                                    <Text style={{ fontSize: 12, color: c.textMuted }}>
                                      Paid{' '}
                                      <Text style={{ fontWeight: '700', color: c.textPrimary }}>
                                        {formatPaise(paid.toString(), { currencySymbol: sym })}
                                      </Text>
                                      {' · '}
                                      Share{' '}
                                      <Text style={{ fontWeight: '700', color: c.textSecondary }}>
                                        {formatPaise(share.toString(), { currencySymbol: sym })}
                                      </Text>
                                    </Text>
                                  </View>
                                  <View
                                    style={{
                                      height: 6,
                                      borderRadius: 3,
                                      backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                                      overflow: 'hidden',
                                    }}
                                  >
                                    <View
                                      style={{
                                        width: `${Math.min(100, Math.max(paid > 0n ? 4 : 0, pctOfTop))}%`,
                                        height: '100%',
                                        backgroundColor: isPositive
                                          ? c.positive
                                          : isNegative
                                            ? c.accent
                                            : c.textMuted,
                                      }}
                                    />
                                  </View>
                                </View>
                              );
                            })}
                          </View>
                        ) : null}
                      </>
                    );
                  })() : (
                    <GroupsEmptyState
                      icon="BarChart3"
                      title="No chart data yet"
                      description="Add expenses in this group to see spending insights."
                    />
                  )}
                </View>
              ) : activePanel === 'balances' ? (
                <View style={{ paddingHorizontal: 18, gap: 10 }}>
                  {balancesLoading ? (
                    <GroupsLoadingBlock variant="list" />
                  ) : (balancesData?.memberNetBalances ?? []).length === 0 ? (
                    <GroupsEmptyState
                      icon="CheckCircle2"
                      title="All settled up!"
                      description="No pending balances between members in this group."
                    />
                  ) : (
                    <>
                      {[...(balancesData?.memberNetBalances ?? [])]
                        .sort((a, b) => {
                          const aMe = a.userId === user?.id || a.isCurrentUser ? 1 : 0;
                          const bMe = b.userId === user?.id || b.isCurrentUser ? 1 : 0;
                          if (aMe !== bMe) return bMe - aMe;
                          const aNet = BigInt(a.balancesByCurrency[0]?.netMinor ?? '0');
                          const bNet = BigInt(b.balancesByCurrency[0]?.netMinor ?? '0');
                          if ((aNet !== 0n) !== (bNet !== 0n)) return aNet !== 0n ? -1 : 1;
                          return 0;
                        })
                        .map((member) => {
                          const bal =
                            member.balancesByCurrency.find((b) => b.currency === group.currency) ??
                            member.balancesByCurrency[0];
                          const net = BigInt(bal?.netMinor ?? '0');
                          const absNet = net < 0n ? -net : net;
                          const cur = bal?.currency ?? group.currency;
                          const sym = getCurrencySymbol(cur);
                          const amt = formatPaise(absNet.toString(), { currencySymbol: sym });
                          const memberDebts = (balancesData?.suggestedRepayments ?? []).filter(
                            (d) =>
                              d.fromMemberId === member.memberId ||
                              d.toMemberId === member.memberId,
                          );
                          const isExpanded =
                            expandedBalanceMemberId !== null
                              ? expandedBalanceMemberId === member.memberId
                              : (member.userId === user?.id || member.isCurrentUser) &&
                                memberDebts.length > 0;

                          return (
                            <View key={member.memberId} style={[s.card, { padding: 14, gap: 10 }]}>
                              <TouchableOpacity
                                activeOpacity={0.75}
                                onPress={() =>
                                  setExpandedBalanceMemberId((prev) =>
                                    prev === member.memberId ? '' : member.memberId,
                                  )
                                }
                                style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
                                delayPressIn={0}
                              >
                                <Avatar
                                  name={member.displayName}
                                  avatarUrl={member.avatarUrl}
                                  isGuest={member.isGuest}
                                  size={40}
                                />
                                <View style={{ flex: 1 }}>
                                  {net === 0n ? (
                                    <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>
                                      {member.displayName} is settled up
                                    </Text>
                                  ) : net < 0n ? (
                                    <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>
                                      {member.displayName} owes{' '}
                                      <Text style={{ color: c.negative }}>{amt}</Text> in total
                                    </Text>
                                  ) : (
                                    <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>
                                      {member.displayName} gets back{' '}
                                      <Text style={{ color: c.positive }}>{amt}</Text> in total
                                    </Text>
                                  )}
                                </View>
                                {memberDebts.length > 0 ? (
                                  <AppIcon
                                    name={isExpanded ? 'ChevronUp' : 'ChevronDown'}
                                    size={18}
                                    color={c.textMuted}
                                  />
                                ) : null}
                              </TouchableOpacity>

                              {isExpanded && memberDebts.length > 0 ? (
                                <View
                                  style={{
                                    paddingLeft: 12,
                                    borderLeftWidth: 2,
                                    borderLeftColor: c.border,
                                    gap: 12,
                                  }}
                                >
                                  {memberDebts.map((debt, idx) => {
                                    const dSym = getCurrencySymbol(debt.currency);
                                    const dAmt = formatPaise(debt.amountMinor, {
                                      currencySymbol: dSym,
                                    });
                                    const iAmInvolved =
                                      debt.fromUserId === user?.id || debt.toUserId === user?.id;
                                    const canRemind =
                                      Boolean(debt.fromUserId) && debt.fromUserId !== user?.id;
                                    return (
                                      <View
                                        key={`${debt.fromMemberId}-${debt.toMemberId}-${idx}`}
                                        style={{ gap: 8 }}
                                      >
                                        <Text style={{ fontSize: 13, color: c.textSecondary, fontWeight: '600' }}>
                                          {debt.fromDisplayName} owes{' '}
                                          <Text
                                            style={{
                                              fontWeight: '800',
                                              color:
                                                debt.fromMemberId === member.memberId
                                                  ? c.negative
                                                  : c.positive,
                                            }}
                                          >
                                            {dAmt}
                                          </Text>{' '}
                                          to {debt.toDisplayName}
                                        </Text>
                                        {(canRemind || iAmInvolved) ? (
                                          <View style={{ flexDirection: 'row', gap: 8 }}>
                                            {canRemind ? (
                                              <TouchableOpacity
                                                onPress={(e)=>{const t=e.currentTarget as any;const scope={debtorId:debt.fromUserId!,groupId:group.id,currency:debt.currency};if(typeof t?.measureInWindow==='function'){t.measureInWindow((x:number,y:number,width:number,height:number)=>requests.open(scope,{x,y,width,height}));}else{requests.open(scope,{x:e.nativeEvent.pageX,y:e.nativeEvent.pageY});}}}
                                                style={[
                                                  s.secondaryBtn,
                                                  {
                                                    paddingVertical: 6,
                                                    paddingHorizontal: 12,
                                                    borderRadius: 999,
                                                    borderWidth: 1,
                                                    borderColor: c.border,
                                                    flexDirection: 'row',
                                                    alignItems: 'center',
                                                    gap: 5,
                                                  },
                                                ]}
                                                delayPressIn={0}
                                              >
                                                <Text style={[s.secondaryBtnText, { fontSize: 12 }]}>
                                                  Remind
                                                </Text>
                                              </TouchableOpacity>
                                            ) : null}
                                            {iAmInvolved ? (
                                              <TouchableOpacity
                                                onPress={() => setActivePanel('settle')}
                                                style={[
                                                  s.secondaryBtn,
                                                  {
                                                    paddingVertical: 6,
                                                    paddingHorizontal: 14,
                                                    borderColor: c.accent,
                                                  },
                                                ]}
                                                delayPressIn={0}
                                              >
                                                <Text
                                                  style={[
                                                    s.secondaryBtnText,
                                                    { fontSize: 12, color: c.accent },
                                                  ]}
                                                >
                                                  Settle up
                                                </Text>
                                              </TouchableOpacity>
                                            ) : null}
                                          </View>
                                        ) : null}
                                      </View>
                                    );
                                  })}
                                </View>
                              ) : null}
                            </View>
                          );
                        })}

                      {(() => {
                        const stat = balancesData?.stats?.find((x) => x.currency === group.currency);
                        const saves = stat ? stat.rawPaymentCount - stat.simplifiedPaymentCount : 0;
                        if (balancesData?.simplifyDebts || saves <= 0) return null;
                        return (
                          <View
                            style={[
                              s.card,
                              {
                                gap: 10,
                                borderColor: `${c.accent}55`,
                                backgroundColor: isDark ? c.midnightCard : c.surface,
                              },
                            ]}
                          >
                            <Text style={{ fontSize: 13, fontWeight: '600', color: c.textPrimary }}>
                              Turning on simplify debts would save your group {saves}{' '}
                              {saves === 1 ? 'repayment' : 'repayments'}.
                            </Text>
                            <TouchableOpacity
                              disabled={enablingSimplify}
                              onPress={async () => {
                                if (enablingSimplify) return;
                                setEnablingSimplify(true);
                                try {
                                  await groupsApi.updateGroup(group.id, { simplifyDebts: true });
                                  invalidateAllGroupsFinancialViews(group.id);
                                  await Promise.all([refetch(), refetchBalances()]);
                                  toast.success('Simplify debts enabled for this group.', 'Updated');
                                } catch (err: any) {
                                  const { title, message } = describeApiError(
                                    err,
                                    'enable simplify debts',
                                  );
                                  toast.error(message, title);
                                } finally {
                                  setEnablingSimplify(false);
                                }
                              }}
                              style={{ alignSelf: 'flex-end' }}
                              delayPressIn={0}
                            >
                              <Text style={{ fontSize: 13, fontWeight: '800', color: c.accent }}>
                                {enablingSimplify ? 'Turning on...' : 'Turn on now'}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        );
                      })()}
                    </>
                  )}
                </View>
              ) : activePanel === 'members' ? (
                <View style={{ paddingHorizontal: 18, gap: 10 }}>
                  {group.members.map((m) => (
                    <View
                      key={m.id}
                      style={[
                        s.card,
                        { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12 },
                      ]}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                        <Avatar name={m.displayName} avatarUrl={m.avatarUrl} isGuest={m.isGuest} size={40} />
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }}>
                            {m.displayName}
                          </Text>
                          {m.username ? (
                            <Text style={{ fontSize: 12, color: c.textMuted }}>@{m.username}</Text>
                          ) : m.isGuest ? (
                            <Text style={{ fontSize: 12, color: c.warning }}>Guest</Text>
                          ) : null}
                        </View>
                      </View>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: c.textMuted }}>
                        {m.role}
                      </Text>
                    </View>
                  ))}
                  <TouchableOpacity
                    onPress={() => onOpenMembers(group)}
                    style={s.secondaryBtn}
                    delayPressIn={0}
                  >
                    <AppIcon name="UserPlus" size={16} color={c.accent} />
                    <Text style={[s.secondaryBtnText, { color: c.accent }]}>
                      Add or Invite Members
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={{ paddingHorizontal: 18, gap: 14 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    height: 46,
                    paddingHorizontal: 18,
                    borderRadius: 999,
                    backgroundColor: isDark
                      ? '#000000'
                      : 'rgba(241, 245, 249, 0.95)',
                    borderWidth: 1,
                    borderColor: isDark
                      ? 'rgba(255, 255, 255, 0.2)'
                      : 'rgba(255, 255, 255, 0.95)',
                    shadowColor: isDark ? '#000000' : '#64748B',
                    shadowOffset: { width: 0, height: 4 },
                    shadowOpacity: isDark ? 0 : 0.14,
                    shadowRadius: 10,
                    elevation: isDark ? 0 : 3,
                    gap: 10,
                  }}
                >
                  <TextInput
                    value={search}
                    onChangeText={setSearch}
                    placeholder="Search expenses in this group..."
                    placeholderTextColor={isDark ? 'rgba(255, 255, 255, 0.55)' : '#8E99A9'}
                    style={{
                      flex: 1,
                      fontSize: 14,
                      color: c.textPrimary,
                      paddingVertical: 0,
                    }}
                  />
                  {search.length > 0 ? (
                    <TouchableOpacity
                      onPress={() => setSearch('')}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      delayPressIn={0}
                    >
                      <AppIcon name="X" size={16} color={isDark ? 'rgba(255, 255, 255, 0.65)' : '#64748B'} />
                    </TouchableOpacity>
                  ) : (
                    <AppIcon
                      name="Search"
                      size={17}
                      color={isDark ? 'rgba(255, 255, 255, 0.65)' : '#7C8798'}
                    />
                  )}
                </View>

                {loadingExp ? (
                  <GroupsLoadingBlock variant="list" />
                ) : monthSections.length === 0 ? (
                  <GroupsEmptyState
                    icon="Receipt"
                    title="No expenses yet"
                    description="Tap Add expense below to split your first bill in this group."
                    actionLabel="Add Expense"
                    onAction={() => onAddExpense(group)}
                  />
                ) : (
                  monthSections.map((sec) => (
                    <View key={sec.monthKey} style={{ gap: 10 }}>
                      <Text style={{ fontSize: 13, fontWeight: '800', color: c.textSecondary }}>
                        {sec.monthLabel}
                      </Text>

                      {sec.items.map((item) => {
                        const dayMonth = !Number.isNaN(item.date.getTime())
                          ? item.date.toLocaleDateString('en-IN', { month: 'short' })
                          : '—';
                        const dayNum = !Number.isNaN(item.date.getTime())
                          ? String(item.date.getDate()).padStart(2, '0')
                          : '—';

                        if (item.kind === 'settlement') {
                          const st = item.data;
                          return (
                            <View
                              key={`st-${st.id}`}
                              style={[
                                s.card,
                                {
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  padding: 12,
                                  gap: 12,
                                },
                              ]}
                            >
                              <View style={{ width: 32, alignItems: 'center' }}>
                                <Text style={{ fontSize: 11, fontWeight: '600', color: c.textMuted }}>
                                  {dayMonth}
                                </Text>
                                <Text style={{ fontSize: 15, fontWeight: '800', color: c.textPrimary }}>
                                  {dayNum}
                                </Text>
                              </View>
                              <View
                                style={{
                                  width: 40,
                                  height: 40,
                                  borderRadius: 12,
                                  backgroundColor: c.positiveBg,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <AppIcon name="CheckCircle2" size={19} color={c.positive} />
                              </View>
                              <Text
                                style={{ flex: 1, fontSize: 14, fontWeight: '600', color: c.textPrimary }}
                                numberOfLines={2}
                              >
                                {st.fromDisplayName} paid {st.toDisplayName}{' '}
                                {formatPaise(st.amountMinor, {
                                  currencySymbol: getCurrencySymbol(st.currency),
                                })}
                              </Text>
                            </View>
                          );
                        }

                        const exp = item.data;
                        const sym = getCurrencySymbol(exp.currency);
                        let myNet = 0n;
                        if (exp.myNetMinor !== undefined) {
                          myNet = toPaiseBigInt(exp.myNetMinor);
                        } else {
                          let myPaid = 0n;
                          for (const p of exp.payers ?? []) {
                            if (
                              (user?.id && p.userId === user.id) ||
                              (user?.id && (p as any).participantKey === `u:${user.id}`)
                            ) {
                              myPaid += toPaiseBigInt(p.paidAmountMinor);
                            }
                          }
                          let myOwed = 0n;
                          for (const sp of exp.splits ?? []) {
                            if (
                              (user?.id && sp.userId === user.id) ||
                              (user?.id && (sp as any).participantKey === `u:${user.id}`)
                            ) {
                              myOwed += toPaiseBigInt(
                                sp.owedAmountMinor ?? (sp as any).shareMinor ?? '0',
                              );
                            }
                          }
                          myNet = myPaid - myOwed;
                        }
                        const payerNames =
                          (exp.payers ?? [])
                            .map((p) => {
                              if (p.displayName) return p.displayName;
                              if (user?.id && p.userId === user.id) return 'You';
                              const m = group.members.find((mem) => mem.userId && mem.userId === p.userId);
                              return m?.displayName || 'Member';
                            })
                            .join(', ') || 'Member';
                        const iconCfg = getCategoryIconConfig(
                          (exp as any).categoryKey || exp.category || 'Other',
                          isDark,
                        );

                        return (
                          <TouchableOpacity
                            key={`exp-${exp.id}`}
                            onPress={() => onOpenExpense(exp.id)}
                            activeOpacity={0.85}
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
                            delayPressIn={0}
                          >
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                              <View style={{ width: 32, alignItems: 'center' }}>
                                <Text style={{ fontSize: 11, fontWeight: '600', color: c.textMuted }}>
                                  {dayMonth}
                                </Text>
                                <Text style={{ fontSize: 15, fontWeight: '800', color: c.textPrimary }}>
                                  {dayNum}
                                </Text>
                              </View>

                              <View
                                style={{
                                  width: 40,
                                  height: 40,
                                  borderRadius: 12,
                                  backgroundColor: isDark ? c.midnightSubtle : c.surfacePaleBlue,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <AppIcon name={iconCfg.iconName} size={19} color={c.accent} />
                              </View>

                              <View style={{ flex: 1, gap: 2 }}>
                                <Text
                                  style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }}
                                  numberOfLines={1}
                                >
                                  {exp.title}
                                </Text>
                                <Text style={{ fontSize: 12, color: c.textMuted }} numberOfLines={1}>
                                  {paidForLabel(exp, user?.id)
                                    ? `${paidForLabel(exp, user?.id)} · `
                                    : `${payerNames} paid `}
                                  {formatPaise(exp.totalAmountMinor, { currencySymbol: sym })}
                                </Text>
                              </View>
                            </View>

                            <View style={{ alignItems: 'flex-end' }}>
                              {myNet === 0n ? (
                                <Text style={{ fontSize: 11, fontWeight: '600', color: c.textMuted }}>
                                  settled
                                </Text>
                              ) : myNet > 0n ? (
                                <>
                                  <Text style={{ fontSize: 11, fontWeight: '600', color: c.positive }}>
                                    you lent
                                  </Text>
                                  <Text style={{ fontSize: 14, fontWeight: '700', color: c.positive }}>
                                    {formatPaise(myNet.toString(), { currencySymbol: sym })}
                                  </Text>
                                </>
                              ) : (
                                <>
                                  <Text style={{ fontSize: 11, fontWeight: '600', color: c.negative }}>
                                    you borrowed
                                  </Text>
                                  <Text style={{ fontSize: 14, fontWeight: '700', color: c.negative }}>
                                    {formatPaise((-myNet).toString(), { currencySymbol: sym })}
                                  </Text>
                                </>
                              )}
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ))
                )}

                {nextCursor ? (
                  loadingMore ? (
                    <LoadMoreSkeleton count={2} />
                  ) : (
                    <TouchableOpacity
                      onPress={() => loadExpenses(nextCursor)}
                      disabled={loadingMore}
                      style={[s.secondaryBtn, { marginTop: 4 }]}
                      delayPressIn={0}
                    >
                      <Text style={s.secondaryBtnText}>Load More Expenses</Text>
                    </TouchableOpacity>
                  )
                ) : null}
              </View>
              )}
            </ScrollView>

            {/* Bottom-right floating pills: Paid for / Lent, and Add expense */}
            <View
              pointerEvents="box-none"
              style={{ position: 'absolute', right: 18, bottom: 22, flexDirection: 'row', alignItems: 'center', gap: 10 }}
            >
            <TouchableOpacity
              testID="group-paid-for"
              onPress={() =>
                setPaidForCtx({
                  groupId: group.id,
                  label: group.name,
                  currency: group.currency,
                  people: group.members
                    .filter((m) => m.userId !== user?.id)
                    .map((m) => ({
                      memberId: m.userId ?? m.id,
                      userId: m.userId,
                      displayName: m.displayName,
                      avatarUrl: m.avatarUrl,
                      isGuest: m.isGuest,
                    })),
                })
              }
              activeOpacity={0.9}
              accessibilityRole="button"
              accessibilityLabel="Paid for someone or lent money"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 14,
                paddingVertical: 13,
                borderRadius: 999,
                backgroundColor: isDark ? '#000000' : c.surface,
                borderWidth: 1,
                borderColor: c.border,
                shadowColor: '#000000',
                shadowOffset: { width: 0, height: 6 },
                shadowOpacity: isDark ? 0 : 0.08,
                shadowRadius: 12,
                elevation: isDark ? 0 : 3,
              }}
              delayPressIn={0}
            >
              <AppIcon name="ArrowUpRight" size={16} color={c.textPrimary} />
              <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>Paid for / Lent</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => onAddExpense(group)}
              activeOpacity={0.9}
              accessibilityRole="button"
              accessibilityLabel="Add group expense"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                paddingHorizontal: 18,
                paddingVertical: 13,
                borderRadius: 999,
                backgroundColor: isDark ? '#000000' : '#FAE8FF',
                borderWidth: 1,
                borderColor: isDark ? 'rgba(232, 121, 249, 0.4)' : '#F0ABFC',
                shadowColor: isDark ? '#000000' : '#C026D3',
                shadowOffset: { width: 0, height: 6 },
                shadowOpacity: isDark ? 0 : 0.16,
                shadowRadius: 12,
                elevation: isDark ? 0 : 5,
              }}
              delayPressIn={0}
            >
              <AppIcon name="Receipt" size={17} color={isDark ? '#F5D0FE' : '#86198F'} />
              <Text style={{ fontSize: 14, fontWeight: '700', color: isDark ? '#F5D0FE' : '#86198F' }}>
                Add expense
              </Text>
            </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </View>
      <PayPersonSheet
        visible={Boolean(payRequest)}
        request={payRequest}
        onClose={() => setPayDebt(null)}
        onRecord={async (p) => {
          try {
            await recordGroupPayment(p);
          } catch (err: any) {
            const { message } = describeApiError(err, 'record payment');
            throw new Error(message);
          }
        }}
      />
      <PaidForSheet
        visible={Boolean(paidForCtx)}
        context={paidForCtx}
        onClose={() => setPaidForCtx(null)}
        onAskToPay={(person) =>
          person.userId && group
            ? requests.open({ debtorId: person.userId, groupId: group.id, currency: paidForCtx?.currency ?? group.currency })
            : undefined
        }
      />
      {requests.sheet}
    </BottomSheetModal>
  );
});
