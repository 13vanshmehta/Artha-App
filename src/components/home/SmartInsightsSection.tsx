import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AnalyticsChartsData, AnalyticsSummaryData } from '../../api/types';
import {
  computeSmartInsights,
  SmartInsightSignal,
} from '../../utils/insightsEngine';
import { AppIcon } from '../icons/AppIcon';

interface SmartInsightsSectionProps {
  summary: AnalyticsSummaryData | null;
  charts: AnalyticsChartsData | null;
  timeRange: 'week' | 'month' | 'year';
  daysInPeriod: number;
  periodLabel?: string;
  accountCount?: number;
  totalInAccounts?: number;
  isDark: boolean;
}

const TONE_PALETTE: Record<
  SmartInsightSignal['tone'],
  { lightBg: string; lightBorder: string; lightText: string; darkText: string; icon: 'CheckCircle2' | 'CircleAlert' | 'Sparkles' }
> = {
  positive: {
    lightBg: '#E8F7F0',
    lightBorder: '#C8EBDC',
    lightText: '#065F46',
    darkText: '#4ADE80',
    icon: 'CheckCircle2',
  },
  warning: {
    lightBg: '#FEF3C7',
    lightBorder: '#FCD34D',
    lightText: '#92400E',
    darkText: '#FBBF24',
    icon: 'CircleAlert',
  },
  danger: {
    lightBg: '#FEF2F2',
    lightBorder: '#FECACA',
    lightText: '#9F1239',
    darkText: '#FB7185',
    icon: 'CircleAlert',
  },
  info: {
    lightBg: '#EDEFFD',
    lightBorder: '#D7DCFA',
    lightText: '#312E81',
    darkText: '#A5B4FC',
    icon: 'Sparkles',
  },
};

