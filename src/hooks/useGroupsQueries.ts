import { useQuery } from './useQuery';
import { queryClient } from '../state/queryClient';
import { groupsApi } from '../api/groups';
import { socialApi } from '../api/social';
import { sharedExpensesApi } from '../api/sharedExpenses';
import { balancesAndSettlementsApi } from '../api/balancesAndSettlements';

export const groupsQueryKeys = {
  groups: (includeArchived = false) => ['groups', includeArchived ? 'archived' : 'active'] as const,
  groupDetail: (groupId: string) => ['group', groupId] as const,
  groupExpenses: (groupId: string) => ['groupExpenses', groupId] as const,
  groupBalances: (groupId: string) => ['groupBalances', groupId] as const,
  groupInsights: (groupId: string, period: string) => ['groupInsights', groupId, period] as const,
  connections: () => ['connections'] as const,
  connectionRequests: () => ['connectionRequests'] as const,
  socialProfile: () => ['socialProfile'] as const,
  blockedUsers: () => ['blockedUsers'] as const,
  invitations: () => ['invitations'] as const,
  overallBalances: () => ['overallBalances'] as const,
  peopleBalances: () => ['peopleBalances'] as const,
  friendDetail: (userId: string) => ['friend', userId] as const,
  friendExpenses: (userId: string) => ['friendExpenses', userId] as const,
  settlements: (scope?: string) => ['settlements', scope ?? 'all'] as const,
  activity: (scope?: string) => ['groupsActivity', scope ?? 'all'] as const,
  expenseDetail: (expenseId: string) => ['sharedExpense', expenseId] as const,
  expenseComments: (expenseId: string) => ['expenseComments', expenseId] as const,
};

export function invalidateAllGroupsFinancialViews(groupId?: string, friendUserId?: string) {
  queryClient.invalidateQueries(['groups']);
  queryClient.invalidateQueries(['overallBalances']);
  queryClient.invalidateQueries(['peopleBalances']);
  queryClient.invalidateQueries(['friend']);
  queryClient.invalidateQueries(['settlements']);
  queryClient.invalidateQueries(['groupsActivity']);
  queryClient.invalidateQueries(['paymentConfirmations']);
  // Keep Personal Expense Tracker projections in sync automatically
  queryClient.invalidateQueries(['transactions']);
  queryClient.invalidateQueries(['home']);
  queryClient.invalidateQueries(['accounts']);
  queryClient.invalidateQueries(['analytics']);
  if (groupId) {
    queryClient.invalidateQueries(['group', groupId]);
    queryClient.invalidateQueries(['groupExpenses', groupId]);
    queryClient.invalidateQueries(['groupBalances', groupId]);
    queryClient.invalidateQueries(['groupInsights', groupId]);
  }
  if (friendUserId) {
    queryClient.invalidateQueries(['friend', friendUserId]);
    queryClient.invalidateQueries(['friendExpenses', friendUserId]);
  }
}

export function invalidateAllSocialViews() {
  queryClient.invalidateQueries(['connections']);
  queryClient.invalidateQueries(['connectionRequests']);
  queryClient.invalidateQueries(['socialProfile']);
  queryClient.invalidateQueries(['blockedUsers']);
  queryClient.invalidateQueries(['invitations']);
}

export function prefetchGroupDetail(groupId: string) {
  if (!groupId) return;
  queryClient
    .fetchQuery(
      groupsQueryKeys.groupDetail(groupId),
      () => groupsApi.getGroup(groupId),
      { staleTime: 15_000 },
    )
    .catch(() => {});
  queryClient
    .fetchQuery(
      groupsQueryKeys.groupBalances(groupId),
      () => balancesAndSettlementsApi.getGroupBalances(groupId),
      { staleTime: 15_000 },
    )
    .catch(() => {});
}

export function useGroupsList(includeArchived = false) {
  return useQuery(
    groupsQueryKeys.groups(includeArchived),
    () => groupsApi.listGroups({ includeArchived }),
    { staleTime: 20_000 },
  );
}

export function useGroupDetail(groupId: string | null) {
  return useQuery(
    groupsQueryKeys.groupDetail(groupId ?? ''),
    () => groupsApi.getGroup(groupId!),
    { enabled: Boolean(groupId), staleTime: 15_000 },
  );
}

export function useGroupBalances(groupId: string | null) {
  return useQuery(
    groupsQueryKeys.groupBalances(groupId ?? ''),
    () => balancesAndSettlementsApi.getGroupBalances(groupId!),
    { enabled: Boolean(groupId), staleTime: 15_000 },
  );
}

export function useOverallBalances() {
  return useQuery(
    groupsQueryKeys.overallBalances(),
    () => balancesAndSettlementsApi.getOverallBalances(),
    { staleTime: 20_000 },
  );
}

/** Net balance with each person across all groups and direct expenses. */
export function usePeopleBalances() {
  return useQuery(
    groupsQueryKeys.peopleBalances(),
    () => balancesAndSettlementsApi.getPeopleBalances(),
    { staleTime: 15_000 },
  );
}

export function useConnections() {
  return useQuery(
    groupsQueryKeys.connections(),
    () => socialApi.listConnections(),
    { staleTime: 30_000 },
  );
}

export function useConnectionRequests() {
  return useQuery(
    groupsQueryKeys.connectionRequests(),
    () => socialApi.listConnectionRequests(),
    { staleTime: 15_000 },
  );
}

export function useMySocialProfile() {
  return useQuery(
    groupsQueryKeys.socialProfile(),
    () => socialApi.getMyProfile(),
    { staleTime: 60_000 },
  );
}

export function useInvitations() {
  return useQuery(
    groupsQueryKeys.invitations(),
    () => groupsApi.listInvitations(),
    { staleTime: 20_000 },
  );
}

export function useFriendDetail(userId: string | null) {
  return useQuery(
    groupsQueryKeys.friendDetail(userId ?? ''),
    () => balancesAndSettlementsApi.getFriendDetail(userId!),
    { enabled: Boolean(userId), staleTime: 15_000 },
  );
}

export function useGroupsActivity(groupId?: string) {
  return useQuery(
    groupsQueryKeys.activity(groupId ?? 'all'),
    () => balancesAndSettlementsApi.listActivity({ groupId }),
    { staleTime: 15_000 },
  );
}

export function useExpenseDetail(expenseId: string | null) {
  return useQuery(
    groupsQueryKeys.expenseDetail(expenseId ?? ''),
    () => sharedExpensesApi.getExpense(expenseId!),
    { enabled: Boolean(expenseId), staleTime: 15_000 },
  );
}
