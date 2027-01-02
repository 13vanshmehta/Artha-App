import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { transactionsApi } from '../../api/transactions';
import { Account, Transaction, TransactionType } from '../../api/types';
import { useConnections, useGroupsList, usePeopleBalances } from '../../hooks/useGroupsQueries';
import { MASKED_AMOUNT, useBalancesHidden } from '../../services/balancePrivacy';
import { addRecentSearch, clearRecentSearches, getRecentSearches } from '../../services/recentSearches';
import { getSurfaces, SurfaceTokens } from '../../theme/surfaces';
import { daySpendTotals } from '../../utils/daySpend';
import { ParsedSearch, parseSearch } from '../../utils/searchQuery';
import { Modal } from '../common/Modal';
import { TransactionIcon, whenLine } from '../finance/TransactionRow';
import { Avatar, GroupDefaultIcon } from '../groups/GroupsSharedUI';
import { AppIcon, AppIconName } from '../icons/AppIcon';
import { CategoryBadge } from '../icons/CategoryBadge';

export interface SearchAction {
  label: string;
  icon: AppIconName;
  /** Other words that should find it. */
  keywords: string;
  run: () => void;
}

interface SearchPanelProps {
  isDark: boolean;
  userId: string;
  accounts: Account[];
  categories: string[];
  /** The first two are offered before anything is typed. */
  actions: SearchAction[];
  onClose: () => void;
  onOpenTransaction: (transaction: Transaction) => void;
  onOpenAccount: (account: Account) => void;
  onOpenGroup?: (groupId: string) => void;
  onOpenPerson?: (userId: string) => void;
  onSeeAll: (text: string) => void;
}

interface Found {
  query: string;
  items: Transaction[];
  hasMore: boolean;
}

const DATE_IDEAS = ['Today', 'Yesterday', 'This month', 'Last month'];
const FIRST_RESULTS = 5;
const PAGE = 100;
const ICON = 36;
/** iOS cannot open a sheet while this one is still closing. */
const AFTER_CLOSE_MS = 340;

const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN')}`;

/** True when every typed word starts a word in one of the texts. */
function matches(text: string, ...fields: Array<string | null | undefined>): boolean {
  const words = text.toLowerCase().split(' ').filter(Boolean);
  const haystack = ` ${fields.filter(Boolean).join(' ').toLowerCase()}`;
  return words.length > 0 && words.every((word) => haystack.includes(` ${word}`));
}

async function findTransactions({ text, amountMinor, range }: ParsedSearch): Promise<Omit<Found, 'query'>> {
  const base = { limit: PAGE, startDate: range?.from, endDate: range?.to, sort: 'date_desc' as const };
  const pages = await Promise.all([
    transactionsApi.getTransactions({ ...base, search: text.slice(0, 100) || undefined }),
    ...(amountMinor
      ? [transactionsApi.getTransactions({ ...base, minAmountMinor: amountMinor, maxAmountMinor: amountMinor })]
      : []),
  ]);
  const byId = new Map<string, Transaction>();
  pages.forEach((page) => page.items.forEach((tx) => byId.set(tx.id, tx)));
  const items = [...byId.values()];
  if (pages.length > 1) items.sort((a, b) => b.incurredAt.localeCompare(a.incurredAt));
  return { items, hasMore: pages.some((page) => page.hasMore) };
}

const Highlight: React.FC<{ value: string; text: string; s: SurfaceTokens; isDark: boolean }> = ({
  value,
  text,
  s,
  isDark,
}) => {
  const at = text ? value.toLowerCase().indexOf(text.toLowerCase()) : -1;
  return (
    <Text style={[styles.title, { color: s.ink }]} numberOfLines={1}>
      {at < 0 ? (
        value
      ) : (
        <>
          {value.slice(0, at)}
          <Text style={{ backgroundColor: isDark ? 'rgba(247,206,91,0.30)' : 'rgba(245,196,67,0.42)' }}>
            {value.slice(at, at + text.length)}
          </Text>
          {value.slice(at + text.length)}
        </>
      )}
    </Text>
  );
};