export const SmartInsightsSection: React.FC<SmartInsightsSectionProps> = ({
  summary,
  charts,
  timeRange,
  daysInPeriod,
  periodLabel,
  accountCount = 0,
  totalInAccounts = 0,
  isDark,
}) => {
  const report = useMemo(
    () =>
      computeSmartInsights({
        summary,
        charts,
        timeRange,
        daysInPeriod,
      }),
    [summary, charts, timeRange, daysInPeriod],
  );

  const styles = useMemo(() => createStyles(isDark), [isDark]);

  const scoreAccent =
    report.healthScore >= 80
      ? isDark
        ? '#4ADE80'
        : '#059669'
      : report.healthScore >= 60
        ? isDark
          ? '#A5B4FC'
          : '#4F46E5'
        : report.healthScore >= 40
          ? isDark
            ? '#FBBF24'
            : '#D97706'
          : isDark
            ? '#FB7185'
            : '#E11D48';

  return (
    <View style={styles.sectionCard}>
      {/* Header + Financial Health Score Pill */}
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.eyebrow}>
            DATA INSIGHTS{periodLabel ? ` · ${periodLabel.toUpperCase()}` : ''}
          </Text>
          <Text style={styles.title}>Smart Analysis</Text>
        </View>
        {report.hasData ? (
          <View
            style={[
              styles.scorePill,
              {
                borderColor: isDark
                  ? 'rgba(255, 255, 255, 0.14)'
                  : '#DCE3F0',
              },
            ]}
          >
            <Text style={[styles.scoreNum, { color: scoreAccent }]}>
              {report.healthScore}
            </Text>
            <Text style={styles.scoreLabel}>{report.healthLabel}</Text>
          </View>
        ) : null}
      </View>

      {/* 3-Tile Metrics Strip: Forecast · Volatility · Diversification */}
      {report.hasData ? (
        <View style={styles.metricsRow}>
          <View style={styles.metricTile}>
            <Text style={styles.metricLabel}>Projected Spend</Text>
            <Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit>
              ₹{report.projectedSpend.toLocaleString('en-IN')}
            </Text>
            <Text style={styles.metricSub}>
              ~₹{report.dailyMean.toLocaleString('en-IN')}/day
            </Text>
          </View>

          <View style={styles.metricTile}>
            <Text style={styles.metricLabel}>Spend Rhythm</Text>
            <Text style={styles.metricValue}>{report.volatilityLabel}</Text>
            <Text style={styles.metricSub}>
              σ ₹{report.dailyStdDev.toLocaleString('en-IN')}
            </Text>
          </View>

          <View style={styles.metricTile}>
            <Text style={styles.metricLabel}>Mix (HHI)</Text>
            <Text style={styles.metricValue}>{report.concentrationLabel}</Text>
            <Text style={styles.metricSub}>
              {report.paretoCount > 0 ? `${report.paretoCount} drive 80%` : 'Balanced'}
            </Text>
          </View>
        </View>
      ) : null}

      {/* Actionable Signal Cards */}
      <View style={styles.signalsList}>
        {report.signals.map((sig) => {
          const palette = TONE_PALETTE[sig.tone];
          return (
            <View
              key={sig.id}
              style={[
                styles.signalCard,
                {
                  backgroundColor: isDark ? '#000000' : palette.lightBg,
                  borderColor: isDark
                    ? 'rgba(255, 255, 255, 0.12)'
                    : palette.lightBorder,
                },
              ]}
            >
              <AppIcon
                name={palette.icon}
                size={16}
                color={isDark ? palette.darkText : palette.lightText}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.signalHeader}>
                  <Text
                    style={[
                      styles.signalTitle,
                      { color: isDark ? '#FFFFFF' : palette.lightText },
                    ]}
                    numberOfLines={1}
                  >
                    {sig.title}
                  </Text>
                  {sig.metric ? (
                    <Text
                      style={[
                        styles.signalMetric,
                        { color: isDark ? palette.darkText : palette.lightText },
                      ]}
                    >
                      {sig.metric}
                    </Text>
                  ) : null}
                </View>
                <Text
                  style={[
                    styles.signalDetail,
                    { color: isDark ? 'rgba(255, 255, 255, 0.68)' : '#475569' },
                  ]}
                >
                  {sig.detail}
                </Text>
              </View>
            </View>
          );
        })}
        {summary && (summary.income > 0 || accountCount > 0) ? (
          <View
            style={[
              styles.signalCard,
              {
                backgroundColor: isDark ? '#000000' : '#FFFFFF',
                borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#DCE3F0',
              },
            ]}
          >
            <AppIcon
              name="Wallet"
              size={16}
              color={isDark ? '#F58A07' : '#084887'}
            />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={styles.signalHeader}>
                <Text
                  style={[
                    styles.signalTitle,
                    { color: isDark ? '#FFFFFF' : '#0F172A' },
                  ]}
                  numberOfLines={1}
                >
                  {summary.income > 0
                    ? `Income ₹${Math.round(summary.income).toLocaleString('en-IN')} · Net ${summary.netFlow >= 0 ? '+' : ''}₹${Math.round(summary.netFlow).toLocaleString('en-IN')}`
                    : `₹${Math.round(totalInAccounts).toLocaleString('en-IN')} across ${accountCount} ${accountCount === 1 ? 'account' : 'accounts'}`}
                </Text>
              </View>
              <Text
                style={[
                  styles.signalDetail,
                  { color: isDark ? 'rgba(255, 255, 255, 0.68)' : '#475569' },
                ]}
              >
                {summary.income > 0 && accountCount > 0
                  ? `Spent ${Math.min(999, Math.round(((summary.netSpending ?? 0) / Math.max(1, summary.income)) * 100))}% of income · ₹${Math.round(totalInAccounts).toLocaleString('en-IN')} held across ${accountCount} ${accountCount === 1 ? 'account' : 'accounts'}.`
                  : summary.income > 0
                    ? `Spent ${Math.min(999, Math.round(((summary.netSpending ?? 0) / Math.max(1, summary.income)) * 100))}% of your period income.`
                    : 'Active balance across your connected accounts.'}
              </Text>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
};

const createStyles = (isDark: boolean) =>
  StyleSheet.create({
    sectionCard: {
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderRadius: 24,
      padding: 18,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.09)' : '#DCE3F0',
      shadowColor: isDark ? '#000000' : '#334155',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: isDark ? 0 : 0.1,
      shadowRadius: 18,
      elevation: isDark ? 0 : 4,
      gap: 14,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    eyebrow: {
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 1.2,
      color: isDark ? 'rgba(255, 255, 255, 0.5)' : '#64748B',
      marginBottom: 2,
    },
    title: {
      fontSize: 18,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
      letterSpacing: -0.3,
    },
    scorePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderWidth: 1,
    },
    scoreNum: {
      fontSize: 15,
      fontWeight: '800',
    },
    scoreLabel: {
      fontSize: 11.5,
      fontWeight: '700',
      color: isDark ? 'rgba(255, 255, 255, 0.72)' : '#475569',
    },
    metricsRow: {
      flexDirection: 'row',
      gap: 8,
    },
    metricTile: {
      flex: 1,
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.09)' : '#DCE3F0',
      borderRadius: 16,
      padding: 10,
      gap: 2,
    },
    metricLabel: {
      fontSize: 10,
      fontWeight: '600',
      color: isDark ? 'rgba(255, 255, 255, 0.55)' : '#64748B',
    },
    metricValue: {
      fontSize: 13.5,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    metricSub: {
      fontSize: 10,
      fontWeight: '600',
      color: isDark ? 'rgba(255, 255, 255, 0.45)' : '#94A3B8',
    },
    signalsList: {
      gap: 8,
    },
    signalCard: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      padding: 12,
      borderRadius: 16,
      borderWidth: 1,
    },
    signalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 6,
    },
    signalTitle: {
      fontSize: 12.5,
      fontWeight: '700',
      flex: 1,
    },
    signalMetric: {
      fontSize: 11,
      fontWeight: '800',
    },
    signalDetail: {
      fontSize: 11.5,
      lineHeight: 16,
    },
  });
