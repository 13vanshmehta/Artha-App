import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  formatBpsPercent,
  formatMinorINR,
  formatShortLocalDate,
  insightsApi,
  InsightsEvidenceEntry,
  InsightsEvidenceResponse,
  InsightsPeriod,
  InsightsResponse,
  parseMinorBigInt,
} from '../../api/insights';
import { colors } from '../../theme/colors';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { AppIcon } from '../icons/AppIcon';
import { getCategoryIconConfig } from '../icons/categoryIcons';

export type InsightsSheetRequest =
  | { kind: 'CALCULATION' }
  | { kind: 'COMPARISON' }
  | { kind: 'FORECAST' }
  | { kind: 'METHOD_INFO' }
  | { kind: 'SPEND_DAYS' }
  | { kind: 'PERIOD_PICKER' }
  | {
      kind: 'EVIDENCE';
      title: string;
      subtitle?: string;
      evidenceRef: string;
      howItWorks?: string;
      categoryKey?: string;
    };

export interface PeriodPickerOption {
  key: string;
  label: string;
  anchorDate: Date;
  isCurrent: boolean;
}

interface InsightsEvidenceSheetProps {
  request: InsightsSheetRequest | null;
  data: InsightsResponse | null;
  isDark: boolean;
  onClose: () => void;
  onRefreshInsights?: () => void;
  onOpenAllTransactions?: () => void;
  periodOptions?: PeriodPickerOption[];
  periodLabel?: InsightsPeriod;
  onSelectPeriodOption?: (anchorDate: Date) => void;
  onJumpToToday?: () => void;
}

const getPalette = (isDark: boolean) => ({
  bg: isDark ? '#141416' : '#FFFFFF',
  box: isDark ? '#1B1B1E' : '#F3F6FC',
  boxBorder: isDark ? '#2B2B30' : '#DCE3F0',
  hairline: isDark ? '#26262B' : '#E2E8F0',
  text: isDark ? '#F8F8FA' : '#031D44',
  muted: isDark ? '#B9B9C1' : '#475569',
  quiet: isDark ? '#8E8E98' : '#64748B',
  accent: isDark ? '#FF9D43' : '#F58A07',
  accentText: isDark ? '#FF9D43' : '#B45309',
  accentOnBg: isDark ? '#160D00' : '#FFFFFF',
  accentBg: isDark ? '#FF9D43' : colors.navyPrimary,
  altBtnBg: isDark ? '#28282C' : '#EEF2F7',
  altBtnText: isDark ? '#F8F8FA' : '#031D44',
  green: isDark ? '#6BDFB9' : '#059669',
  greenBg: isDark ? 'rgba(107, 223, 185, 0.14)' : 'rgba(5, 150, 105, 0.10)',
  blue: isDark ? '#B8B9FC' : '#4338CA',
  warnBg: isDark ? 'rgba(245, 158, 11, 0.14)' : '#FEF3C7',
  warnBorder: isDark ? 'rgba(245, 158, 11, 0.35)' : '#F59E0B',
  warnText: isDark ? '#FDE68A' : '#92400E',
  barTrack: isDark ? '#28282C' : '#E2E8F0',
  iconBtnBg: isDark ? '#252528' : '#F1F5F9',
});

function stripYearShort(label: string): string {
  const years = label.match(/\b20\d{2}\b/g);
  if (years && new Set(years).size > 1) return label;
  return label.replace(/\s+\b20\d{2}\b/g, '').trim();
}

