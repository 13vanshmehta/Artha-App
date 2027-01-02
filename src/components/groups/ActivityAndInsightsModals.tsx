import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { useWalletTheme as useTheme } from '../../theme/useWalletTheme';
import { formatPaise } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import { groupsApi } from '../../api/groups';
import { useQuery } from '../../hooks/useQuery';
import {
  GroupsErrorState,
  GroupsLoadingBlock,
  GroupsModalHeader,
  makeSharedGroupStyles,
} from './GroupsSharedUI';

// ---------------------------------------------------------------------------
// Group Spending Insights Modal
// ---------------------------------------------------------------------------

export const GroupInsightsModal: React.FC<{
  visible: boolean;
  groupId: string | null;
  groupName?: string;
  currency?: string;
  onClose: () => void;
}> = ({ visible, groupId, groupName, currency = 'INR', onClose }) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [period, setPeriod] = useState<'THIS_MONTH' | 'THIS_YEAR' | 'ALL_TIME'>('ALL_TIME');

  const { data, isLoading, isError, error, refetch } = useQuery(
    ['groupInsights', groupId ?? '', period],
    () => groupsApi.getGroupInsights(groupId!, period),
    { enabled: visible && Boolean(groupId), staleTime: 20_000 },
  );

  const sym = getCurrencySymbol(currency);

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="84%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader title="Spending Insights" subtitle={groupName} onBack={onClose} />

        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(
              [
                ['THIS_MONTH', 'This Month'],
                ['THIS_YEAR', 'This Year'],
                ['ALL_TIME', 'All Time'],
              ] as const
            ).map(([key, label]) => (
              <TouchableOpacity
                key={key}
                onPress={() => setPeriod(key)}
                style={{
                  flex: 1,
                  paddingVertical: 9,
                  borderRadius: 10,
                  alignItems: 'center',
                  backgroundColor:
                    period === key ? c.accent : isDark ? c.midnightCard : c.backgroundSecondary,
                }}
                delayPressIn={0}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: period === key ? c.onAccent : c.textPrimary,
                  }}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {isLoading ? (
            <GroupsLoadingBlock variant="insights" />
          ) : isError ? (
            <GroupsErrorState
              message={error?.message || 'Unable to load insights.'}
              onRetry={() => refetch()}
            />
          ) : data ? (
            <>
              <View style={[s.card, { gap: 6 }]}>
                <Text style={s.sectionTitle}>Total Group Spending</Text>
                {data.totalSpendingByCurrency.length === 0 ? (
                  <Text style={{ fontSize: 22, fontWeight: '800', color: c.textPrimary }}>
                    {formatPaise('0', { currencySymbol: sym })}
                  </Text>
                ) : (
                  data.totalSpendingByCurrency.map((t) => (
                    <Text
                      key={t.currency}
                      style={{ fontSize: 24, fontWeight: '800', color: c.textPrimary }}
                    >
                      {formatPaise(t.amountMinor, { currencySymbol: getCurrencySymbol(t.currency) })}
                    </Text>
                  ))
                )}
              </View>

              <View style={[s.card, { gap: 10 }]}>
                <Text style={s.sectionTitle}>By Category</Text>
                {data.categoryBreakdown.length === 0 ? (
                  <Text style={{ fontSize: 13, color: c.textMuted }}>No expenses in this period.</Text>
                ) : (
                  data.categoryBreakdown.map((cat) => (
                    <View key={cat.category} style={{ gap: 4 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ fontSize: 13, fontWeight: '600', color: c.textPrimary }}>
                          {cat.category}
                        </Text>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                          {formatPaise(cat.amountMinor, { currencySymbol: sym })} ({cat.percentage}%)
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
                            width: `${Math.min(100, Math.max(2, cat.percentage))}%`,
                            height: '100%',
                            backgroundColor: c.accent,
                          }}
                        />
                      </View>
                    </View>
                  ))
                )}
              </View>

              <View style={[s.card, { gap: 10 }]}>
                <Text style={s.sectionTitle}>Member Paid vs Share</Text>
                {data.memberSpending.map((ms) => (
                  <View
                    key={ms.memberId}
                    style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '600', color: c.textPrimary, flex: 1 }}>
                      {ms.displayName}
                    </Text>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={{ fontSize: 12, color: c.positive, fontWeight: '600' }}>
                        Paid {formatPaise(ms.paidMinor, { currencySymbol: sym })}
                      </Text>
                      <Text style={{ fontSize: 12, color: c.textMuted }}>
                        Share {formatPaise(ms.shareMinor, { currencySymbol: sym })}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </>
          ) : null}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};
