/**
 * ARTHA RELEASE 2: Groups, Social Connections & Collaborative Expense Tracker
 * TypeScript definitions matching docs/GROUPS_API_CONTRACT.md (v2.0.0-draft).
 *
 * All monetary amounts are base-10 integer minor-unit strings (e.g. "50025" = ₹500.25).
 * Percentages are integer basis points (10000 = 100.00%).
 */

export enum GroupCategory {
  TRIP = 'TRIP',
  HOME = 'HOME',
  COUPLE = 'COUPLE',
  FRIENDS = 'FRIENDS',
  FAMILY = 'FAMILY',
  EVENT = 'EVENT',
  OTHER = 'OTHER',
}

export enum GroupRole {
  OWNER = 'OWNER',
  ADMIN = 'ADMIN',
  MEMBER = 'MEMBER',
}

export enum ConnectionStatus {
  NONE = 'NONE',
  REQUEST_SENT = 'REQUEST_SENT',
  REQUEST_RECEIVED = 'REQUEST_RECEIVED',
  CONNECTED = 'CONNECTED',
  BLOCKED = 'BLOCKED',
}

export enum SplitMethod {
  EQUAL = 'EQUAL',
  EXACT = 'EXACT',
  PERCENTAGE = 'PERCENTAGE',
  SHARES = 'SHARES',
  ADJUSTMENT = 'ADJUSTMENT',
  ITEMIZED = 'ITEMIZED',
}

export type ExtraChargeAllocationMode = 'PROPORTIONAL' | 'EQUAL';
export type RecurrenceFrequency = 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type SettlementPaymentMethod =
  | 'UPI'
  | 'CASH'
  | 'BANK_TRANSFER'
  | 'CARD'
  | 'WALLET'
  | 'OTHER';

export type ActivityType =
  | 'EXPENSE_CREATED'
  | 'EXPENSE_UPDATED'
  | 'EXPENSE_DELETED'
  | 'EXPENSE_RESTORED'
  | 'SETTLEMENT_CREATED'
  | 'SETTLEMENT_REVERSED'
  | 'MEMBER_ADDED'
  | 'MEMBER_REMOVED'
  | 'MEMBER_LEFT'
  | 'GROUP_INVITE'
  | 'CONNECTION_REQUEST'
  | 'CONNECTION_ACCEPTED'
  | 'EXPENSE_COMMENT'
  | 'PAYMENT_REMINDER';

export type BalanceDirection = 'YOU_OWE' | 'YOU_ARE_OWED' | 'SETTLED';

export interface CurrencyAmount {
  currency: string;
  amountMinor: string;
}

export interface CurrencyNetBalance {
  currency: string;
  netMinor: string;
  direction: BalanceDirection;
}

// ---------------------------------------------------------------------------
// Social Identity, Discovery & Connections
// ---------------------------------------------------------------------------

export interface PrivacySettings {
  discoverableByUsername: boolean;
  discoverableByDisplayName: boolean;
  discoverableByEmail: boolean;
  discoverableByPhone: boolean;
  allowConnectionRequests: 'EVERYONE' | 'NOBODY';
  allowPaymentReminders: boolean;
}

export interface SocialProfileMe {
  id: string;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
  shareUrl: string;
  qrPayload: string;
  privacySettings: PrivacySettings;
}

export interface UpdateSocialProfileDto {
  username?: string;
  displayName?: string;
  privacySettings?: Partial<PrivacySettings>;
}

export interface PublicUserSummary {
  id: string;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
  connectionStatus: ConnectionStatus;
  requestId?: string | null;
}

export interface PublicUserProfile extends PublicUserSummary {
  shareUrl: string;
  qrPayload: string;
  mutualGroupsCount: number;
}

export interface ConnectionView {
  userId: string;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
  connectedAt: string;
}

