import React, { useState, useRef, useCallback, useEffect } from 'react';
import { Linking } from 'react-native';
import {
  AppState,
  StatusBar,
  StyleSheet,
  View,
  Platform,
  Animated,
  useWindowDimensions,
} from 'react-native';
import { describeApiError } from './src/utils/apiErrors';
import {
  SafeAreaProvider,
  initialWindowMetrics,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { BottomTabBar, TabKey } from './src/components/navigation/BottomTabBar';
import { HomeScreen } from './src/screens/HomeScreen';
import { TrackerScreen } from './src/screens/TrackerScreen';
import { GroupsScreen, GroupsDeepLinkRequest } from './src/screens/GroupsScreen';
import { AccountScreen } from './src/screens/AccountScreen';
import {
  AccountTabSkeleton,
  GroupsTabSkeleton,
  TrackerTabSkeleton,
} from './src/components/common/Skeleton';
import { OverviewSkeleton } from './src/components/common/OverviewSkeleton';
import { TabTransitionView } from './src/components/common/TabTransitionView';
import { ToastHost } from './src/components/common/ToastHost';
import { AlertHost } from './src/components/common/AlertHost';
import { alert } from './src/context/AlertContext';
import { ToastProvider, toast } from './src/context/ToastContext';
import { AlertProvider } from './src/context/AlertContext';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import { AuthFlowNavigator } from './src/screens/auth/AuthFlowNavigator';
import { AppLockScreen } from './src/screens/auth/AppLockScreen';
import { BiometricOnboardingScreen } from './src/screens/auth/BiometricOnboardingScreen';
import { SplashScreen } from './src/components/splash/SplashScreen';
import { TransactionModal } from './src/components/finance/TransactionModal';
import {
  CreateTransactionDto,
  Transaction,
  TransactionType,
  UpdateTransactionDto,
} from './src/api/types';
import { transactionsApi } from './src/api/transactions';
import { queryClient } from './src/state/queryClient';
import { notificationService } from './src/services/notificationService';
import { ArthaLink, dateFromKey, parseArthaLink } from './src/navigation/deepLinks';
import { formatPaise } from './src/utils/money';
import { describeTransactionDay } from './src/utils/date';

const TAB_ORDER: TabKey[] = ['Home', 'PE Tracker', 'Groups', 'Account'];

function AppContent() {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { status, user } = useAuth();
  const { isDark } = useTheme();

  // Default launch screen: brand lockup only, no buttons. Shown until the
  // local auth check resolves and its own minimum duration has elapsed.
  const [showSplash, setShowSplash] = useState(true);

  const [currentTab, setCurrentTab] = useState<TabKey>('Home');
  const [isScrolling, setIsScrolling] = useState(false);
  const [pagerScrollEnabled, setPagerScrollEnabled] = useState(true);

  // Horizontal scroll driver
  const scrollX = useRef(new Animated.Value(0)).current;
  const scrollViewRef = useRef<any>(null);

  // Continuous, JS-driven page position (e.g. 1.35 = 35% of the way from tab
  // index 1 to tab index 2) driving the tab bar pill and label expansion live with the finger.
  const scrollProgress = useRef(new Animated.Value(0)).current;

  // Ref mirror of currentTab to avoid stale closures
  const currentTabRef = useRef<TabKey>('Home');

  // Lazy-mount tabs only when visited so startup doesn't load all 4 screens at once
  const [visitedTabs, setVisitedTabs] = useState<Set<TabKey>>(() => new Set(['Home']));
  // Track per-tab visit count so each revisit replays skeleton + entrance animation + fresh reload
  const [tabVisits, setTabVisits] = useState<Record<TabKey, number>>({
    Home: 1,
    'PE Tracker': 0,
    Groups: 0,
    Account: 0,
  });
  const lastActivatedTabRef = useRef<TabKey>('Home');

  const markTabVisited = useCallback((tab: TabKey) => {
    setVisitedTabs((prev) => {
      if (prev.has(tab)) return prev;
      const next = new Set(prev);
      next.add(tab);
      return next;
    });

    if (lastActivatedTabRef.current !== tab) {
      lastActivatedTabRef.current = tab;
      setTabVisits((prev) => ({
        ...prev,
        [tab]: prev[tab] + 1,
      }));
      // Reload fresh data whenever the user visits a tab
      if (tab === 'Home') {
        queryClient.invalidateQueries(['home']);
      } else if (tab === 'PE Tracker') {
        queryClient.invalidateQueries(['transactions']);
      } else if (tab === 'Groups') {
        queryClient.invalidateQueries(['groups']);
        queryClient.invalidateQueries(['overallBalances']);
      }
    }
  }, []);

  // Tracks if scroll was triggered programmatically (via bottom tab tap)
  const isProgrammaticScrollRef = useRef(false);

  // Status and user tracker to cleanly detect login/logout/user transitions
  const prevStatusRef = useRef<string>(status);
  const prevUserIdRef = useRef<string | null | undefined>(user?.id);

  // Synchronize state on authentication / logout / user switch:
  // Reset tab and scroll positions so upon login or logout the app is ALWAYS cleanly on Home.
  useEffect(() => {
    const statusChanged = prevStatusRef.current !== status;
    const isNewUser = prevUserIdRef.current !== user?.id;
    prevStatusRef.current = status;
    prevUserIdRef.current = user?.id;

    if (statusChanged || isNewUser) {
      // Whenever leaving or entering authenticated state, reset to Home tab and clear sensitive server state cache
      if (status !== 'authenticated') {
        queryClient.clear();
      }
      setCurrentTab('Home');
      currentTabRef.current = 'Home';
      setVisitedTabs(new Set(['Home']));
      isProgrammaticScrollRef.current = false;
      scrollX.setValue(0);
      scrollProgress.setValue(0);

      if (status === 'authenticated') {
        requestAnimationFrame(() => {
          scrollViewRef.current?.scrollTo({ x: 0, animated: false });
        });
      }
    }
  }, [status, user?.id, scrollX, scrollProgress]);

  // Real-time synchronization from scroll offset to tab index & progress
  const syncScrollState = useCallback(
    (offsetX: number) => {
      if (windowWidth <= 0) return;
      const rawIndex = offsetX / windowWidth;
      const clampedIndex = Math.min(
        Math.max(rawIndex, 0),
        TAB_ORDER.length - 1,
      );
      // Continuous position driving live tab-bar pill translation & label expansion
      scrollProgress.setValue(clampedIndex);

      // Discrete page index driving icon active state as scroll passes midpoint
      if (!isProgrammaticScrollRef.current) {
        const targetIdx = Math.min(
          Math.max(Math.round(rawIndex), 0),
          TAB_ORDER.length - 1,
        );
        const targetTab = TAB_ORDER[targetIdx];
        if (targetTab && targetTab !== currentTabRef.current) {
          currentTabRef.current = targetTab;
          setCurrentTab(targetTab);
          markTabVisited(targetTab);
        }
      }
    },
    [windowWidth, scrollProgress, markTabVisited],
  );

  // Live scroll listener for buttery-smooth 60/120 FPS swipe sync
  const handleScroll = Animated.event(
    [{ nativeEvent: { contentOffset: { x: scrollX } } }],
    {
      useNativeDriver: false,
      listener: (e: any) => {
        const offsetX = e?.nativeEvent?.contentOffset?.x;
        if (typeof offsetX === 'number') {
          syncScrollState(offsetX);
        }
      },
    },
  );

  // Synchronize bottom tab tap with smooth native scroll
  const handleSelectTab = useCallback(
    (tab: TabKey) => {
      setIsScrolling(false);
      setCurrentTab(tab);
      currentTabRef.current = tab;
      markTabVisited(tab);
      const targetIndex = TAB_ORDER.indexOf(tab);
      if (targetIndex !== -1) {
        isProgrammaticScrollRef.current = true;
        scrollViewRef.current?.scrollTo({
          x: targetIndex * windowWidth,
          animated: true,
        });
      }
    },
    [windowWidth, markTabVisited],
  );

  // Transaction Modal State
  const [modalVisible, setModalVisible] = useState(false);
  const [modalDefaultType, setModalDefaultType] = useState<TransactionType>(TransactionType.EXPENSE);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  // Day a new entry is recorded on: the day picked in PE Tracker, else today.
  const [modalDefaultDate, setModalDefaultDate] = useState<Date | undefined>(undefined);

  const handleOpenAdd = (type: TransactionType = TransactionType.EXPENSE, date?: Date) => {
    setEditingTransaction(null);
    setModalDefaultType(type);
    setModalDefaultDate(date);
    setModalVisible(true);
  };

  const handleOpenEdit = (item: Transaction) => {
    setEditingTransaction(item);
    setModalDefaultType(item.type || TransactionType.EXPENSE);
    setModalVisible(true);
  };

  // ---- Opening an activity from a notification (system tray, in-app or shortcut)
  // PE Tracker jumps to this day when `key` changes.
  const [trackerFocus, setTrackerFocus] = useState<{ date: Date; key: number } | null>(null);
  const [groupsDeepLink, setGroupsDeepLink] = useState<GroupsDeepLinkRequest | null>(null);
  const [pendingLink, setPendingLink] = useState<ArthaLink | null>(null);
  const appReady = !showSplash && status === 'authenticated';

  // Ask for notification permission every time the user opens the authenticated app
  // if notifications are disabled, and sync fresh notifications on foreground.
  const promptedNotifThisLaunchRef = useRef(false);
  useEffect(() => {
    if (!appReady) {
      promptedNotifThisLaunchRef.current = false;
      return;
    }

    const checkAndSyncNotifications = async (shouldPrompt: boolean) => {
      notificationService.syncFromBackend().catch(() => {});
      if (!shouldPrompt || promptedNotifThisLaunchRef.current) return;

      const enabled = await notificationService.hasPermission();
      if (enabled) return;

      promptedNotifThisLaunchRef.current = true;
      alert.show({
        title: 'Enable Notifications',
        message:
          'Turn on notifications so you never miss group splits, payment reminders, or security alerts.',
        type: 'info',
        icon: 'Bell',
        confirmText: 'Enable',
        cancelText: 'Not Now',
        onConfirm: async () => {
          const granted = await notificationService.requestPermission();
          if (!granted) {
            Linking.openSettings().catch(() => {});
          }
        },
      });
    };

    checkAndSyncNotifications(true);

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        checkAndSyncNotifications(false);
      }
    });

    return () => {
      sub.remove();
    };
  }, [appReady]);

  const openLink = useCallback(
    (link: ArthaLink) => {
      if (link.kind === 'newExpense') {
        handleOpenAdd(TransactionType.EXPENSE);
        return;
      }
      if (
        link.kind === 'group' ||
        link.kind === 'userProfile' ||
        link.kind === 'groupInvite' ||
        link.kind === 'sharedExpense'
      ) {
        const id =
          link.kind === 'group'
            ? link.groupId
            : link.kind === 'userProfile'
            ? link.username
            : link.kind === 'groupInvite'
            ? link.token
            : link.expenseId;
        setModalVisible(false);
        setGroupsDeepLink({ key: Date.now(), kind: link.kind, id });
        handleSelectTab('Groups');
        return;
      }
      if (link.notificationId) notificationService.markAsRead(link.notificationId);
      const day = link.date ? dateFromKey(link.date) : null;
      setModalVisible(false);
      if (day) setTrackerFocus({ date: day, key: Date.now() });
      handleSelectTab('PE Tracker');
    },
    // handleOpenAdd only sets state
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [handleSelectTab],
  );

  /** In-app notification tap: same destination as the system notification. */
  const handleOpenNotificationActivity = useCallback(
    (payload: Record<string, unknown> | undefined) => {
      const notifType = typeof payload?.notificationType === 'string' ? payload.notificationType : '';
      if (notifType === 'CONNECTION_REQUEST' || notifType === 'CONNECTION_ACCEPTED') {
        setGroupsDeepLink({ key: Date.now(), kind: 'friendRequests', id: '' });
        handleSelectTab('Groups');
        return true;
      }
      if (notifType === 'GROUP_INVITATION') {
        setGroupsDeepLink({ key: Date.now(), kind: 'invitations', id: '' });
        handleSelectTab('Groups');
        return true;
      }
      const expenseId = typeof payload?.expenseId === 'string' ? payload.expenseId : '';
      if (
        expenseId &&
        (notifType === 'EXPENSE_CREATED' ||
          notifType === 'EXPENSE_UPDATED' ||
          notifType === 'EXPENSE_COMMENT' ||
          notifType === 'RECURRING_EXPENSE_CREATED')
      ) {
        setGroupsDeepLink({ key: Date.now(), kind: 'sharedExpense', id: expenseId });
        handleSelectTab('Groups');
        return true;
      }
      const groupId = typeof payload?.groupId === 'string' ? payload.groupId : '';
      if (
        groupId &&
        (notifType === 'GROUP_MEMBER_ADDED' ||
          notifType === 'SETTLEMENT_CREATED' ||
          notifType === 'SETTLEMENT_REVERSED' ||
          notifType === 'PAYMENT_REMINDER' ||
          notifType === 'EXPENSE_DELETED')
      ) {
        setGroupsDeepLink({ key: Date.now(), kind: 'group', id: groupId });
        handleSelectTab('Groups');
        return true;
      }

      const transactionId = payload?.transactionId;
      if (typeof transactionId !== 'string' || !transactionId) return false;
      const occurredAt = typeof payload?.occurredAt === 'string' ? payload.occurredAt : undefined;
      const d = occurredAt ? new Date(occurredAt) : null;
      const date =
        d && !Number.isNaN(d.getTime())
          ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
          : null;
      openLink({ kind: 'transaction', transactionId, date, notificationId: null });
      return true;
    },
    [openLink, handleSelectTab],
  );

  // Links that open the app (cold start) or arrive while it runs.
  useEffect(() => {
    Linking.getInitialURL()
      .then((url) => {
        const link = parseArthaLink(url);
        if (link) setPendingLink(link);
      })
      .catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => {
      const link = parseArthaLink(url);
      if (link) setPendingLink(link);
    });
    return () => sub.remove();
  }, []);

  // Act on a link once the user is signed in and past splash / app lock.
  useEffect(() => {
    if (!pendingLink || !appReady) return;
    // Let the main screen mount (it resets to Home on sign-in) before moving.
    const timer = setTimeout(() => {
      openLink(pendingLink);
      setPendingLink(null);
    }, 350);
    return () => clearTimeout(timer);
  }, [pendingLink, appReady, openLink]);

  const handleOpenCollaborativeSource = useCallback(
    (tx: Transaction) => {
      const meta = tx.collaborativeMeta;
      if (!meta) return;
      if (meta.sharedExpenseId) {
        setGroupsDeepLink({ key: Date.now(), kind: 'sharedExpense', id: meta.sharedExpenseId });
      } else if (meta.groupId) {
        setGroupsDeepLink({ key: Date.now(), kind: 'group', id: meta.groupId });
      }
      handleSelectTab('Groups');
    },
    [handleSelectTab],
  );

  const handleDuplicateTransaction = (item: Transaction) => {
    // Pre-fill fields but strip ID and idempotency key so it records as a brand new transaction
    setEditingTransaction({
      ...item,
      id: '',
      clientTransactionId: undefined,
    } as any);
    setModalDefaultType(item.type || TransactionType.EXPENSE);
    setModalVisible(true);
    toast.info('Review and save duplicate transaction.', 'Duplicate Ready');
  };

  /** Everything that shows ledger data (home, tracker, history, balances) refetches. */
  const refreshLedgerViews = () => {
    queryClient.invalidateQueries(['transactions']);
    queryClient.invalidateQueries(['home']);
    queryClient.invalidateQueries(['accounts']);
  };

  const handleSaveTransaction = async (
    data: CreateTransactionDto | UpdateTransactionDto,
    existingId?: string,
  ) => {
    // 1. The request itself. Only a failure here keeps the sheet open.
    let saved: Transaction;
    try {
      saved = existingId
        ? await transactionsApi.updateTransaction(existingId, data as UpdateTransactionDto)
        : await transactionsApi.createTransaction(data as CreateTransactionDto);
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'save the transaction');
      toast.error(message, title);
      throw err;
    }

    // 2. Saved: close the sheet and refresh every screen right away.
    setModalVisible(false);
    refreshLedgerViews();

    // 3. Feedback. A problem here must never look like a failed save.
    try {
      const displayAmt = formatPaise(saved.amountMinor);
      const label = saved.merchant || saved.category || 'Transaction';
      const when = describeTransactionDay(saved.incurredAt); // "today", "on Mon, 1 Dec"
      if (existingId) {
        toast.success(`Updated ${displayAmt} for ${label}, ${when}.`, 'Transaction Saved');
        notificationService.addNotification({
          title: 'Transaction Updated',
          message: `${label} (${when}) was updated to ${displayAmt}.`,
          iconName: 'Check',
          iconColor: '#3B82F6',
          iconBg: '#EFF6FF',
          payload: { transactionId: saved.id, occurredAt: saved.incurredAt },
        }).catch(() => {});
        return;
      }

      toast.success(
        saved.type === TransactionType.TRANSFER
          ? `Transferred ${displayAmt} ${when}.`
          : saved.type === TransactionType.ADJUSTMENT
          ? `Adjusted balance by ${displayAmt} ${when}.`
          : `Added ${displayAmt} for ${label} ${when}.`,
        saved.type === TransactionType.INCOME
          ? 'Income Logged'
          : saved.type === TransactionType.REFUND
          ? 'Refund/Cashback Logged'
          : 'Transaction Logged',
      );
      const notice = ({
        [TransactionType.EXPENSE]: {
          title: 'Expense Recorded',
          message: `${displayAmt} paid for ${label} ${when}.`,
          iconName: 'ArrowUpRight',
          iconColor: '#EF4444',
          iconBg: '#FEE2E2',
        },
        [TransactionType.INCOME]: {
          title: 'Income Credited',
          message: `${displayAmt} received from ${label} ${when}.`,
          iconName: 'ArrowDownLeft',
          iconColor: '#16A34A',
          iconBg: '#DCFCE7',
        },
        [TransactionType.TRANSFER]: {
          title: 'Transfer Completed',
          message: `Transferred ${displayAmt} between accounts ${when}.`,
          iconName: 'ArrowRight',
          iconColor: '#2563EB',
          iconBg: '#DBEAFE',
        },
        [TransactionType.REFUND]: {
          title: 'Refund/Cashback Received',
          message: `Refund/cashback of ${displayAmt} recorded for ${label} ${when}.`,
          iconName: 'ArrowDownLeft',
          iconColor: '#0D9488',
          iconBg: '#CCFBF1',
        },
        [TransactionType.ADJUSTMENT]: {
          title: 'Balance Adjusted',
          message: `Account adjustment of ${displayAmt} applied ${when}.`,
          iconName: 'SlidersHorizontal',
          iconColor: '#8B5CF6',
          iconBg: '#EDE9FE',
        },
      } as const)[saved.type as TransactionType];
      if (notice) {
        notificationService.addNotification({
          ...notice,
          payload: { transactionId: saved.id, type: saved.type, occurredAt: saved.incurredAt },
        }).catch(() => {});
      }
    } catch (err) {
      if (__DEV__) console.warn('Post-save feedback failed', err);
    }
  };

  const handleDeleteTransaction = async (id: string, merchant?: string) => {
    try {
      await transactionsApi.deleteTransaction(id);
      refreshLedgerViews();
      toast.success(`Deleted ${merchant || 'transaction'}.`, 'Transaction Removed');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'delete the transaction');
      toast.error(message, title);
      throw err;
    }
  };

  // 0. Default launch splash — logo + wordmark + tagline only, no buttons.
  if (showSplash) {
    return (
      <View style={[styles.rootContainer, { backgroundColor: isDark ? '#000000' : '#F7F5FB' }]}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <SplashScreen onFinish={() => setShowSplash(false)} />
      </View>
    );
  }

  // 0a. Safety net: the local auth check is normally near-instant, but if it
  // somehow outlasts the splash's fixed duration, hold a plain branded
  // background rather than falling through to the wrong screen.
  if (status === 'initializing') {
    return <View style={[styles.rootContainer, { backgroundColor: isDark ? '#000000' : '#F7F5FB' }]} />;
  }

  // 1a. Locked -> require PIN / biometric unlock before showing anything else
  if (status === 'locked') {
    return (
      <View style={[styles.rootContainer, isDark && { backgroundColor: '#000000' }]}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <AppLockScreen />
        <ToastHost />
        <AlertHost />
      </View>
    );
  }

  // 1. Unauthenticated or verifying email -> Show Auth Flow Navigator (Welcome Screen)
  if (status === 'unauthenticated' || status === 'pending_verification') {
    return (
      <View style={[styles.rootContainer, isDark && { backgroundColor: '#000000' }]}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <AuthFlowNavigator />
        <ToastHost />
        <AlertHost />
      </View>
    );
  }

  // 3. First-time Biometric Onboarding
  if (status === 'onboarding_biometrics') {
    return (
      <View style={[styles.rootContainer, isDark && { backgroundColor: '#000000' }]}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <BiometricOnboardingScreen />
        <ToastHost />
        <AlertHost />
      </View>
    );
  }

  // 4. Authenticated -> Primary 4-Tab Experience
  return (
    <View
      style={[
        styles.rootContainer,
        isDark && { backgroundColor: '#000000' },
        {
          paddingTop:
            Platform.OS === 'ios'
              ? insets.top
              : Math.max(insets.top, StatusBar.currentHeight ?? 28) + 6,
        },
      ]}
    >
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />

      {/* 4 Primary Navigation Sections (Paging ScrollView synced with bottom navbar) */}
      <Animated.ScrollView
        key={`primary-nav-scroll-${user?.id || 'guest'}`}
        ref={scrollViewRef}
        horizontal
        pagingEnabled
        scrollEnabled={pagerScrollEnabled}
        showsHorizontalScrollIndicator={false}
        bounces={false}
        overScrollMode="never"
        contentOffset={{ x: 0, y: 0 }}
        scrollEventThrottle={16}
        decelerationRate="fast"
        onScroll={handleScroll}
        onMomentumScrollEnd={(e) => {
          isProgrammaticScrollRef.current = false;
          const offsetX = e?.nativeEvent?.contentOffset?.x ?? 0;
          syncScrollState(offsetX);
          if (windowWidth > 0) {
            const targetIdx = Math.min(
              Math.max(Math.round(offsetX / windowWidth), 0),
              TAB_ORDER.length - 1,
            );
            const targetTab = TAB_ORDER[targetIdx];
            if (targetTab) {
              currentTabRef.current = targetTab;
              setCurrentTab(targetTab);
              markTabVisited(targetTab);
            }
          }
          const targetIndex = TAB_ORDER.indexOf(currentTabRef.current);
          if (targetIndex !== -1) {
            scrollProgress.setValue(targetIndex);
          }
        }}
        style={{ flex: 1, width: windowWidth }}
        contentContainerStyle={{ width: windowWidth * 4 }}
      >
        {/* 1. Home Dashboard */}
        <View style={{ width: windowWidth, height: '100%' }}>
          <TabTransitionView
            visitCount={tabVisits.Home}
            skeleton={
              <View style={{ flex: 1, paddingHorizontal: 18, paddingTop: 18 }}>
                <OverviewSkeleton />
              </View>
            }
            backgroundColor={isDark ? '#000000' : '#F4F7FC'}
          >
            <HomeScreen
              userName={user?.displayName || 'User'}
              userAvatarUrl={user?.avatarUrl}
              tabVisitCount={tabVisits.Home}
              onScrollingChange={setIsScrolling}
              onHorizontalScrollLock={(locked) => setPagerScrollEnabled(!locked)}
              onNavigateToTab={handleSelectTab}
              onOpenAddTransaction={handleOpenAdd}
              onEditTransaction={handleOpenEdit}
              onOpenNotificationActivity={handleOpenNotificationActivity}
              onOpenCollaborativeSource={handleOpenCollaborativeSource}
            />
          </TabTransitionView>
        </View>

        {/* 2. PE Tracker (Lazy-mounted on first visit) */}
        <View style={{ width: windowWidth, height: '100%' }}>
          {visitedTabs.has('PE Tracker') ? (
            <TabTransitionView
              visitCount={tabVisits['PE Tracker']}
              skeleton={<TrackerTabSkeleton />}
              backgroundColor={isDark ? '#000000' : '#F4F7FC'}
            >
              <TrackerScreen
                focusRequest={trackerFocus}
                onScrollingChange={setIsScrolling}
                onOpenAddTransaction={handleOpenAdd}
                onEditTransaction={handleOpenEdit}
                onDuplicateTransaction={handleDuplicateTransaction}
                onDeleteTransaction={handleDeleteTransaction}
                onOpenCollaborativeSource={handleOpenCollaborativeSource}
              />
            </TabTransitionView>
          ) : (
            <TrackerTabSkeleton />
          )}
        </View>

        {/* 3. Groups (Bill Splitting, Lazy-mounted on first visit) */}
        <View style={{ width: windowWidth, height: '100%' }}>
          {visitedTabs.has('Groups') ? (
            <TabTransitionView
              visitCount={tabVisits.Groups}
              skeleton={<GroupsTabSkeleton />}
              backgroundColor={isDark ? '#000000' : '#F4F7FC'}
            >
              <GroupsScreen
                onScrollingChange={setIsScrolling}
                onHorizontalScrollLock={(locked) => setPagerScrollEnabled(!locked)}
                deepLinkRequest={groupsDeepLink}
              />
            </TabTransitionView>
          ) : (
            <GroupsTabSkeleton />
          )}
        </View>

        {/* 4. Account Screen (Lazy-mounted on first visit) */}
        <View style={{ width: windowWidth, height: '100%' }}>
          {visitedTabs.has('Account') ? (
            <TabTransitionView
              visitCount={tabVisits.Account}
              skeleton={<AccountTabSkeleton />}
              backgroundColor={isDark ? '#000000' : '#F4F7FC'}
            >
              <AccountScreen onScrollingChange={setIsScrolling} />
            </TabTransitionView>
          ) : (
            <AccountTabSkeleton />
          )}
        </View>
      </Animated.ScrollView>

      {/* Floating 4-Tab Bottom Navigation Bar — Active tab expands with page name label */}
      <BottomTabBar
        currentTab={currentTab}
        onSelectTab={handleSelectTab}
        isScrolling={isScrolling}
        scrollProgress={scrollProgress}
        pageWidth={windowWidth}
        userAvatarUrl={user?.avatarUrl ?? undefined}
        userName={user?.displayName}
      />

      {/* Global Add & Edit Transaction Bottom Sheet Modal */}
      <TransactionModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        onSave={handleSaveTransaction}
        onDelete={handleDeleteTransaction}
        initialData={editingTransaction}
        defaultType={modalDefaultType}
        defaultDate={modalDefaultDate}
        minDate={user?.createdAt ? new Date(user.createdAt) : undefined}
      />

      {/* Global Toast Notification Host */}
      <ToastHost />

      {/* Global In-App Confirmation Alert Host */}
      <AlertHost />

    </View>
  );
}

const FALLBACK_SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function App() {
  return (
    <SafeAreaProvider
      initialMetrics={initialWindowMetrics ?? FALLBACK_SAFE_AREA_METRICS}
    >
      <ThemeProvider>
        <AlertProvider>
          <ToastProvider>
            <AuthProvider>
              <AppContent />
            </AuthProvider>
          </ToastProvider>
        </AlertProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    backgroundColor: '#F2F3F7',
  },
  navPagesTrack: {
    flex: 1,
    flexDirection: 'row',
    height: '100%',
  },
});

export default App;