export const InsightsEvidenceSheet: React.FC<InsightsEvidenceSheetProps> = ({
  request,
  data,
  isDark,
  onClose,
  onRefreshInsights,
  onOpenAllTransactions,
  periodOptions = [],
  periodLabel = 'MONTH',
  onSelectPeriodOption,
  onJumpToToday,
}) => {
  const palette = useMemo(() => getPalette(isDark), [isDark]);
  const styles = useMemo(() => createStyles(palette, isDark), [palette, isDark]);
  const currency = data?.meta.currency ?? 'INR';

  const [stack, setStack] = useState<InsightsSheetRequest[]>([]);
  const active = stack.length > 0 ? stack[stack.length - 1] : null;

  useEffect(() => {
    setStack(request ? [request] : []);
  }, [request]);

  const pushSheet = useCallback((next: InsightsSheetRequest) => {
    setStack((prev) => [...prev, next]);
  }, []);

  const popSheet = useCallback(() => {
    setStack((prev) => {
      if (prev.length <= 1) {
        onClose();
        return [];
      }
      return prev.slice(0, -1);
    });
  }, [onClose]);

  const [evidence, setEvidence] = useState<InsightsEvidenceResponse | null>(null);
  const [items, setItems] = useState<InsightsEvidenceEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHow, setShowHow] = useState(false);

  const evidenceRef = active?.kind === 'EVIDENCE' ? active.evidenceRef : null;

  const loadEvidence = useCallback(async (ref: string, cursor?: string) => {
    if (cursor) setLoadingMore(true);
    else {
      setLoading(true);
      setError(null);
    }
    try {
      const res = await insightsApi.getEvidence({ ref, cursor, limit: 30 });
      setEvidence(res);
      setItems((prev) => {
        if (!cursor) return res.items;
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...res.items.filter((x) => !seen.has(x.id))];
      });
    } catch (err: any) {
      if (!cursor) {
        setError(err?.message || 'Unable to load matching entries.');
      }
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    setShowHow(false);
    if (!evidenceRef) {
      setEvidence(null);
      setItems([]);
      setError(null);
      return;
    }
    loadEvidence(evidenceRef);
  }, [evidenceRef, loadEvidence]);

  const title = useMemo(() => {
    if (!active) return '';
    if (active.kind === 'CALCULATION') return 'How spending adds up';
    if (active.kind === 'COMPARISON') return 'Compare periods';
    if (active.kind === 'FORECAST') return 'Month estimate';
    if (active.kind === 'METHOD_INFO') return 'How Smart Analysis works';
    if (active.kind === 'SPEND_DAYS') return 'Days with purchases';
    if (active.kind === 'PERIOD_PICKER') {
      return `Choose a ${periodLabel.toLowerCase()}`;
    }
    return active.title;
  }, [active, periodLabel]);

  const renderEquation = (
    purchasesMinor: string,
    refundsMinor: string,
    netMinor: string,
  ) => {
    const net = parseMinorBigInt(netMinor);
    const isNetRefund = net < 0n;
    const refunds = parseMinorBigInt(refundsMinor);
    return (
      <View style={styles.box}>
        <View style={styles.listRow}>
          <Text style={styles.rowMuted}>Purchases</Text>
          <Text style={styles.rowBold}>
            {formatMinorINR(purchasesMinor, { currency })}
          </Text>
        </View>
        <View style={[styles.listRow, styles.rowBorder]}>
          <Text style={styles.rowMuted}>Refunds deducted</Text>
          <Text style={[styles.rowBold, refunds > 0n && styles.greenText]}>
            {refunds > 0n
              ? `−${formatMinorINR(refunds, { currency, absolute: true })}`
              : formatMinorINR(0n, { currency })}
          </Text>
        </View>
        <View style={[styles.listRow, styles.rowBorder]}>
          <Text style={styles.rowBold}>
            {isNetRefund ? 'Net refund' : 'Net spent'}
          </Text>
          <Text style={[styles.rowBold, isNetRefund && styles.greenText]}>
            {formatMinorINR(isNetRefund ? -net : net, { currency })}
          </Text>
        </View>
      </View>
    );
  };

  const renderCalculation = () => {
    if (!data) return null;
    const s = data.summary;
    const net = parseMinorBigInt(s.netSpendMinor);
    const isNetRefund = net < 0n;
    const savingsPct = formatBpsPercent(s.savingsRateBps, 1);

    return (
      <View style={styles.stack}>
        <Text style={styles.subtitle}>
          {data.meta.observed.label} · {data.meta.zone}
        </Text>

        {renderEquation(s.purchasesMinor, s.refundsMinor, s.netSpendMinor)}

        <View style={styles.sectionBlock}>
          <Text style={styles.sectionHeading}>Reading the chart</Text>
          <Text style={styles.bodyCopy}>
            The orange line tracks net spending as purchases and refunds add up.
            Mint dots mark refund dates.
            {data.comparison
              ? ' The dashed line shows the previous period.'
              : ''}{' '}
            Tap or drag along the chart to explore a date.
          </Text>
        </View>

        <View style={styles.sectionBlock}>
          <Text style={styles.sectionHeading}>Daily average</Text>
          <Text style={styles.bodyCopy}>
            {s.dailyAverageMinor !== null
              ? `${formatMinorINR(isNetRefund ? -net : net, { currency })} over ${data.meta.elapsedDays} elapsed calendar ${data.meta.elapsedDays === 1 ? 'day' : 'days'} comes to ${formatMinorINR(s.dailyAverageMinor, { currency })}${isNetRefund ? ' refunded' : ' net'} per day. Days without purchases are included.`
              : 'Add entries to see your daily average.'}
          </Text>
          <Text style={[styles.bodyCopy, styles.mutedTop]}>
            Refunds count on the date received. Transfers, balance adjustments, and group repayments are excluded.
          </Text>
        </View>

        {s.transferCount > 0 || s.averagePurchaseDayMinor !== null ? (
          <View style={styles.box}>
            <View style={styles.listRow}>
              <Text style={styles.rowMuted}>Days with purchases</Text>
              <Text style={styles.rowBold}>
                {data.meta.spendDays} of {data.meta.elapsedDays}
              </Text>
            </View>
            {s.averagePurchaseDayMinor !== null ? (
              <View style={[styles.listRow, styles.rowBorder]}>
                <Text style={styles.rowMuted}>Per spending day (gross)</Text>
                <Text style={styles.rowBold}>
                  {formatMinorINR(s.averagePurchaseDayMinor, { currency })}
                </Text>
              </View>
            ) : null}
            {s.transferCount > 0 ? (
              <View style={[styles.listRow, styles.rowBorder]}>
                <Text style={styles.rowMuted}>
                  Transfers excluded ({s.transferCount})
                </Text>
                <Text style={styles.rowMuted}>
                  {formatMinorINR(s.transferVolumeMinor, { currency })}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {s.incomeMinor !== null ? (
          <View style={styles.box}>
            <View style={styles.listRow}>
              <Text style={styles.rowMuted}>Recorded income</Text>
              <Text style={[styles.rowBold, styles.greenText]}>
                {formatMinorINR(s.incomeMinor, { currency })}
              </Text>
            </View>
            <View style={[styles.listRow, styles.rowBorder]}>
              <Text style={styles.rowMuted}>Recorded surplus</Text>
              <Text style={styles.rowBold}>
                {formatMinorINR(s.recordedSurplusMinor, { currency })}
              </Text>
            </View>
            {savingsPct !== null ? (
              <View style={[styles.listRow, styles.rowBorder]}>
                <Text style={styles.rowMuted}>Savings rate</Text>
                <Text style={[styles.rowBold, styles.greenText]}>
                  {savingsPct}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <TouchableOpacity
          style={styles.ctaPrimary}
          delayPressIn={0}
          activeOpacity={0.85}
          onPress={() =>
            pushSheet({
              kind: 'EVIDENCE',
              title: 'Spending entries',
              subtitle: data.meta.observed.label,
              evidenceRef: data.summary.evidenceRef,
            })
          }
        >
          <Text style={styles.ctaPrimaryText}>View all entries</Text>
          <AppIcon name="ChevronRight" size={16} color={palette.accentOnBg} />
        </TouchableOpacity>
      </View>
    );
  };

  const renderComparison = () => {
    if (!data?.comparison) return null;
    const c = data.comparison;
    const diff = parseMinorBigInt(c.deltaMinor);
    const pDiff = parseMinorBigInt(c.purchasesDeltaMinor);
    const rDiff = parseMinorBigInt(c.refundsDeltaMinor);
    const curNet = parseMinorBigInt(c.current.netSpendMinor);
    const priNet = parseMinorBigInt(c.prior.netSpendMinor);
    const maxNet = curNet > priNet ? curNet : priNet;
    const showVisual = curNet >= 0n && priNet >= 0n && maxNet > 0n;
    const curPct = showVisual ? Number((curNet * 1000n) / maxNet) / 10 : 0;
    const priPct = showVisual ? Number((priNet * 1000n) / maxNet) / 10 : 0;
    const topCats = data.categoryComparison.slice(0, 6);

    const explanation =
      pDiff > 0n && diff < 0n
        ? `Purchases increased by ${formatMinorINR(pDiff, { currency })}. The extra ${formatMinorINR(rDiff, { currency })} in refunds more than offset that increase.`
        : 'The difference in net spending equals the change in purchases minus the change in refunds.';

    return (
      <View style={styles.stack}>
        <Text style={styles.subtitle}>Change in net spending</Text>
        <Text style={[styles.sheetNum, diff < 0n && styles.greenText]}>
          {diff > 0n ? '+' : ''}
          {formatMinorINR(diff, { currency })}
        </Text>
        <Text style={styles.bodyCopy}>{explanation}</Text>

        {showVisual ? (
          <View style={styles.compareVisual}>
            <View style={styles.betweenRow}>
              <Text style={styles.barLabel}>{c.currentRange.label}</Text>
              <Text style={styles.barVal}>
                {formatMinorINR(curNet, { currency })}
              </Text>
            </View>
            <View style={styles.moneyBarTrack}>
              <View
                style={[
                  styles.moneyBarFill,
                  { width: `${Math.max(2, curPct)}%`, backgroundColor: palette.accent },
                ]}
              />
            </View>

            <View style={styles.betweenRow}>
              <Text style={styles.barLabel}>{c.priorRange.label}</Text>
              <Text style={styles.barVal}>
                {formatMinorINR(priNet, { currency })}
              </Text>
            </View>
            <View style={styles.moneyBarTrack}>
              <View
                style={[
                  styles.moneyBarFill,
                  { width: `${Math.max(2, priPct)}%`, backgroundColor: palette.blue },
                ]}
              />
            </View>
          </View>
        ) : null}

        <View style={styles.tableWrap}>
          <View style={styles.tableHeadRow}>
            <Text style={[styles.tableCellLabel, styles.tableHeadText]}>
              Recorded
            </Text>
            <Text style={[styles.tableCellVal, styles.tableHeadText]} numberOfLines={1}>
              {stripYearShort(c.priorRange.label)}
            </Text>
            <Text style={[styles.tableCellVal, styles.tableHeadText]} numberOfLines={1}>
              {stripYearShort(c.currentRange.label)}
            </Text>
          </View>
          {[
            { label: 'Purchases', pri: c.prior.purchasesMinor, cur: c.current.purchasesMinor, bold: false },
            { label: 'Refunds', pri: c.prior.refundsMinor, cur: c.current.refundsMinor, bold: false },
            { label: 'Net spent', pri: c.prior.netSpendMinor, cur: c.current.netSpendMinor, bold: true },
          ].map((row) => (
            <View key={row.label} style={styles.tableRow}>
              <Text style={[styles.tableCellLabel, row.bold && styles.rowBold]}>
                {row.label}
              </Text>
              <Text style={[styles.tableCellVal, row.bold && styles.rowBold]}>
                {formatMinorINR(row.pri, { currency })}
              </Text>
              <Text style={[styles.tableCellVal, row.bold && styles.rowBold]}>
                {formatMinorINR(row.cur, { currency })}
              </Text>
            </View>
          ))}
        </View>

        <Text style={styles.quietNote}>
          {c.alignedToLastCommonDay
            ? 'Both periods are aligned to the last common calendar day.'
            : data.meta.isOpen
              ? 'Both periods use the same local cutoff.'
              : 'Both periods are complete.'}
        </Text>

        {topCats.length > 0 ? (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionHeading}>Category drivers</Text>
            <View style={styles.box}>
              {topCats.map((cat, idx) => (
                <View
                  key={cat.categoryKey}
                  style={[styles.driverBlock, idx > 0 && styles.rowBorder]}
                >
                  <View style={styles.betweenRow}>
                    <Text style={styles.rowBold}>{cat.label}</Text>
                    <Text style={styles.rowBold}>
                      {formatMinorINR(cat.netChangeMinor, { currency, showSign: true })}
                    </Text>
                  </View>
                  <Text style={styles.driverMeta}>
                    {cat.priorCount}→{cat.currentCount} purchases · Frequency{' '}
                    {formatMinorINR(cat.frequencyEffectMinor, { currency, showSign: true })} · Basket{' '}
                    {formatMinorINR(cat.basketEffectMinor, { currency, showSign: true })}
                    {parseMinorBigInt(cat.refundChangeMinor) !== 0n
                      ? ` · Refunds ${formatMinorINR(cat.refundChangeMinor, { currency, showSign: true })}`
                      : ''}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        <TouchableOpacity
          style={styles.ctaPrimary}
          delayPressIn={0}
          activeOpacity={0.85}
          onPress={() =>
            pushSheet({
              kind: 'EVIDENCE',
              title: `Entries · ${c.currentRange.label}`,
              subtitle: data.meta.observed.label,
              evidenceRef: data.summary.evidenceRef,
            })
          }
        >
          <Text style={styles.ctaPrimaryText}>
            Entries · {c.currentRange.label}
          </Text>
          <AppIcon name="ChevronRight" size={16} color={palette.accentOnBg} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.ctaAlt}
          delayPressIn={0}
          activeOpacity={0.82}
          onPress={() =>
            pushSheet({
              kind: 'EVIDENCE',
              title: `Comparison · ${c.priorRange.label}`,
              subtitle: `${c.priorRange.label} vs ${c.currentRange.label}`,
              evidenceRef: c.evidenceRef,
            })
          }
        >
          <Text style={styles.ctaAltText}>Compare entries</Text>
          <AppIcon name="ChevronRight" size={16} color={palette.altBtnText} />
        </TouchableOpacity>
      </View>
    );
  };

  const renderForecast = () => {
    if (!data?.forecast) return null;
    const f = data.forecast;
    return (
      <View style={styles.stack}>
        <Text style={styles.subtitle}>Estimate · {data.meta.selected.label}</Text>
        <Text style={styles.sheetNum}>
          {formatMinorINR(f.estimateMinor, { currency })}
        </Text>
        {f.hasInterval && f.lowMinor && f.highMinor ? (
          <Text style={styles.bodyCopy}>
            Likely range: {formatMinorINR(f.lowMinor, { currency })} to{' '}
            {formatMinorINR(f.highMinor, { currency })} (from {f.residualSampleCount} matched past months).
          </Text>
        ) : (
          <Text style={styles.bodyCopy}>
            Point estimate only — fewer than 20 matched residual months are available for an empirical range.
          </Text>
        )}
        <View style={styles.box}>
          <View style={styles.listRow}>
            <Text style={styles.rowMuted}>Remaining likely repeats</Text>
            <Text style={styles.rowBold}>
              {formatMinorINR(f.remainingRecurringMinor, { currency })}
            </Text>
          </View>
          <View style={[styles.listRow, styles.rowBorder]}>
            <Text style={styles.rowMuted}>Remaining variable spend</Text>
            <Text style={styles.rowBold}>
              {formatMinorINR(f.remainingVariableMinor, { currency })}
            </Text>
          </View>
          <View style={[styles.listRow, styles.rowBorder]}>
            <Text style={styles.rowMuted}>Average error ({f.validationPeriods} holdouts)</Text>
            <Text style={styles.rowBold}>
              {formatMinorINR(f.modelMaeMinor, { currency })}
            </Text>
          </View>
          <View style={[styles.listRow, styles.rowBorder]}>
            <Text style={styles.rowMuted}>Simple pace baseline error</Text>
            <Text style={styles.rowMuted}>
              {formatMinorINR(f.baselineMaeMinor, { currency })}
            </Text>
          </View>
        </View>
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionHeading}>Assumptions</Text>
          {f.assumptions.map((line, i) => (
            <Text key={i} style={[styles.bodyCopy, i > 0 && { marginTop: 6 }]}>
              • {line}
            </Text>
          ))}
        </View>
      </View>
    );
  };

  const renderMethodInfo = () => {
    const reason = data?.reasons?.forecast;
    return (
      <View style={styles.stack}>
        <Text style={styles.bodyCopy}>
          We compare purchases and refunds separately. If refunds change the direction of your spending, that story comes first.
        </Text>
        <Text style={styles.bodyCopy}>
          {data?.comparison
            ? `Comparing ${data.comparison.currentRange.label} with ${data.comparison.priorRange.label}.`
            : data?.meta.coverageStart
              ? `We have entries from ${formatShortLocalDate(data.meta.coverageStart)}. Comparisons appear once a full prior window is covered.`
              : 'Add entries across two periods to unlock aligned period comparisons.'}
        </Text>
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionHeading}>Where is the estimate?</Text>
          <Text style={styles.bodyCopy}>
            {data?.forecast
              ? `Shown because the weekday-median model beat the simple pace baseline across ${data.forecast.validationPeriods} past months.`
              : reason === 'FORECAST_BASELINE_WON'
                ? 'Hidden because the simple pace baseline was more accurate on recent history.'
                : reason === 'FORECAST_CLOSED_PERIOD'
                  ? 'Not needed for a completed period — you are seeing actual recorded totals.'
                  : 'Shown only for an open month once at least three completed holdout months are available to validate accuracy.'}
          </Text>
        </View>
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionHeading}>Largest day</Text>
          <Text style={styles.bodyCopy}>
            This is the highest total before refunds. A large day alone does not mean your spending was unusual.
          </Text>
        </View>
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionHeading}>Data hygiene</Text>
          <Text style={styles.bodyCopy}>
            All totals use exact integer minor units. Transfers, balance adjustments, and group repayments are excluded. Shared bills count your own share once.
          </Text>
        </View>
      </View>
    );
  };

  const renderSpendDays = () => {
    if (!data) return null;
    const spendBuckets = data.trend.filter(
      (pt) => pt.totals && pt.totals.purchaseCount > 0 && pt.evidenceRef,
    );
    return (
      <View style={styles.stack}>
        <Text style={styles.subtitle}>{data.meta.observed.label}</Text>
        <Text style={styles.sheetNum}>
          {data.meta.spendDays} of {data.meta.elapsedDays}
        </Text>
        <Text style={styles.bodyCopy}>
          These dates have at least one purchase. Refund-only days are excluded.
        </Text>
        {spendBuckets.length === 0 ? (
          <Text style={styles.bodyCopy}>No purchase days recorded in this period.</Text>
        ) : (
          <View style={styles.box}>
            {spendBuckets.map((pt, idx) => (
              <TouchableOpacity
                key={pt.date}
                style={[styles.listRow, idx > 0 && styles.rowBorder]}
                delayPressIn={0}
                activeOpacity={0.78}
                onPress={() =>
                  pushSheet({
                    kind: 'EVIDENCE',
                    title: formatShortLocalDate(pt.date),
                    subtitle: `${pt.totals!.purchaseCount} ${pt.totals!.purchaseCount === 1 ? 'purchase' : 'purchases'}${pt.totals!.refundCount > 0 ? ` · ${pt.totals!.refundCount} refunds` : ''}`,
                    evidenceRef: pt.evidenceRef!,
                  })
                }
              >
                <Text style={styles.rowText}>{formatShortLocalDate(pt.date)}</Text>
                <View style={styles.inlineValRow}>
                  <Text style={styles.rowBold}>
                    {formatMinorINR(pt.totals!.purchasesMinor, { currency })}
                  </Text>
                  <AppIcon name="ChevronRight" size={15} color={palette.quiet} />
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>
    );
  };

  const renderPeriodPicker = () => (
    <View style={styles.stack}>
      <Text style={styles.subtitle}>
        Available history in your ledger
      </Text>
      <View style={styles.box}>
        {periodOptions.length === 0 ? (
          <Text style={styles.bodyCopy}>No earlier periods available yet.</Text>
        ) : (
          periodOptions.map((opt, idx) => (
            <TouchableOpacity
              key={opt.key}
              style={[styles.listRow, idx > 0 && styles.rowBorder]}
              delayPressIn={0}
              activeOpacity={0.78}
              onPress={() => {
                onSelectPeriodOption?.(opt.anchorDate);
                onClose();
              }}
            >
              <Text
                style={[
                  styles.rowText,
                  opt.isCurrent && { color: palette.accentText, fontWeight: '700' },
                ]}
              >
                {opt.label}
              </Text>
              {opt.isCurrent ? (
                <AppIcon name="Check" size={18} color={palette.accent} />
              ) : (
                <AppIcon name="ChevronRight" size={15} color={palette.quiet} />
              )}
            </TouchableOpacity>
          ))
        )}
      </View>
      {onJumpToToday ? (
        <TouchableOpacity
          style={styles.ctaPrimary}
          delayPressIn={0}
          activeOpacity={0.85}
          onPress={() => {
            onJumpToToday();
            onClose();
          }}
        >
          <Text style={styles.ctaPrimaryText}>Today</Text>
          <AppIcon name="ChevronRight" size={16} color={palette.accentOnBg} />
        </TouchableOpacity>
      ) : null}
    </View>
  );

  const renderEvidence = () => {
    if (!active || active.kind !== 'EVIDENCE') return null;
    const catCmp = active.categoryKey
      ? data?.categoryComparison.find((c) => c.categoryKey === active.categoryKey)
      : undefined;

    return (
      <View style={styles.stack}>
        {active.subtitle ? (
          <Text style={styles.subtitle}>{active.subtitle}</Text>
        ) : null}

        {evidence?.stale ? (
          <View style={styles.staleBanner}>
            <AppIcon name="CircleAlert" size={15} color={palette.warnText} />
            <Text style={styles.staleText}>Data changed since this view loaded.</Text>
            {onRefreshInsights ? (
              <TouchableOpacity
                delayPressIn={0}
                onPress={() => {
                  onClose();
                  onRefreshInsights();
                }}
              >
                <Text style={styles.staleLink}>Refresh</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {catCmp ? (
          <View style={styles.box}>
            <View style={styles.listRow}>
              <Text style={styles.rowMuted}>More purchases</Text>
              <Text style={styles.rowBold}>
                {formatMinorINR(catCmp.frequencyEffectMinor, {
                  currency,
                  showSign: true,
                })}
              </Text>
            </View>
            <View style={[styles.listRow, styles.rowBorder]}>
              <Text style={styles.rowMuted}>Average basket effect</Text>
              <Text style={styles.rowBold}>
                {formatMinorINR(catCmp.basketEffectMinor, {
                  currency,
                  showSign: true,
                })}
              </Text>
            </View>
            {parseMinorBigInt(catCmp.refundChangeMinor) !== 0n ? (
              <View style={[styles.listRow, styles.rowBorder]}>
                <Text style={styles.rowMuted}>Refund change</Text>
                <Text style={[styles.rowBold, styles.greenText]}>
                  {formatMinorINR(catCmp.refundChangeMinor, {
                    currency,
                    showSign: true,
                  })}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {evidence
          ? renderEquation(
              evidence.totals.purchasesMinor,
              evidence.totals.refundsMinor,
              evidence.totals.netSpendMinor,
            )
          : null}

        {loading ? (
          <View style={styles.loaderBox}>
            <ActivityIndicator color={palette.accent} />
          </View>
        ) : error ? (
          <View style={styles.box}>
            <Text style={styles.errorText}>{error}</Text>
            {evidenceRef ? (
              <TouchableOpacity
                style={styles.ctaAlt}
                delayPressIn={0}
                onPress={() => loadEvidence(evidenceRef)}
              >
                <Text style={styles.ctaAltText}>Retry</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : items.length === 0 ? (
          <View style={styles.box}>
            <Text style={styles.bodyCopy}>
              No matching entries remain for this view.
            </Text>
          </View>
        ) : (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionHeading}>
              {items.length} {items.length === 1 ? 'entry' : 'entries'}
            </Text>
            <View style={styles.box}>
              {items.map((entry, idx) => {
                const isRefund = entry.type === 'REFUND';
                const amt = isRefund
                  ? parseMinorBigInt(entry.refundMinor)
                  : parseMinorBigInt(entry.purchaseMinor) > 0n
                    ? parseMinorBigInt(entry.purchaseMinor)
                    : parseMinorBigInt(entry.incomeMinor);
                const catCfg = getCategoryIconConfig(entry.categoryLabel, isDark);

                return (
                  <View
                    key={entry.id}
                    style={[styles.entryRow, idx > 0 && styles.rowBorder]}
                  >
                    <View
                      style={[
                        styles.entryIconBox,
                        {
                          backgroundColor: isRefund
                            ? palette.greenBg
                            : catCfg.backgroundColor,
                        },
                      ]}
                    >
                      <AppIcon
                        name={isRefund ? 'RotateCcw' : (catCfg.iconName as any)}
                        size={17}
                        color={isRefund ? palette.green : catCfg.iconColor}
                      />
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={styles.rowBold} numberOfLines={1}>
                        {entry.payee}
                      </Text>
                      <Text style={styles.entryMeta} numberOfLines={1}>
                        {formatShortLocalDate(entry.localDate)} · {entry.accountLabel} · {entry.categoryLabel}
                      </Text>
                      {entry.sourceKind === 'SHARED_EXPENSE' && entry.originalTotalMinor ? (
                        <Text style={styles.entryMeta}>
                          Your share of {formatMinorINR(entry.originalTotalMinor, { currency })} total
                        </Text>
                      ) : null}
                      {entry.refundOf ? (
                        <Text style={[styles.entryMeta, styles.greenText]}>
                          Refund of {entry.refundOf.payee} ({formatShortLocalDate(entry.refundOf.localDate)})
                          {entry.refundOf.isDeleted ? ' · removed' : ''}
                        </Text>
                      ) : null}
                      {entry.linkedRefunds.length > 0 ? (
                        <Text style={[styles.entryMeta, styles.greenText]}>
                          Refunded{' '}
                          {entry.linkedRefunds
                            .map(
                              (r) =>
                                `${formatMinorINR(r.amountMinor, { currency })} on ${formatShortLocalDate(r.localDate)}`,
                            )
                            .join(', ')}
                          {entry.resultingCostMinor !== null
                            ? ` · Net ${formatMinorINR(entry.resultingCostMinor, { currency })}`
                            : ''}
                        </Text>
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.rowBold,
                        isRefund && styles.greenText,
                      ]}
                    >
                      {isRefund ? '+' : ''}
                      {formatMinorINR(amt, { currency, absolute: true })}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        )}

        {evidence?.hasMore && evidence.nextCursor && evidenceRef ? (
          <TouchableOpacity
            style={styles.ctaAlt}
            delayPressIn={0}
            disabled={loadingMore}
            onPress={() => loadEvidence(evidenceRef, evidence.nextCursor!)}
          >
            <Text style={styles.ctaAltText}>
              {loadingMore ? 'Loading more...' : 'Load more entries'}
            </Text>
          </TouchableOpacity>
        ) : null}

        {active.howItWorks ? (
          <View style={styles.box}>
            <TouchableOpacity
              style={styles.betweenRow}
              delayPressIn={0}
              onPress={() => setShowHow((v) => !v)}
            >
              <Text style={styles.rowBold}>How this works</Text>
              <AppIcon
                name={showHow ? 'ChevronUp' : 'ChevronDown'}
                size={16}
                color={palette.quiet}
              />
            </TouchableOpacity>
            {showHow ? (
              <Text style={[styles.bodyCopy, { marginTop: 8 }]}>
                {active.howItWorks}
              </Text>
            ) : null}
          </View>
        ) : null}

        {onOpenAllTransactions ? (
          <TouchableOpacity
            style={styles.ctaPrimary}
            delayPressIn={0}
            activeOpacity={0.85}
            onPress={() => {
              onClose();
              onOpenAllTransactions();
            }}
          >
            <Text style={styles.ctaPrimaryText}>View all transactions</Text>
            <AppIcon name="ChevronRight" size={16} color={palette.accentOnBg} />
          </TouchableOpacity>
        ) : null}
      </View>
    );
  };

  return (
    <BottomSheetModal
      visible={Boolean(active)}
      onClose={onClose}
      maxHeight="88%"
    >
      <View style={styles.container}>
        <View style={styles.header}>
          {stack.length > 1 ? (
            <TouchableOpacity
              style={styles.headerIconBtn}
              delayPressIn={0}
              onPress={popSheet}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <AppIcon name="ChevronLeft" size={20} color={palette.text} />
            </TouchableOpacity>
          ) : null}
          <Text style={styles.title} numberOfLines={2}>
            {title}
          </Text>
          <TouchableOpacity
            style={styles.headerIconBtn}
            delayPressIn={0}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <AppIcon name="X" size={18} color={palette.text} />
          </TouchableOpacity>
        </View>
        <ScrollView
          style={{ flexShrink: 1 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollBody}
        >
          {active?.kind === 'CALCULATION' && renderCalculation()}
          {active?.kind === 'COMPARISON' && renderComparison()}
          {active?.kind === 'FORECAST' && renderForecast()}
          {active?.kind === 'METHOD_INFO' && renderMethodInfo()}
          {active?.kind === 'SPEND_DAYS' && renderSpendDays()}
          {active?.kind === 'PERIOD_PICKER' && renderPeriodPicker()}
          {active?.kind === 'EVIDENCE' && renderEvidence()}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};

const createStyles = (p: ReturnType<typeof getPalette>, isDark: boolean) =>
  StyleSheet.create({
    container: {
      paddingHorizontal: 20,
      paddingTop: 6,
      paddingBottom: 14,
      maxHeight: '100%',
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginBottom: 10,
    },
    headerIconBtn: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: p.iconBtnBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      flex: 1,
      fontSize: 20,
      fontWeight: '800',
      color: p.text,
      letterSpacing: -0.4,
    },
    scrollBody: {
      paddingBottom: 24,
    },
    stack: {
      gap: 14,
    },
    subtitle: {
      fontSize: 13,
      fontWeight: '600',
      color: p.muted,
    },
    sheetNum: {
      fontSize: 32,
      fontWeight: '800',
      color: p.text,
      letterSpacing: -1,
      fontVariant: ['tabular-nums'],
    },
    box: {
      backgroundColor: p.box,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: p.boxBorder,
      paddingHorizontal: 15,
      paddingVertical: 12,
    },
    listRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 10,
      gap: 10,
    },
    rowBorder: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: p.hairline,
    },
    rowMuted: {
      fontSize: 14,
      color: p.muted,
      flexShrink: 1,
    },
    rowText: {
      fontSize: 14.5,
      fontWeight: '500',
      color: p.text,
      flex: 1,
    },
    rowBold: {
      fontSize: 14.5,
      fontWeight: '700',
      color: p.text,
      fontVariant: ['tabular-nums'],
    },
    greenText: {
      color: p.green,
    },
    sectionBlock: {
      gap: 6,
    },
    sectionHeading: {
      fontSize: 15.5,
      fontWeight: '700',
      color: p.text,
    },
    bodyCopy: {
      fontSize: 14,
      lineHeight: 20,
      color: p.muted,
    },
    mutedTop: {
      marginTop: 4,
    },
    quietNote: {
      fontSize: 12.5,
      color: p.quiet,
    },
    betweenRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    inlineValRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    compareVisual: {
      gap: 4,
      marginVertical: 2,
    },
    barLabel: {
      fontSize: 13,
      color: p.muted,
    },
    barVal: {
      fontSize: 14,
      fontWeight: '700',
      color: p.text,
      fontVariant: ['tabular-nums'],
    },
    moneyBarTrack: {
      height: 8,
      borderRadius: 6,
      backgroundColor: p.barTrack,
      overflow: 'hidden',
      marginBottom: 10,
    },
    moneyBarFill: {
      height: '100%',
      borderRadius: 6,
    },
    tableWrap: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: p.hairline,
    },
    tableHeadRow: {
      flexDirection: 'row',
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: p.hairline,
    },
    tableRow: {
      flexDirection: 'row',
      paddingVertical: 11,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: p.hairline,
    },
    tableHeadText: {
      fontSize: 12,
      fontWeight: '600',
      color: p.muted,
    },
    tableCellLabel: {
      flex: 1.15,
      fontSize: 13.5,
      color: p.muted,
    },
    tableCellVal: {
      flex: 1,
      fontSize: 13.5,
      color: p.text,
      textAlign: 'right',
      fontVariant: ['tabular-nums'],
    },
    driverBlock: {
      paddingVertical: 10,
      gap: 3,
    },
    driverMeta: {
      fontSize: 12,
      color: p.quiet,
      lineHeight: 17,
      fontVariant: ['tabular-nums'],
    },
    staleBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      padding: 12,
      borderRadius: 14,
      backgroundColor: p.warnBg,
      borderWidth: 1,
      borderColor: p.warnBorder,
    },
    staleText: {
      flex: 1,
      fontSize: 12.5,
      color: p.warnText,
      fontWeight: '600',
    },
    staleLink: {
      fontSize: 12.5,
      fontWeight: '800',
      color: p.warnText,
    },
    entryRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 11,
      paddingVertical: 12,
    },
    entryIconBox: {
      width: 36,
      height: 36,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 1,
    },
    entryMeta: {
      fontSize: 12,
      color: isDark ? '#A1A1AC' : '#64748B',
      lineHeight: 16,
    },
    loaderBox: {
      paddingVertical: 28,
      alignItems: 'center',
    },
    errorText: {
      fontSize: 13.5,
      color: isDark ? '#F87171' : '#DC2626',
      marginBottom: 8,
    },
    ctaPrimary: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: p.accentBg,
      borderRadius: 16,
      minHeight: 48,
      paddingHorizontal: 14,
    },
    ctaPrimaryText: {
      fontSize: 15,
      fontWeight: '700',
      color: p.accentOnBg,
    },
    ctaAlt: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: p.altBtnBg,
      borderRadius: 16,
      minHeight: 46,
      paddingHorizontal: 14,
    },
    ctaAltText: {
      fontSize: 14.5,
      fontWeight: '700',
      color: p.altBtnText,
    },
  });