export interface ConnectionRequestView {
  id: string;
  fromUser: PublicUserSummary;
  toUser: PublicUserSummary;
  status: 'PENDING';
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Groups, Members & Invitations
// ---------------------------------------------------------------------------

export interface GroupMemberPreview {
  id: string;
  userId: string | null;
  displayName: string;
  avatarUrl: string | null;
  isGuest: boolean;
}

export interface GroupMemberView extends GroupMemberPreview {
  groupId: string;
  username: string | null;
  guestEmail: string | null;
  role: GroupRole;
  netBalancesByCurrency: CurrencyAmount[];
  joinedAt: string;
}

export interface GroupSummaryView {
  id: string;
  name: string;
  category: GroupCategory;
  currency: string;
  imageUrl: string | null;
  bannerUrl: string | null;
  simplifyDebts: boolean;
  isArchived: boolean;
  memberCount: number;
  membersPreview: GroupMemberPreview[];
  myNetBalanceMinor: string;
  balanceDirection: BalanceDirection;
  totalSpendingMinor: string;
  /** Balances in every currency; myNetBalanceMinor covers the group currency only. */
  balancesByCurrency?: CurrencyNetBalance[];
  hasOtherCurrencyBalances?: boolean;
  lastActivityAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GroupDetailView extends GroupSummaryView {
  myRole: GroupRole;
  members: GroupMemberView[];
  myBalancesByCurrency: CurrencyNetBalance[];
  totalSpendingByCurrency: CurrencyAmount[];
}

export interface CreateGroupDto {
  name: string;
  category?: GroupCategory;
  currency?: string;
  imageUrl?: string;
  bannerUrl?: string;
  simplifyDebts?: boolean;
  memberUserIds?: string[];
  guestMembers?: Array<{ displayName: string; email?: string; phoneNumber?: string }>;
}

export interface UpdateGroupDto {
  name?: string;
  category?: GroupCategory;
  currency?: string;
  imageUrl?: string | null;
  bannerUrl?: string | null;
  simplifyDebts?: boolean;
}

export interface AddGroupMemberDto {
  userId?: string;
  guestName?: string;
  guestEmail?: string;
  guestPhone?: string;
  role?: GroupRole;
}

export interface JoinCodeView {
  invitationId: string;
  code: string;
  rawCode: string;
  expiresAt: string | null;
  usesLeft: number;
}

export interface GroupInviteView {
  id: string;
  token: string;
  groupId: string;
  groupName: string;
  groupCategory: GroupCategory;
  inviterName: string;
  inviterUsername: string | null;
  inviteeEmail: string | null;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED';
  shareUrl: string;
  createdAt: string;
  expiresAt: string | null;
}

export interface GroupInsightsView {
  totalSpendingByCurrency: CurrencyAmount[];
  categoryBreakdown: Array<{
    category: string;
    amountMinor: string;
    percentage: number;
  }>;
  memberSpending: Array<{
    memberId: string;
    displayName: string;
    paidMinor: string;
    shareMinor: string;
  }>;
}

// ---------------------------------------------------------------------------
// Shared Expenses, Splits, Comments & Reminders
// ---------------------------------------------------------------------------

export interface ExpensePayerInput {
  memberId: string;
  userId?: string | null;
  displayName?: string;
  paidAmountMinor: string;
}

export interface ExpenseSplitInput {
  memberId: string;
  userId?: string | null;
  displayName?: string;
  owedAmountMinor: string;
  percentageBps?: number;
  shares?: number;
  adjustmentMinor?: string;
}

export interface ExpenseItemInput {
  id?: string;
  name: string;
  amountMinor: string;
  assignedMemberIds: string[];
}

export interface ExpenseExtraChargesInput {
  taxMinor?: string;
  tipMinor?: string;
  serviceChargeMinor?: string;
  discountMinor?: string;
  allocationMode: ExtraChargeAllocationMode;
}

export interface ExpenseRecurrenceInput {
  frequency: RecurrenceFrequency;
  endDate?: string | null;
}

export interface PersonalTrackerLinkInput {
  accountId: string;
  categoryId?: string;
  paymentMethod?: string;
  paymentInstrumentId?: string;
}

/**
 * SPLIT: a normal bill everyone shares.
 * PAID_FOR: one person paid for someone else's thing; those people owe all of it.
 * MONEY_GIVEN: one person handed money over (a loan); the receivers owe all of it.
 */
export type SharedExpenseKind = 'SPLIT' | 'PAID_FOR' | 'MONEY_GIVEN';

export interface SharedExpenseView {
  id: string;
  kind: SharedExpenseKind;
  groupId: string | null;
  groupName: string | null;
  directWithUserId: string | null;
  title: string;
  totalAmountMinor: string;
  currency: string;
  category: string;
  occurredAt: string;
  notes: string | null;
  receiptUrl: string | null;
  splitMethod: SplitMethod;
  payers: ExpensePayerInput[];
  splits: ExpenseSplitInput[];
  items?: ExpenseItemInput[];
  extraCharges?: ExpenseExtraChargesInput | null;
  recurrence?: ExpenseRecurrenceInput | null;
  myPaidMinor: string;
  myShareMinor: string;
  myNetMinor: string;
  isDeleted: boolean;
  personalTransactionId: string | null;
  commentCount: number;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSharedExpenseDto {
  clientRequestId: string;
  /** Set on create only; the backend keeps it fixed afterwards. Defaults to SPLIT. */
  kind?: SharedExpenseKind;
  groupId?: string | null;
  directWithUserId?: string | null;
  title: string;
  totalAmountMinor: string;
  currency: string;
  category: string;
  occurredAt: string;
  notes?: string;
  receiptUrl?: string;
  payers: ExpensePayerInput[];
  splitMethod: SplitMethod;
  splits: ExpenseSplitInput[];
  items?: ExpenseItemInput[];
  extraCharges?: ExpenseExtraChargesInput | null;
  recurrence?: ExpenseRecurrenceInput | null;
  linkToPersonalTracker?: PersonalTrackerLinkInput | null;
  myPayment?: MyPaymentInput | null;
}

export type UpdateSharedExpenseDto = Partial<Omit<CreateSharedExpenseDto, 'clientRequestId'>>;

export interface MyPaymentInput {
  record: boolean;
  accountId?: string | null;
  paymentInstrumentId?: string | null;
  paymentMethod?: string | null;
  payee?: string;
  note?: string;
  categoryId?: string | null;
}

export interface ExpenseCommentView {
  id: string;
  expenseId: string;
  authorUserId: string;
  authorDisplayName: string;
  authorUsername: string | null;
  authorAvatarUrl: string | null;
  body: string;
  isEdited: boolean;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Balances & Settlements
// ---------------------------------------------------------------------------

export interface CurrencyBalanceSummary {
  currency: string;
  netMinor: string;
  youOweMinor: string;
  youAreOwedMinor: string;
}

export interface FriendBalanceSummary {
  userId: string;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
  balancesByCurrency: CurrencyNetBalance[];
}

export interface OverallBalancesSummary {
  byCurrency: CurrencyBalanceSummary[];
  friendBalances: FriendBalanceSummary[];
}

export interface MemberBalanceView {
  /** userId for users, guest id for guests (the id used in expense payers/splits). */
  memberId: string;
  participantKey?: string;
  guestIdentityId?: string | null;
  isCurrentUser?: boolean;
  userId: string | null;
  displayName: string;
  avatarUrl: string | null;
  isGuest: boolean;
  balancesByCurrency: CurrencyNetBalance[];
}

export interface PairwiseDebtView {
  fromMemberId: string;
  fromKey?: string;
  fromUserId: string | null;
  fromGuestId?: string | null;
  fromDisplayName: string;
  toMemberId: string;
  toKey?: string;
  toUserId: string | null;
  toGuestId?: string | null;
  toDisplayName: string;
  /** Payee UPI ID; only sent when the viewer is the payer. */
  toUpiId?: string | null;
  amountMinor: string;
  currency: string;
}

export interface GroupBalancesResponse {
  simplifyDebts: boolean;
  memberNetBalances: MemberBalanceView[];
  rawBalances: PairwiseDebtView[];
  simplifiedBalances: PairwiseDebtView[];
  /** What to settle: simplified when the group opted in, otherwise raw. */
  suggestedRepayments: PairwiseDebtView[];
  stats: Array<{
    currency: string;
    rawPaymentCount: number;
    simplifiedPaymentCount: number;
    optimality: 'OPTIMAL' | 'HEURISTIC';
  }>;
}

// ---------------------------------------------------------------------------
// People hub (net balance per person across all groups and direct expenses)
// ---------------------------------------------------------------------------

export interface PersonContextBalanceView {
  contextKey: string;
  contextType: 'GROUP' | 'DIRECT';
  groupId: string | null;
  groupName: string | null;
  isArchived: boolean;
  currency: string;
  /** Positive: they owe you. */
  netMinor: string;
  direction: BalanceDirection;
}

export interface PersonBalanceView {
  /** u:<userId> or g:<guestId> */
  counterpartyKey: string;
  userId: string | null;
  guestIdentityId: string | null;
  isGuest: boolean;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  /** Their UPI ID, only when you owe them. */
  upiId: string | null;
  balancesByCurrency: CurrencyNetBalance[];
  breakdown: PersonContextBalanceView[];
  /** Some contexts cancel out, so settling in full moves less money. */
  offsetsAvailable: boolean;
}

export interface PeopleBalancesResponse {
  people: PersonBalanceView[];
  totalsByCurrency: Array<{
    currency: string;
    youOweMinor: string;
    youAreOwedMinor: string;
    netMinor: string;
  }>;
}

export interface SettleWithPersonDto {
  clientRequestId: string;
  counterpartyKey: string;
  currency: string;
  /** The net shown to the user; a mismatch returns 409 BALANCE_CHANGED. */
  expectedNetMinor: string;
  /** Omit to settle in full. */
  amountMinor?: string;
  paymentMethod?: SettlementPaymentMethod;
  settledAt?: string;
  notes?: string;
  myPayment?: MyPaymentInput | null;
}

export interface SettleWithPersonResult {
  direction: 'YOU_PAID' | 'YOU_RECEIVED';
  cashAmountMinor: string;
  currency: string;
  isFullSettle: boolean;
  offsetAmountMinor: string;
  settlements: Array<{
    settlement: SettlementView;
    contextKey: string;
    groupName: string | null;
    isOffset: boolean;
  }>;
  replayed: boolean;
}

export interface DuplicateExpenseCandidate {
  id: string;
  title: string;
  totalAmountMinor: string;
  currency: string;
  expenseDate: string;
  createdAt: string;
  createdById: string;
  createdByName: string;
}

export interface InvitationPreview {
  state: 'VALID' | 'EXPIRED' | 'USED_UP' | 'NOT_PENDING' | 'NOT_FOR_YOU';
  group: {
    id: string;
    name: string;
    category: GroupCategory;
    currency: string;
    imageUrl: string | null;
    memberCount: number;
  } | null;
  inviterName: string | null;
  alreadyMember: boolean;
  claimsGuest: {
    displayName: string;
    balances: Array<{ currency: string; netMinor: string }>;
  } | null;
  expiresAt: string | null;
}

export interface FriendDetailView {
  user: PublicUserProfile;
  directBalancesByCurrency: CurrencyNetBalance[];
  groupBalances: Array<{
    groupId: string;
    groupName: string;
    groupCategory: GroupCategory;
    balancesByCurrency: CurrencyNetBalance[];
  }>;
  netAcrossAllByCurrency: CurrencyNetBalance[];
  /** Per-context breakdown with this friend (from the people hub). */
  person?: PersonBalanceView;
}

export interface SettlementView {
  id: string;
  groupId: string | null;
  groupName: string | null;
  fromUserId: string | null;
  fromDisplayName: string;
  toUserId: string | null;
  toDisplayName: string;
  amountMinor: string;
  currency: string;
  settledAt: string;
  paymentMethod: SettlementPaymentMethod;
  notes: string | null;
  proofUrl: string | null;
  isReversed: boolean;
  reversedReason: string | null;
  personalTransactionId: string | null;
  createdByUserId: string;
  createdAt: string;
}

export interface CreateSettlementDto {
  clientRequestId: string;
  groupId?: string | null;
  fromUserId?: string | null;
  toUserId?: string | null;
  /** Guest participants (group settlements only). */
  fromGuestId?: string | null;
  toGuestId?: string | null;
  amountMinor: string;
  currency: string;
  settledAt: string;
  paymentMethod?: SettlementPaymentMethod;
  notes?: string;
  proofUrl?: string;
  linkToPersonalTracker?: PersonalTrackerLinkInput | null;
  myPayment?: MyPaymentInput | null;
}

// ---------------------------------------------------------------------------
// Collaborative Activity
// ---------------------------------------------------------------------------

export interface CollaborativeActivityView {
  id: string;
  type: ActivityType;
  title: string;
  description: string;
  groupId: string | null;
  groupName: string | null;
  expenseId: string | null;
  settlementId: string | null;
  actorUserId: string | null;
  actorDisplayName: string;
  amountMinor: string | null;
  currency: string | null;
  isRead: boolean;
  createdAt: string;
}