/** Floating search over Home: money, people, groups, accounts and shortcuts. */
export const SearchPanel: React.FC<SearchPanelProps> = ({
  isDark,
  userId,
  accounts,
  categories,
  actions,
  onClose,
  onOpenTransaction,
  onOpenAccount,
  onOpenGroup,
  onOpenPerson,
  onSeeAll,
}) => {
  const s = getSurfaces(isDark);
  const insets = useContext(SafeAreaInsetsContext);
  const { height: windowHeight } = useWindowDimensions();
  const [balancesHidden] = useBalancesHidden();
  const inputRef = useRef<React.ElementRef<typeof TextInput>>(null);
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState(() => getRecentSearches(userId));
  const [found, setFound] = useState<Found | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const connections = useConnections();
  const balances = usePeopleBalances();
  const groupsList = useGroupsList(false);

  const typed = query.trim();
  const parsed = useMemo(() => parseSearch(typed), [typed]);

  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const shown = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) =>
      setKeyboardHeight(e.endCoordinates.height),
    );
    const hidden = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  useEffect(() => {
    setShowAll(false);
    setFailed(false);
    if (!typed) {
      setFound(null);
      return undefined;
    }
    let current = true;
    const timer = setTimeout(() => {
      findTransactions(parsed).then(
        (result) => current && setFound({ query: typed, ...result }),
        () => current && setFailed(true),
      );
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [typed, parsed, attempt]);

  const people = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; username: string | null; avatarUrl: string | null; net: bigint }>();
    for (const c of connections.data?.items ?? []) {
      byId.set(c.userId, { id: c.userId, name: c.displayName, username: c.username, avatarUrl: c.avatarUrl, net: 0n });
    }
    for (const p of balances.data?.people ?? []) {
      if (!p.userId) continue;
      const net = BigInt(p.balancesByCurrency.find((b) => b.currency === 'INR')?.netMinor ?? '0');
      byId.set(p.userId, { id: p.userId, name: p.displayName, username: p.username, avatarUrl: p.avatarUrl, net });
    }
    return [...byId.values()];
  }, [connections.data, balances.data]);

  const word = parsed.range ? '' : parsed.text;
  const foundActions = word ? actions.filter((a) => matches(word, a.label, a.keywords)).slice(0, 3) : [];
  const foundAccounts = word ? accounts.filter((a) => matches(word, a.name)).slice(0, 4) : [];
  const foundPeople = word && onOpenPerson ? people.filter((p) => matches(word, p.name, p.username)).slice(0, 4) : [];
  const foundGroups =
    word && onOpenGroup ? (groupsList.data?.groups ?? []).filter((g) => matches(word, g.name)).slice(0, 4) : [];
  const hasShortcuts = foundActions.length + foundAccounts.length + foundPeople.length + foundGroups.length > 0;

  const searching = Boolean(typed) && found?.query !== typed && !failed;
  // Old results stay on screen while the next ones load.
  const items = typed && found && !failed ? found.items : [];
  const settled = !searching && !failed && found?.query === typed;
  const totals = useMemo(() => (settled && !found.hasMore ? daySpendTotals(found.items) : null), [settled, found]);

  const remember = useCallback(() => {
    if (typed) setRecent(addRecentSearch(userId, typed));
  }, [typed, userId]);

  const leave = (then: () => void) => {
    remember();
    Keyboard.dismiss();
    onClose();
    setTimeout(then, AFTER_CLOSE_MS);
  };

  const fill = (text: string) => {
    setQuery(text);
    Keyboard.dismiss();
  };

  const top = Math.max(insets?.top ?? 0, Platform.OS === 'web' ? 12 : 28) + 8;
  const bottom = Math.max(insets?.bottom ?? 0, 16) + 12;
  // Browsers do not report the keyboard, so leave room for one.
  const maxHeight = Math.min(
    windowHeight * 0.56,
    Platform.OS === 'web' ? Infinity : windowHeight - top - (keyboardHeight > 0 ? keyboardHeight + 12 : bottom),
  );
  const soft = s.panel;

  const heading = (title: string, trailing?: React.ReactNode) => (
    <View style={styles.heading}>
      <Text style={[styles.headingText, { color: s.muted }]} accessibilityRole="header">
        {title}
      </Text>
      {trailing}
    </View>
  );

  const row = (
    key: string,
    icon: React.ReactNode,
    title: string,
    sub: string,
    onPress: () => void,
    trailing?: React.ReactNode,
  ) => (
    <TouchableOpacity key={key} style={styles.row} activeOpacity={0.6} onPress={onPress} accessibilityRole="button">
      {icon}
      <View style={styles.middle}>
        <Highlight value={title} text={word || parsed.text} s={s} isDark={isDark} />
        {sub ? (
          <Text style={[styles.sub, { color: s.muted }]} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
      {trailing ?? <AppIcon name="ChevronRight" size={17} color={s.muted} />}
    </TouchableOpacity>
  );

  const roundIcon = (name: AppIconName) => (
    <View style={[styles.round, { backgroundColor: soft }]}>
      <AppIcon name={name} size={17} color={s.ink} strokeWidth={1.8} />
    </View>
  );

  const chip = (label: string, icon: React.ReactNode) => (
    <TouchableOpacity
      key={label}
      style={[styles.chip, { backgroundColor: soft }]}
      activeOpacity={0.65}
      onPress={() => fill(label)}
      accessibilityRole="button"
      accessibilityLabel={`Search ${label}`}
    >
      {icon}
      <Text style={[styles.chipText, { color: s.ink }]}>{label}</Text>
    </TouchableOpacity>
  );

  const transactionRow = (tx: Transaction) => {
    const title = tx.merchant || tx.category || 'Transaction';
    const isExpense = tx.type === TransactionType.EXPENSE;
    const moneyIn = !isExpense && tx.type !== TransactionType.TRANSFER && tx.type !== TransactionType.ADJUSTMENT;
    // Say why it was found when the match is only in the note.
    const noteMatch =
      parsed.text && tx.notes && !title.toLowerCase().includes(parsed.text.toLowerCase()) &&
      tx.notes.toLowerCase().includes(parsed.text.toLowerCase());
    return row(
      tx.id,
      <TransactionIcon tx={tx} isDark={isDark} size={ICON} />,
      title,
      [noteMatch ? tx.notes : tx.category !== title ? tx.category : '', whenLine(tx.incurredAt)]
        .filter(Boolean)
        .join('  •  '),
      () => leave(() => onOpenTransaction(tx)),
      <Text
        style={[styles.amount, { color: moneyIn ? s.green : isExpense ? (isDark ? '#F79A8D' : '#B3261E') : s.ink }]}
      >
        {isExpense ? '-' : ''}
        {rupees(tx.amount)}
      </Text>,
    );
  };

  const openPerson = (id: string) => leave(() => onOpenPerson?.(id));

  const empty = (
    <>
      {recent.length > 0 && (
        <>
          {heading(
            'Recent searches',
            <TouchableOpacity
              onPress={() => setRecent(clearRecentSearches(userId))}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Clear recent searches"
            >
              <Text style={[styles.link, { color: s.ink }]}>Clear</Text>
            </TouchableOpacity>,
          )}
          <View style={styles.chips}>
            {recent.map((item) => chip(item, <AppIcon name="Clock" size={14} color={s.muted} />))}
          </View>
        </>
      )}
      {heading('Try')}
      <View style={styles.chips}>
        {DATE_IDEAS.map((item) => chip(item, <AppIcon name="Calendar" size={14} color={s.muted} />))}
        {categories
          .slice(0, 1)
          .map((item) => chip(item, <CategoryBadge category={item} isDark={isDark} size={18} />))}
      </View>
      {onOpenPerson && people.length > 0 && (
        <>
          {heading('People')}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.people}
          >
            {people.slice(0, 10).map((p) => (
              <TouchableOpacity
                key={p.id}
                style={styles.person}
                activeOpacity={0.65}
                onPress={() => openPerson(p.id)}
                accessibilityRole="button"
                accessibilityLabel={`Open ${p.name}`}
              >
                <Avatar name={p.name} avatarUrl={p.avatarUrl} size={42} />
                <Text style={[styles.personName, { color: s.ink }]} numberOfLines={1}>
                  {p.name.split(' ')[0]}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </>
      )}
      {heading('Quick actions')}
      {actions.slice(0, 2).map((a) => row(a.label, roundIcon(a.icon), a.label, '', () => leave(a.run)))}
    </>
  );

  const count = items.length;
  const summary = [
    parsed.range?.label,
    `${count}${found?.hasMore ? '+' : ''} ${count === 1 ? 'transaction' : 'transactions'}`,
    totals && totals.spentTotal > 0 ? `${rupees(totals.spentTotal)} spent` : '',
  ]
    .filter(Boolean)
    .join('  •  ');

  const results = (
    <>
      {hasShortcuts && heading('Go to')}
      {foundPeople.map((p) =>
        row(
          `p${p.id}`,
          <Avatar name={p.name} avatarUrl={p.avatarUrl} size={ICON} />,
          p.name,
          p.net === 0n || balancesHidden
            ? p.username
              ? `@${p.username}`
              : 'Friend'
            : p.net > 0n
              ? `Owes you ${rupees(Number(p.net) / 100)}`
              : `You owe ${rupees(Number(-p.net) / 100)}`,
          () => openPerson(p.id),
        ),
      )}
      {foundGroups.map((g) =>
        row(
          `g${g.id}`,
          <GroupDefaultIcon category={g.category} size={ICON} borderRadius={ICON / 2} bordered={false} />,
          g.name,
          `Group  •  ${g.memberCount} ${g.memberCount === 1 ? 'member' : 'members'}`,
          () => leave(() => onOpenGroup?.(g.id)),
        ),
      )}
      {foundAccounts.map((a) =>
        row(
          `a${a.id}`,
          roundIcon('Wallet'),
          a.name,
          balancesHidden ? MASKED_AMOUNT : `${a.balance < 0 ? '-' : ''}${rupees(Math.abs(a.balance))}`,
          () => leave(() => onOpenAccount(a)),
        ),
      )}
      {foundActions.map((a) => row(`x${a.label}`, roundIcon(a.icon), a.label, '', () => leave(a.run)))}

      {failed ? (
        <View style={styles.message}>
          <Text style={[styles.messageTitle, { color: s.ink }]}>Couldn’t search your transactions</Text>
          <TouchableOpacity
            style={[styles.button, { backgroundColor: s.solid }]}
            onPress={() => setAttempt((n) => n + 1)}
            accessibilityRole="button"
          >
            <Text style={[styles.buttonText, { color: s.onSolid }]}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : count > 0 ? (
        <>
          {heading(settled ? summary : 'Transactions')}
          {(showAll ? items : items.slice(0, FIRST_RESULTS)).map(transactionRow)}
          {!showAll && count > FIRST_RESULTS ? (
            <TouchableOpacity style={styles.more} onPress={() => setShowAll(true)} accessibilityRole="button">
              <Text style={[styles.link, { color: s.ink }]}>Show all {found?.hasMore ? '' : count}</Text>
            </TouchableOpacity>
          ) : null}
          {showAll && found?.hasMore && settled ? (
            word && !parsed.amountMinor ? (
              <TouchableOpacity
                style={styles.more}
                onPress={() => leave(() => onSeeAll(word))}
                accessibilityRole="button"
              >
                <Text style={[styles.link, { color: s.ink }]}>See the rest in All transactions</Text>
              </TouchableOpacity>
            ) : (
              <Text style={[styles.sub, styles.more, { color: s.muted }]}>Showing the latest {count}</Text>
            )
          ) : null}
        </>
      ) : settled && !hasShortcuts ? (
        <View style={styles.message}>
          <Text style={[styles.messageTitle, { color: s.ink }]}>Nothing found for “{typed}”</Text>
          <Text style={[styles.messageSub, { color: s.muted }]}>
            Try a name, a note, an amount like 1349, or a date like 27 Dec.
          </Text>
        </View>
      ) : null}
    </>
  );

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      onShow={() => {
        setTimeout(() => inputRef.current?.focus(), 60);
      }}
    >
      <View style={styles.fill}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: isDark ? 'rgba(0,0,0,0.55)' : 'rgba(23,24,26,0.28)' }]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close search"
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.panel,
            { marginTop: top, maxHeight, backgroundColor: s.card, borderColor: s.cardBorder },
          ]}
        >
          <View style={[styles.inputRow, { borderBottomColor: s.hairline }]}>
            <AppIcon name="Search" size={19} color={s.muted} />
            <TextInput
              ref={inputRef}
              style={[styles.input, { color: s.ink }, webInput]}
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={remember}
              placeholder="Search name, amount or date"
              placeholderTextColor={s.muted}
              selectionColor={isDark ? s.yellow : s.solid}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              maxLength={100}
              accessibilityLabel="Search"
            />
            {searching ? <ActivityIndicator size="small" color={s.muted} /> : null}
            <TouchableOpacity
              style={[styles.clear, { backgroundColor: soft }]}
              onPress={() => (query ? setQuery('') : onClose())}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={query ? 'Clear search' : 'Close search'}
            >
              <AppIcon name="X" size={14} color={s.ink} />
            </TouchableOpacity>
          </View>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
          >
            {typed ? results : empty}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const webInput = (Platform.OS === 'web' ? { outlineStyle: 'none' } : null) as any;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  panel: {
    alignSelf: 'center',
    width: '88%',
    maxWidth: 460,
    borderRadius: 26,
    borderWidth: 1,
    overflow: 'hidden',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 16,
    paddingRight: 11,
    minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  input: { flex: 1, minWidth: 0, fontSize: 16, paddingVertical: 10 },
  clear: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: 16, paddingBottom: 10 },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 13,
    marginBottom: 6,
  },
  headingText: { fontSize: 12.5, fontWeight: '600' },
  link: { fontSize: 14, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 33, borderRadius: 17, paddingHorizontal: 11 },
  chipText: { fontSize: 13, fontWeight: '500' },
  people: { gap: 14 },
  person: { width: 52, alignItems: 'center', gap: 4 },
  personName: { fontSize: 11.5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 48, paddingVertical: 5 },
  round: { width: ICON, height: ICON, borderRadius: ICON / 2, alignItems: 'center', justifyContent: 'center' },
  middle: { flex: 1, minWidth: 0 },
  title: { fontSize: 14.5, fontWeight: '600', letterSpacing: -0.2 },
  sub: { fontSize: 12, marginTop: 1 },
  amount: { fontSize: 14.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  more: { alignItems: 'center', textAlign: 'center', paddingVertical: 11 },
  message: { alignItems: 'center', paddingTop: 20, paddingBottom: 12, paddingHorizontal: 10, gap: 7 },
  messageTitle: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  messageSub: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  button: { height: 42, borderRadius: 21, paddingHorizontal: 22, justifyContent: 'center', marginTop: 8 },
  buttonText: { fontSize: 14.5, fontWeight: '700' },
});
