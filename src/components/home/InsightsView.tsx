import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutChangeEvent,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import {
  formatBpsPercent,
  formatMinorINR,
  formatShortLocalDate,
  InsightsPeriod,
  InsightsResponse,
  InsightsStory,
  InsightsTrendPoint,
  parseMinorBigInt,
} from '../../api/insights';
import { colors } from '../../theme/colors';
import { AppIcon, AppIconName } from '../icons/AppIcon';
import { SkeletonBox } from '../common/Skeleton';
import { getCategoryIconConfig } from '../icons/categoryIcons';
import { useSkeletonTransition } from '../../hooks/useSkeletonTransition';
import {
  InsightsEvidenceSheet,
  InsightsSheetRequest,
  PeriodPickerOption,
} from './InsightsEvidenceSheet';

export interface InsightsViewProps {
  data: InsightsResponse | null;
  error: string | null;
  isDark: boolean;
  onRetry: () => void;
  onRefreshInsights: () => void;
  onOpenAddExpense?: () => void;
  onOpenAllTransactions?: () => void;
  onGoPrevPeriod?: () => void;
  onGoNextPeriod?: () => void;
  canGoPrevPeriod?: boolean;
  canGoNextPeriod?: boolean;
  periodLabel?: string;
  timeRange?: 'week' | 'month' | 'year';
  onChangeTimeRange?: (next: 'week' | 'month' | 'year') => void;
  periodOptions?: PeriodPickerOption[];
  onSelectPeriodOption?: (anchorDate: Date) => void;
  onJumpToToday?: () => void;
  onScrubLockChange?: (locked: boolean) => void;
}

type AccountChip = 'ALL' | 'CASH' | 'BANK' | 'WALLET';
type TrendMode = 'CALENDAR' | 'BARS';
type CategoryBasis = 'PURCHASES' | 'NET';

interface TracePoint {
  date: string;
  shortLabel: string;
  now: bigint;
  prior: bigint | null;
  refunds: bigint;
  state: InsightsTrendPoint['state'];
  evidenceRef: string | null;
  totals: InsightsTrendPoint['totals'];
}

function getThemeTokens(isDark: boolean) {
  return isDark
    ? {
        cardBg: '#141416',
        heroBorder: '#36302D',
        heroGradStart: '#1D1918',
        heroGradEnd: '#141416',
        heroGlow: '#4A2C19',
        border: '#29292C',
        hairline: 'rgba(255,255,255,0.08)',
        text: '#F8F8FA',
        muted: '#B9B9C1',
        quiet: '#8F8F9A',
        accent: '#FF9D43',
        accentText: '#FF9D43',
        accentSoft: 'rgba(255,157,67,0.14)',
        accentOnBg: '#160D00',
        chipActiveBg: '#FF9D43',
        chipActiveText: '#160D00',
        chipBorder: '#353539',
        chipText: '#CECED5',
        green: '#6BDFB9',
        greenSoft: 'rgba(107,223,185,0.14)',
        red: '#FB7185',
        indigo: '#B8B9FC',
        indigoSoft: '#2B293D',
        indigoText: '#C7C6FF',
        priorLine: '#AAA6E8',
        segTrack: '#09090B',
        segActive: '#303034',
        segText: '#B9B9C1',
        segTextActive: '#F8F8FA',
        stepperBg: 'rgba(255,255,255,0.06)',
        stepperBorder: 'rgba(255,255,255,0.12)',
        barTrack: '#212124',
        barFill: '#985C2C',
        barActiveTrack: '#463223',
        barActiveFill: '#FF9D43',
        heatRamp: ['#222225', '#4D311E', '#80451E', '#DE8030', '#FFB060'] as const,
        heatDarkTextAt: 3,
        heatOutline: '#FFFFFF',
        heatDisabledBorder: '#434346',
        dotStroke: '#151517',
        gridLine: 'rgba(255,255,255,0.11)',
        cursorLine: 'rgba(255,255,255,0.42)',
        catPalette: ['#FF9D43', '#A6A3FF', '#51C9F2', '#E997BC', '#6BDFB9', '#F0D667'] as const,
        accPalette: ['#72DDB5', '#AAABFF', '#FFB269', '#51C9F2'] as const,
      }
    : {
        cardBg: '#FFFFFF',
        heroBorder: '#DCE3F0',
        heroGradStart: '#FFFFFF',
        heroGradEnd: '#F7FAFE',
        heroGlow: '#FFEAD1',
        border: '#DCE3F0',
        hairline: 'rgba(3,29,68,0.08)',
        text: '#031D44',
        muted: '#475569',
        quiet: '#64748B',
        accent: '#F58A07',
        accentText: '#B45309',
        accentSoft: 'rgba(245,138,7,0.13)',
        accentOnBg: '#FFFFFF',
        chipActiveBg: colors.navyPrimary,
        chipActiveText: '#FFFFFF',
        chipBorder: '#CFD9EA',
        chipText: '#475569',
        green: '#059669',
        greenSoft: 'rgba(5,150,105,0.11)',
        red: '#E11D48',
        indigo: '#4338CA',
        indigoSoft: '#EEF0FF',
        indigoText: '#4338CA',
        priorLine: '#6366F1',
        segTrack: '#EDF2F8',
        segActive: '#FFFFFF',
        segText: '#64748B',
        segTextActive: '#031D44',
        stepperBg: '#F1F5FA',
        stepperBorder: '#DCE3F0',
        barTrack: '#EDF2F8',
        barFill: '#93B0D1',
        barActiveTrack: '#FFF1DE',
        barActiveFill: '#F58A07',
        heatRamp: ['#F1F5F9', '#FDE7CC', '#F9C480', '#F58A07', '#A64B00'] as const,
        heatDarkTextAt: 4,
        heatOutline: '#031D44',
        heatDisabledBorder: '#CBD5E1',
        dotStroke: '#FFFFFF',
        gridLine: 'rgba(3,29,68,0.10)',
        cursorLine: 'rgba(3,29,68,0.38)',
        catPalette: ['#E67E00', '#4F46E5', '#0284C7', '#DB2777', '#059669', '#CA8A04'] as const,
        accPalette: ['#059669', '#4F46E5', '#E67E00', '#0284C7'] as const,
      };
}

function splitMinorParts(
  minor: bigint,
  currency = 'INR',
): { sign: string; whole: string; fraction: string | null } {
  const neg = minor < 0n;
  const abs = neg ? -minor : minor;
  const rupees = abs / 100n;
  const paise = abs % 100n;
  const sym = currency === 'INR' ? '₹' : `${currency} `;
  return {
    sign: neg ? '−' : '',
    whole: `${sym}${rupees.toLocaleString('en-IN')}`,
    fraction: paise > 0n ? `.${paise.toString().padStart(2, '0')}` : null,
  };
}

function utcIsoWeekday(isoDate: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return 0;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return (d.getUTCDay() + 6) % 7; // Monday = 0, Sunday = 6
}

function getBucketShortLabel(pt: InsightsTrendPoint, period: InsightsPeriod): string {
  if (period === 'YEAR') {
    const m = /^(\d{4})-(\d{2})/.exec(pt.date);
    if (m) {
      const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return names[Number(m[2]) - 1] ?? pt.label;
    }
  }
  return formatShortLocalDate(pt.date);
}

function storyVisual(kind: string, t: ReturnType<typeof getThemeTokens>): {
  icon: AppIconName;
  color: string;
  bg: string;
} {
  switch (kind) {
    case 'REFUND_REVERSAL':
      return { icon: 'RotateCcw', color: t.green, bg: t.greenSoft };
    case 'FREQUENCY_BASKET':
      return { icon: 'Utensils', color: t.indigo, bg: t.indigoSoft };
    case 'PERIOD_CHANGE':
      return { icon: 'ArrowLeftRight', color: t.indigo, bg: t.indigoSoft };
    case 'UNUSUAL_DAY':
    case 'LARGEST_DAY':
      return { icon: 'Calendar', color: t.accent, bg: t.accentSoft };
    case 'POSSIBLE_REPEAT':
      return { icon: 'Repeat', color: t.indigo, bg: t.indigoSoft };
    case 'SPEND_GOAL':
      return { icon: 'Flag', color: t.accent, bg: t.accentSoft };
    default:
      return { icon: 'BarChart3', color: t.accent, bg: t.accentSoft };
  }
}

function withAlpha(color: string, alpha: number): string {
  const safeA = Math.max(0, Math.min(1, alpha));
  const raw = color.trim();
  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(raw);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${safeA})`;
  }
  const hex = raw.replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    const r = parseInt(hex[0] + hex[0], 16);
    const g = parseInt(hex[1] + hex[1], 16);
    const b = parseInt(hex[2] + hex[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${safeA})`;
  }
  if (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${safeA})`;
  }
  return `rgba(245, 138, 7, ${safeA})`;
}

function stripYear(label: string): string {
  const years = label.match(/\b20\d{2}\b/g);
  if (years && new Set(years).size > 1) return label;
  return label.replace(/\s+\b20\d{2}\b/g, '').trim();
}

function compactHeroTitle(label: string): string {
  return label
    .replace(/\bJanuary\b/g, 'Jan')
    .replace(/\bFebruary\b/g, 'Feb')
    .replace(/\bMarch\b/g, 'Mar')
    .replace(/\bApril\b/g, 'Apr')
    .replace(/\bJune\b/g, 'Jun')
    .replace(/\bJuly\b/g, 'Jul')
    .replace(/\bAugust\b/g, 'Aug')
    .replace(/\bSeptember\b/g, 'Sep')
    .replace(/\bOctober\b/g, 'Oct')
    .replace(/\bNovember\b/g, 'Nov')
    .replace(/\bDecember\b/g, 'Dec')
    .replace(/\s+–\s+/g, '–');
}

function accountKindIcon(kind: string): AppIconName {
  if (kind === 'CASH') return 'Banknote';
  if (kind === 'SHARED_NO_ACCOUNT') return 'Users';
  if (kind === 'BANK') return 'Landmark';
  return 'Wallet';
}

function accountColorIndex(kind: string, fallbackIdx: number): number {
  if (kind === 'CASH') return 0;
  if (kind === 'BANK') return 1;
  if (kind === 'WALLET') return 2;
  return fallbackIdx % 4;
}

export const InsightsView: React.FC<InsightsViewProps> = ({
  data,
  error,
  isDark,
  onRetry,
  onRefreshInsights,
  onOpenAddExpense,
  onOpenAllTransactions,
  onGoPrevPeriod,
  onGoNextPeriod,
  canGoPrevPeriod = false,
  canGoNextPeriod = false,
  periodLabel,
  timeRange,
  onChangeTimeRange,
  periodOptions = [],
  onSelectPeriodOption,
  onJumpToToday,
  onScrubLockChange,
}) => {
  const t = useMemo(() => getThemeTokens(isDark), [isDark]);
  const styles = useMemo(() => createStyles(t, isDark), [t, isDark]);
  const { width: windowWidth } = useWindowDimensions();
  const isWide = windowWidth >= 768;

  const [accountChip, setAccountChip] = useState<AccountChip>('ALL');
  const [trendMode, setTrendMode] = useState<TrendMode>('CALENDAR');
  const [selectedTrendDate, setSelectedTrendDate] = useState<string | null>(null);
  const [cursorIdx, setCursorIdx] = useState<number | null>(null);
  const [plotWidth, setPlotWidth] = useState<number>(310);
  const [categoryBasis, setCategoryBasis] = useState<CategoryBasis>('NET');
  const [expandOtherCats, setExpandOtherCats] = useState(false);
  const [showAllStories, setShowAllStories] = useState(false);
  const [rangeMenuOpen, setRangeMenuOpen] = useState(false);
  const [sheet, setSheet] = useState<InsightsSheetRequest | null>(null);
  const trendTransition = useSkeletonTransition(170);
  const categoryTransition = useSkeletonTransition(170);
  const accountsTransition = useSkeletonTransition(170);

  const periodIdentity = data
    ? `${data.meta.period}|${data.meta.selected.fromInclusive}|${data.meta.selected.toExclusive}`
    : '';
  useEffect(() => {
    setSelectedTrendDate(null);
    setCursorIdx(null);
    setExpandOtherCats(false);
    setShowAllStories(false);
    setRangeMenuOpen(false);
    setCategoryBasis('NET');
    setAccountChip('ALL');
    setSheet(null);
  }, [periodIdentity]);

  // Build cumulative trace series for hero SVG chart
  const tracePoints = useMemo<TracePoint[]>(() => {
    if (!data) return [];
    const observed = data.trend.filter(
      (pt) => pt.state !== 'FUTURE' && pt.state !== 'UNKNOWN' && pt.totals !== null,
    );
    let run = 0n;
    let prevRun = 0n;
    const hasPriorOverlay = Boolean(
      data.comparison && observed.some((p) => p.priorTotals != null),
    );
    return observed.map((pt) => {
      const net = parseMinorBigInt(pt.totals?.netSpendMinor);
      const ref = parseMinorBigInt(pt.totals?.refundsMinor);
      run += net;
      let prior: bigint | null = null;
      if (hasPriorOverlay && pt.priorTotals) {
        prevRun += parseMinorBigInt(pt.priorTotals.netSpendMinor);
        prior = prevRun;
      }
      return {
        date: pt.date,
        shortLabel: getBucketShortLabel(pt, data.meta.period),
        now: run,
        prior,
        refunds: ref,
        state: pt.state,
        evidenceRef: pt.evidenceRef,
        totals: pt.totals,
      };
    });
  }, [data]);

  const traceRef = useRef<{ pts: TracePoint[]; width: number }>({
    pts: tracePoints,
    width: plotWidth,
  });
  traceRef.current = { pts: tracePoints, width: plotWidth };

  const scrubAt = (locX: number) => {
    const { pts, width } = traceRef.current;
    if (pts.length <= 1 || width <= 0) return;
    const ratio = Math.max(0, Math.min(1, locX / width));
    const idx = Math.round(ratio * (pts.length - 1));
    setCursorIdx(idx);
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderGrant: (evt) => {
          onScrubLockChange?.(true);
          scrubAt(evt.nativeEvent.locationX);
        },
        onPanResponderMove: (evt) => {
          scrubAt(evt.nativeEvent.locationX);
        },
        onPanResponderRelease: () => {
          onScrubLockChange?.(false);
        },
        onPanResponderTerminate: () => {
          onScrubLockChange?.(false);
        },
      }),
    [onScrubLockChange],
  );

  if (error && !data) {
    return (
      <View style={styles.stateCard}>
        <AppIcon name="CircleAlert" size={32} color="#EF4444" />
        <Text style={styles.stateTitle}>Unable to load insights</Text>
        <Text style={styles.stateSub}>{error}</Text>
        <TouchableOpacity style={styles.primaryBtn} delayPressIn={0} onPress={onRetry}>
          <Text style={styles.primaryBtnText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!data) return null;

  const { meta, summary, comparison, forecast, accounts, categories, trend } = data;
  const currency = meta.currency;
  const netBig = parseMinorBigInt(summary.netSpendMinor);
  const purchasesBig = parseMinorBigInt(summary.purchasesMinor);
  const refundsBig = parseMinorBigInt(summary.refundsMinor);
  const incomeBig = parseMinorBigInt(summary.incomeMinor);
  const isNetRefund = netBig < 0n;
  const hasSpending = summary.purchaseCount > 0 || summary.refundCount > 0;
  const isEmptyPeriod = !hasSpending && incomeBig <= 0n && summary.transferCount === 0;
  const heroTitle = periodLabel || meta.selected.label;
  const displayHeroTitle = onChangeTimeRange ? compactHeroTitle(heroTitle) : heroTitle;
  const activeTimeRange: 'week' | 'month' | 'year' =
    timeRange ?? (meta.period.toLowerCase() as 'week' | 'month' | 'year');
  const activeRangeLabel =
    activeTimeRange.charAt(0).toUpperCase() + activeTimeRange.slice(1);

  const renderHeroHeader = () => (
    <View style={styles.heroHeaderRow}>
      <TouchableOpacity
        style={styles.periodTitleBtn}
        delayPressIn={0}
        activeOpacity={0.75}
        disabled={periodOptions.length === 0}
        onPress={() => {
          setRangeMenuOpen(false);
          setSheet({ kind: 'PERIOD_PICKER' });
        }}
        accessibilityRole="button"
        accessibilityLabel={`Choose period, ${heroTitle}`}
      >
        <Text style={styles.periodTitleText} numberOfLines={1}>
          {displayHeroTitle}
        </Text>
        {periodOptions.length > 0 ? (
          <AppIcon name="ChevronDown" size={15} color={t.muted} />
        ) : null}
      </TouchableOpacity>

      <View style={styles.heroHeaderRight}>
        {onChangeTimeRange ? (
          <View style={styles.rangeAnchor}>
            <TouchableOpacity
              style={styles.rangeChipBtn}
              delayPressIn={0}
              activeOpacity={0.78}
              onPress={() => setRangeMenuOpen((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={`Time range, ${activeRangeLabel}`}
              accessibilityState={{ expanded: rangeMenuOpen }}
            >
              <AppIcon name="Calendar" size={13} color={t.muted} />
              <Text style={styles.rangeChipText}>{activeRangeLabel}</Text>
              <AppIcon
                name={rangeMenuOpen ? 'ChevronUp' : 'ChevronDown'}
                size={13}
                color={t.muted}
              />
            </TouchableOpacity>
            {rangeMenuOpen ? (
              <View style={styles.rangeMenu}>
                {(['week', 'month', 'year'] as const).map((opt) => {
                  const selected = activeTimeRange === opt;
                  const lbl = opt.charAt(0).toUpperCase() + opt.slice(1);
                  return (
                    <TouchableOpacity
                      key={opt}
                      delayPressIn={0}
                      activeOpacity={0.78}
                      style={[
                        styles.rangeMenuItem,
                        selected && styles.rangeMenuItemActive,
                      ]}
                      onPress={() => {
                        setRangeMenuOpen(false);
                        if (opt !== activeTimeRange) onChangeTimeRange(opt);
                      }}
                    >
                      <Text
                        style={[
                          styles.rangeMenuItemText,
                          selected && styles.rangeMenuItemTextActive,
                        ]}
                      >
                        {lbl}
                      </Text>
                      {selected ? (
                        <AppIcon name="Check" size={15} color={t.accentText} />
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}
          </View>
        ) : null}

        {(onGoPrevPeriod || onGoNextPeriod) ? (
          <View style={styles.stepperRow}>
            <TouchableOpacity
              style={[styles.stepperBtn, !canGoPrevPeriod && styles.btnDisabled]}
              disabled={!canGoPrevPeriod}
              delayPressIn={0}
              activeOpacity={0.75}
              onPress={() => {
                setRangeMenuOpen(false);
                onGoPrevPeriod?.();
              }}
              accessibilityLabel="Previous period"
            >
              <AppIcon name="ChevronLeft" size={17} color={t.text} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.stepperBtn, !canGoNextPeriod && styles.btnDisabled]}
              disabled={!canGoNextPeriod}
              delayPressIn={0}
              activeOpacity={0.75}
              onPress={() => {
                setRangeMenuOpen(false);
                onGoNextPeriod?.();
              }}
              accessibilityLabel="Next period"
            >
              <AppIcon name="ChevronRight" size={17} color={t.text} />
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    </View>
  );

  // Empty period card
  if (isEmptyPeriod) {
    return (
      <View style={[styles.stateCard, styles.stateCardFront]}>
        {renderHeroHeader()}
        <AppIcon name="BarChart3" size={34} color={t.quiet} />
        <Text style={styles.stateTitle}>No spending recorded for this period</Text>
        <Text style={styles.stateSub}>
          {meta.coverageStart
            ? `Entries tracked since ${formatShortLocalDate(meta.coverageStart)}.`
            : 'Add an expense to see verified totals, breakdowns, and comparisons.'}
        </Text>
        <View style={styles.emptyActionsRow}>
          {onOpenAddExpense ? (
            <TouchableOpacity style={styles.primaryBtn} delayPressIn={0} onPress={onOpenAddExpense}>
              <Text style={styles.primaryBtnText}>Add expense</Text>
            </TouchableOpacity>
          ) : null}
          {canGoPrevPeriod && onGoPrevPeriod ? (
            <TouchableOpacity style={styles.secondaryBtn} delayPressIn={0} onPress={onGoPrevPeriod}>
              <Text style={styles.secondaryBtnText}>Previous period</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <InsightsEvidenceSheet
          request={sheet}
          data={data}
          isDark={isDark}
          onClose={() => setSheet(null)}
          onRefreshInsights={onRefreshInsights}
          onOpenAllTransactions={onOpenAllTransactions}
          periodOptions={periodOptions}
          periodLabel={meta.period}
          onSelectPeriodOption={onSelectPeriodOption}
          onJumpToToday={onJumpToToday}
        />
      </View>
    );
  }

  // Hero split digits
  const netParts = splitMinorParts(isNetRefund ? -netBig : netBig, currency);
  const compDeltaBig = comparison ? parseMinorBigInt(comparison.deltaMinor) : null;
  const compPctStr = comparison ? formatBpsPercent(comparison.deltaBps, 1) : null;

  // Largest purchase day (factual, never alarmist)
  const peakPoint: InsightsTrendPoint | null = trend.reduce<InsightsTrendPoint | null>(
    (best, pt) => {
      if (!pt.totals) return best;
      const amt = parseMinorBigInt(pt.totals.purchasesMinor);
      if (amt <= 0n) return best;
      if (!best || !best.totals) return pt;
      return amt > parseMinorBigInt(best.totals.purchasesMinor) ? pt : best;
    },
    null,
  );
  const peakPurchasesBig = peakPoint?.totals
    ? parseMinorBigInt(peakPoint.totals.purchasesMinor)
    : 0n;

  // Cumulative SVG calculations
  const renderCumulativeTrace = () => {
    if (tracePoints.length === 0) return null;
    const svgW = Math.max(180, plotWidth);
    const svgH = 108;
    const padY = 8;
    const padX = 4;

    let minVal = 0n;
    let maxVal = 0n;
    for (const p of tracePoints) {
      if (p.now < minVal) minVal = p.now;
      if (p.now > maxVal) maxVal = p.now;
      if (p.prior !== null) {
        if (p.prior < minVal) minVal = p.prior;
        if (p.prior > maxVal) maxVal = p.prior;
      }
    }
    const span = maxVal - minVal > 0n ? Number(maxVal - minVal) : 1;
    const sx = (i: number) =>
      tracePoints.length <= 1
        ? svgW / 2
        : padX + ((svgW - padX * 2) * i) / (tracePoints.length - 1);
    const sy = (v: bigint) =>
      svgH - padY - ((svgH - padY * 2) * Number(v - minVal)) / span;

    const zeroY = sy(0n);
    const activeIdx =
      cursorIdx !== null
        ? Math.max(0, Math.min(tracePoints.length - 1, cursorIdx))
        : tracePoints.length - 1;
    const activePt = tracePoints[activeIdx];
    const hasPriorLine = tracePoints.some((p) => p.prior !== null);

    const nowPath = tracePoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(i).toFixed(1)} ${sy(p.now).toFixed(1)}`)
      .join(' ');
    const lastX = sx(tracePoints.length - 1).toFixed(1);
    const firstX = sx(0).toFixed(1);
    const areaPath = `${nowPath} L${lastX} ${zeroY.toFixed(1)} L${firstX} ${zeroY.toFixed(1)} Z`;

    let priorPath = '';
    tracePoints.forEach((p, i) => {
      if (p.prior === null) return;
      priorPath += `${priorPath === '' ? 'M' : 'L'}${sx(i).toFixed(1)} ${sy(p.prior).toFixed(1)} `;
    });

    const tickCount = tracePoints.length === 7 ? 4 : Math.min(4, tracePoints.length);
    const tickIndices = Array.from(
      new Set(
        Array.from({ length: tickCount }, (_, i) =>
          Math.round(((tracePoints.length - 1) * i) / Math.max(1, tickCount - 1)),
        ),
      ),
    );

    const activeX = sx(activeIdx);
    const activeY = sy(activePt.now);
    const midY = (padY + (svgH - padY)) / 2;
    const gridYs = Array.from(new Set([padY, midY, svgH - padY, zeroY].map((y) => Math.round(y * 10) / 10)));

    return (
      <View style={styles.traceWrap}>
        <View
          style={styles.plotBox}
          onLayout={(e: LayoutChangeEvent) => {
            const w = Math.round(e.nativeEvent.layout.width);
            if (w > 40 && Math.abs(w - plotWidth) > 2) setPlotWidth(w);
          }}
          {...panResponder.panHandlers}
        >
          <Svg width={svgW} height={svgH} viewBox={`0 0 ${svgW} ${svgH}`}>
            <Defs>
              <LinearGradient id="arthaTraceFill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={t.accent} stopOpacity={isDark ? '0.28' : '0.20'} />
                <Stop offset="1" stopColor={t.accent} stopOpacity="0.01" />
              </LinearGradient>
            </Defs>

            {gridYs.map((gy) => (
              <Line
                key={gy}
                x1={0}
                y1={gy}
                x2={svgW}
                y2={gy}
                stroke={t.gridLine}
                strokeWidth={1}
                strokeDasharray={Math.abs(gy - zeroY) < 1 ? undefined : '2 5'}
              />
            ))}

            {tracePoints.length > 1 ? (
              <Path d={areaPath} fill="url(#arthaTraceFill)" />
            ) : null}

            {priorPath !== '' ? (
              <Path
                d={priorPath}
                stroke={t.priorLine}
                strokeWidth={1.8}
                strokeDasharray="4 5"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            ) : null}

            {tracePoints.length > 1 ? (
              <Path
                d={nowPath}
                stroke={t.accent}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            ) : null}

            {cursorIdx === null
              ? tracePoints.map((p, i) =>
                  p.refunds > 0n && i !== activeIdx ? (
                    <Circle
                      key={p.date}
                      cx={sx(i)}
                      cy={sy(p.now)}
                      r={4.5}
                      fill={t.green}
                      stroke={t.dotStroke}
                      strokeWidth={2}
                    />
                  ) : null,
                )
              : null}

            {cursorIdx !== null ? (
              <Line
                x1={activeX}
                y1={2}
                x2={activeX}
                y2={svgH - 2}
                stroke={t.cursorLine}
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            ) : null}

            {activePt.prior !== null ? (
              <Circle
                cx={activeX}
                cy={sy(activePt.prior)}
                r={3.2}
                fill={t.priorLine}
              />
            ) : null}

            <Circle
              cx={activeX}
              cy={activeY}
              r={8}
              fill={t.accent}
              fillOpacity={0.22}
            />
            <Circle
              cx={activeX}
              cy={activeY}
              r={4.5}
              fill={t.accent}
              stroke={t.dotStroke}
              strokeWidth={1.6}
            />
          </Svg>

          {/* Invisible tap columns so quick taps also scrub cleanly */}
          <View style={styles.plotTapOverlay} pointerEvents="box-none">
            {tracePoints.map((pt, i) => (
              <TouchableOpacity
                key={pt.date}
                style={{ flex: 1, height: '100%' }}
                activeOpacity={1}
                onPress={() => setCursorIdx(i)}
                accessibilityRole="button"
                accessibilityLabel={`${pt.shortLabel}, cumulative net ${formatMinorINR(pt.now, { currency })}`}
                              delayPressIn={0}
/>
            ))}
          </View>
        </View>

        <View style={styles.axisRow}>
          {tickIndices.map((idx, pos) => (
            <Text
              key={tracePoints[idx].date}
              style={[
                styles.axisLabel,
                pos === 0 && { textAlign: 'left' },
                pos === tickIndices.length - 1 && { textAlign: 'right' },
              ]}
            >
              {tracePoints[idx].shortLabel}
            </Text>
          ))}
        </View>

        {cursorIdx === null ? (
          <View style={styles.legendBar}>
            <View style={styles.legendKeyRow}>
              <View style={[styles.legendLineSolid, { backgroundColor: t.accent }]} />
              <Text style={styles.legendKeyText} numberOfLines={1}>
                {stripYear(meta.observed.label)}
              </Text>
            </View>
            {hasPriorLine && comparison ? (
              <View style={styles.legendKeyRow}>
                <View style={[styles.legendLineDash, { borderColor: t.priorLine }]} />
                <Text style={styles.legendKeyText} numberOfLines={1}>
                  {stripYear(comparison.priorRange.label)}
                </Text>
              </View>
            ) : null}
            <TouchableOpacity
              style={styles.legendCta}
              delayPressIn={0}
              onPress={() => setSheet({ kind: comparison ? 'COMPARISON' : 'CALCULATION' })}
            >
              <Text style={styles.accentLinkText}>
                {comparison ? 'Compare' : 'Details'}
              </Text>
              <AppIcon name="ChevronRight" size={14} color={t.accentText} />
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.trackerBar}>
            <TouchableOpacity
              style={styles.trackerLeft}
              delayPressIn={0}
              onPress={() => {
                if (activePt.evidenceRef) {
                  setSheet({
                    kind: 'EVIDENCE',
                    title: activePt.shortLabel,
                    subtitle: `Cumulative net ${formatMinorINR(activePt.now, { currency })}`,
                    evidenceRef: activePt.evidenceRef,
                  });
                }
              }}
            >
              <Text style={styles.accentLinkText} numberOfLines={1}>
                {activePt.shortLabel} · {formatMinorINR(activePt.now, { currency })} net
              </Text>
              <AppIcon name="ChevronRight" size={14} color={t.accentText} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.trackerReset}
              delayPressIn={0}
              onPress={() => setCursorIdx(null)}
            >
              <Text style={styles.trackerResetText}>Reset</Text>
              <AppIcon name="X" size={13} color={t.muted} />
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  // Stories (append validated forecast as a real story row if present)
  const visibleStories: InsightsStory[] = showAllStories
    ? [...data.stories, ...data.moreStories]
    : data.stories;

  const openStory = (story: InsightsStory) => {
    if (story.action === 'COMPARE') {
      setSheet({ kind: 'COMPARISON' });
      return;
    }
    setSheet({
      kind: 'EVIDENCE',
      title: story.title,
      subtitle: `${story.evidenceCount} ${story.evidenceCount === 1 ? 'entry' : 'entries'} · ${meta.observed.label}`,
      evidenceRef: story.evidenceRef,
      categoryKey:
        typeof story.facts.categoryKey === 'string'
          ? story.facts.categoryKey
          : undefined,
      howItWorks:
        story.kind === 'FREQUENCY_BASKET'
          ? 'Gross purchase change is split into purchase count change (at prior average) plus the residual average basket size change, so the parts always add up exactly.'
          : story.kind === 'UNUSUAL_DAY'
            ? 'Compares a completed day’s gross purchases against at least 8 earlier same-weekday samples from the past 12 weeks using median and MAD.'
            : story.kind === 'POSSIBLE_REPEAT'
              ? 'Matches repeated merchant/category purchases on a weekly, monthly, or month-end cadence with amounts within 15% of the median.'
              : 'Calculated directly from your eligible ledger entries in this period.',
    });
  };

  // Trend active bucket & mode
  const effectiveTrendMode: TrendMode =
    meta.period === 'MONTH' ? trendMode : 'BARS';
  const activeTrendPoint: InsightsTrendPoint | null =
    (selectedTrendDate
      ? trend.find((pt) => pt.date === selectedTrendDate)
      : null) ??
    peakPoint ??
    [...trend].reverse().find((pt) => pt.state !== 'FUTURE' && pt.totals !== null) ??
    null;
  const activeTrendIdx = activeTrendPoint
    ? trend.findIndex((pt) => pt.date === activeTrendPoint.date)
    : -1;
  const prevBucket = activeTrendIdx > 0 ? trend[activeTrendIdx - 1] : null;
  const nextBucket =
    activeTrendIdx >= 0 && activeTrendIdx < trend.length - 1
      ? trend[activeTrendIdx + 1]
      : null;

  const canStepPrev = Boolean(prevBucket && prevBucket.state !== 'FUTURE' && prevBucket.state !== 'UNKNOWN');
  const canStepNext = Boolean(nextBucket && nextBucket.state !== 'FUTURE' && nextBucket.state !== 'UNKNOWN');

  const openBucketSheet = (pt: InsightsTrendPoint) => {
    if (!pt.evidenceRef || !pt.totals) return;
    setSheet({
      kind: 'EVIDENCE',
      title: getBucketShortLabel(pt, meta.period),
      subtitle: `${pt.totals.purchaseCount} ${pt.totals.purchaseCount === 1 ? 'purchase' : 'purchases'}${pt.totals.refundCount > 0 ? ` · ${pt.totals.refundCount} refunds` : ''}`,
      evidenceRef: pt.evidenceRef,
    });
  };

  const renderCalendarGrid = () => {
    if (trend.length === 0) return null;
    const firstOffset = utcIsoWeekday(trend[0].date);
    const cells: Array<InsightsTrendPoint | null> = [
      ...Array.from({ length: firstOffset }, () => null),
      ...trend,
    ];
    while (cells.length % 7 !== 0) cells.push(null);
    const rows: Array<Array<InsightsTrendPoint | null>> = [];
    for (let i = 0; i < cells.length; i += 7) {
      rows.push(cells.slice(i, i + 7));
    }

    return (
      <View>
        <View style={styles.calRow}>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((wd, idx) => (
            <Text key={idx} style={styles.calWeekday}>
              {wd}
            </Text>
          ))}
        </View>
        <View style={{ gap: 6 }}>
          {rows.map((row, rIdx) => (
            <View key={rIdx} style={styles.calRow}>
              {row.map((pt, cIdx) => {
                if (!pt) {
                  return <View key={`sp-${rIdx}-${cIdx}`} style={styles.calCellSpacer} />;
                }
                const isFuture = pt.state === 'FUTURE' || pt.state === 'UNKNOWN';
                const pAmt = pt.totals ? parseMinorBigInt(pt.totals.purchasesMinor) : 0n;
                const rAmt = pt.totals ? parseMinorBigInt(pt.totals.refundsMinor) : 0n;
                let level = 0;
                if (!isFuture && pAmt > 0n && peakPurchasesBig > 0n) {
                  const ratio = Number(pAmt) / Number(peakPurchasesBig);
                  level = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(ratio) * 4)));
                }
                const isSelected = activeTrendPoint?.date === pt.date;
                const fill = isFuture ? 'transparent' : t.heatRamp[level];
                const highContrastText = !isFuture && level >= t.heatDarkTextAt;

                return (
                  <TouchableOpacity
                    key={pt.date}
                    disabled={isFuture}
                    delayPressIn={0}
                    activeOpacity={0.8}
                    onPress={() => {
                      if (isSelected) openBucketSheet(pt);
                      else setSelectedTrendDate(pt.date);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${getBucketShortLabel(pt, meta.period)} ${isFuture ? 'future' : `${formatMinorINR(pAmt, { currency })} purchases`}`}
                    style={[
                      styles.calCell,
                      { backgroundColor: fill },
                      isFuture && styles.calCellFuture,
                      isSelected && styles.calCellSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.calCellText,
                        highContrastText && {
                          color: isDark ? '#17120C' : '#FFFFFF',
                          fontWeight: '800',
                        },
                        isFuture && { color: t.quiet, opacity: 0.55 },
                      ]}
                    >
                      {pt.label}
                    </Text>
                    {!isFuture && rAmt > 0n ? (
                      <View
                        style={[
                          styles.calRefundDot,
                          { borderColor: fill },
                        ]}
                      />
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </View>
        <View style={styles.scaleRow}>
          <Text style={styles.scaleLabel}>Less</Text>
          {t.heatRamp.map((hex, idx) => (
            <View key={idx} style={[styles.scaleSwatch, { backgroundColor: hex }]} />
          ))}
          <Text style={styles.scaleLabel}>More</Text>
          {refundsBig > 0n ? (
            <View style={styles.scaleRefundKey}>
              <View style={[styles.scaleRefundDot, { backgroundColor: t.green }]} />
              <Text style={styles.scaleLabel}>Refund</Text>
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  const renderStemBars = () => {
    const showTicks = (i: number) => {
      if (meta.period !== 'MONTH') return true;
      return i === 0 || i === 4 || i === 9 || i === 14 || i === 19 || i === 24 || i === trend.length - 1;
    };

    // Use monotonic square-root scaling when one outlier spike dwarfs typical days,
    // keeping bars balanced and readable (matching the calendar heatmap ramp).
    const nonZeroAmounts = trend
      .filter((pt) => pt.state !== 'FUTURE' && pt.state !== 'UNKNOWN' && pt.totals)
      .map((pt) => parseMinorBigInt(pt.totals!.purchasesMinor))
      .filter((v) => v > 0n)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    const lowerMedian =
      nonZeroAmounts.length > 0
        ? nonZeroAmounts[Math.floor((nonZeroAmounts.length - 1) / 2)]
        : 0n;
    const useSqrtScale =
      nonZeroAmounts.length >= 2 &&
      lowerMedian > 0n &&
      peakPurchasesBig * 10n > lowerMedian * 35n;

    return (
      <View>
        <Text style={styles.metaLine}>
          Purchases by {meta.period === 'YEAR' ? 'month' : 'day'}
          {useSqrtScale ? ' · scaled for smaller days' : ''}
        </Text>
        <View style={styles.stemChart}>
          {trend.map((pt, i) => {
            const isFuture = pt.state === 'FUTURE' || pt.state === 'UNKNOWN';
            const pAmt = pt.totals ? parseMinorBigInt(pt.totals.purchasesMinor) : 0n;
            let pct = 0;
            if (!isFuture && pAmt > 0n && peakPurchasesBig > 0n) {
              const ratio = Number(pAmt) / Number(peakPurchasesBig);
              const scaled = useSqrtScale ? Math.sqrt(ratio) : ratio;
              pct = Math.max(6, Math.min(100, Math.round(scaled * 1000) / 10));
            }
            const isSelected = activeTrendPoint?.date === pt.date;
            const stamp =
              meta.period === 'YEAR'
                ? pt.label.charAt(0)
                : showTicks(i)
                  ? pt.label
                  : '';

            return (
              <TouchableOpacity
                key={pt.date}
                disabled={isFuture}
                delayPressIn={0}
                activeOpacity={0.8}
                onPress={() => {
                  if (isSelected) openBucketSheet(pt);
                  else setSelectedTrendDate(pt.date);
                }}
                style={styles.stemCol}
                accessibilityRole="button"
                accessibilityLabel={`${getBucketShortLabel(pt, meta.period)} ${isFuture ? 'future' : formatMinorINR(pAmt, { currency })}`}
              >
                <View
                  style={[
                    styles.stemTrack,
                    isSelected && { backgroundColor: t.barActiveTrack },
                    isFuture && { opacity: 0.45 },
                  ]}
                >
                  {pct > 0 ? (
                    <View
                      style={[
                        styles.stemFill,
                        {
                          height: `${pct}%`,
                          backgroundColor: isSelected ? t.barActiveFill : t.barFill,
                        },
                      ]}
                    />
                  ) : null}
                </View>
                <Text
                  style={[
                    styles.stemLabel,
                    isSelected && { color: t.accentText, fontWeight: '700' },
                  ]}
                  numberOfLines={1}
                >
                  {stamp}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    );
  };

  // Category Donut calculations
  const effectiveCatBasis: CategoryBasis =
    categoryBasis === 'NET' && data.canShowNetDonut ? 'NET' : 'PURCHASES';
  const sortedCats = [...categories].sort((a, b) => {
    const av = parseMinorBigInt(
      effectiveCatBasis === 'NET' ? a.netSpendMinor : a.purchasesMinor,
    );
    const bv = parseMinorBigInt(
      effectiveCatBasis === 'NET' ? b.netSpendMinor : b.purchasesMinor,
    );
    return bv > av ? 1 : bv < av ? -1 : 0;
  });
  const catTotalBig = effectiveCatBasis === 'NET' ? netBig : purchasesBig;
  const canRenderDonut =
    catTotalBig > 0n &&
    sortedCats.every(
      (c) =>
        parseMinorBigInt(
          effectiveCatBasis === 'NET' ? c.netSpendMinor : c.purchasesMinor,
        ) >= 0n,
    );

  const visibleCats = sortedCats.filter((c) =>
    effectiveCatBasis === 'NET'
      ? parseMinorBigInt(c.netSpendMinor) !== 0n || c.refundCount > 0
      : parseMinorBigInt(c.purchasesMinor) > 0n || c.refundCount > 0,
  );
  const displayCats =
    !expandOtherCats && visibleCats.length > 6
      ? visibleCats.slice(0, 5)
      : visibleCats;
  const otherCats =
    !expandOtherCats && visibleCats.length > 6 ? visibleCats.slice(5) : [];
  const otherShareBps = otherCats.reduce(
    (s, c) =>
      s +
      ((effectiveCatBasis === 'NET' ? c.netShareBps : c.purchaseShareBps) ?? 0),
    0,
  );
  const otherAmtBig = otherCats.reduce(
    (s, c) =>
      s +
      parseMinorBigInt(
        effectiveCatBasis === 'NET' ? c.netSpendMinor : c.purchasesMinor,
      ),
    0n,
  );

  const donutSize = 142;
  const donutStroke = 14;
  const donutR = (donutSize - donutStroke) / 2;
  const donutC = donutSize / 2;
  const donutCirc = 2 * Math.PI * donutR;
  let cumPct = 0;

  // Single authoritative color map per category key (keeps donut, spotlight, and legend 100% synced)
  const catColorMap = new Map<string, string>();
  visibleCats.forEach((cat, idx) => {
    catColorMap.set(cat.key, t.catPalette[idx % t.catPalette.length]);
  });

  // Single authoritative color map per account key (keeps allocation bar & filtered rows 100% synced)
  const accountColorMap = new Map<string, string>();
  accounts.forEach((acc, idx) => {
    accountColorMap.set(acc.key, t.accPalette[accountColorIndex(acc.kind, idx)]);
  });

  // Accounts chip scope (local only — never alters Hero or Smart Analysis)
  const visibleAccounts = accounts.filter((a) =>
    accountChip === 'ALL' ? true : a.kind === accountChip,
  );
  const scopeTotals = visibleAccounts.reduce(
    (acc, a) => ({
      net: acc.net + parseMinorBigInt(a.netSpendMinor),
      purchases: acc.purchases + parseMinorBigInt(a.purchasesMinor),
      entries: acc.entries + a.distinctTransactionCount,
    }),
    { net: 0n, purchases: 0n, entries: 0 },
  );
  const allAccountsWithPurchases = accounts.filter(
    (a) => parseMinorBigInt(a.purchasesMinor) > 0n,
  );

  // ========================================================
  // SECTION RENDERERS
  // ========================================================

  const renderHeroCard = () => (
    <View style={styles.heroCard}>
      {/* Background SVG subtle glow matching reference HTML (clipped safely on Android & iOS) */}
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { borderRadius: 23, overflow: 'hidden' }]}
      >
        <Svg
          style={StyleSheet.absoluteFill}
          width="100%"
          height="100%"
          preserveAspectRatio="none"
          viewBox="0 0 100 100"
        >
          <Defs>
            <LinearGradient id="heroBaseGrad" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={t.heroGradStart} stopOpacity="1" />
              <Stop offset="0.72" stopColor={t.heroGradEnd} stopOpacity="1" />
              <Stop offset="1" stopColor={t.heroGradEnd} stopOpacity="1" />
            </LinearGradient>
            <RadialGradient id="heroCornerGlow" cx="98" cy="0" r="80" fx="98" fy="0" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={t.heroGlow} stopOpacity={isDark ? '0.62' : '0.78'} />
              <Stop offset="1" stopColor={t.heroGradStart} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="100" height="100" fill="url(#heroBaseGrad)" />
          <Rect x="0" y="0" width="100" height="100" fill="url(#heroCornerGlow)" />
        </Svg>
      </View>

      {/* Top Row: Compact Period Picker + Range Chip + Steppers */}
      {renderHeroHeader()}

      {/* Hero Line: Net Amount + Comparison Tag */}
      <View style={styles.heroLine}>
        <TouchableOpacity
          style={{ flex: 1, minWidth: 0 }}
          delayPressIn={0}
          activeOpacity={0.78}
          onPress={() => setSheet({ kind: 'CALCULATION' })}
          accessibilityRole="button"
          accessibilityLabel="Open net spending calculation"
        >
          <View style={styles.heroLabelRow}>
            <Text style={styles.heroLabel} numberOfLines={1}>
              {isNetRefund ? 'Net refund' : 'Net spent'} · {stripYear(meta.observed.label)}
            </Text>
            <AppIcon name="Info" size={14} color={t.quiet} />
          </View>
          <Text
            style={[styles.heroTotal, isNetRefund && { color: t.green }]}
            numberOfLines={1}
          >
            {netParts.whole}
            {netParts.fraction ? (
              <Text
                style={[
                  styles.heroFraction,
                  isNetRefund && { color: t.green },
                ]}
              >
                {netParts.fraction}
              </Text>
            ) : null}
          </Text>
        </TouchableOpacity>

        {comparison && compDeltaBig !== null ? (
          <TouchableOpacity
            style={styles.compareCol}
            delayPressIn={0}
            activeOpacity={0.78}
            onPress={() => setSheet({ kind: 'COMPARISON' })}
            accessibilityRole="button"
            accessibilityLabel="Compare current and prior periods"
          >
            <View style={styles.compareTag}>
              {compDeltaBig !== 0n && compPctStr ? (
                <AppIcon
                  name={compDeltaBig > 0n ? 'ArrowUpRight' : 'ArrowDownLeft'}
                  size={13}
                  color={t.indigoText}
                  strokeWidth={2.4}
                />
              ) : null}
              <Text style={styles.compareTagText}>
                {compDeltaBig === 0n
                  ? 'No change'
                  : compPctStr
                    ? compPctStr
                    : formatMinorINR(comparison.prior.netSpendMinor, { currency })}
              </Text>
            </View>
            <Text style={styles.compareSub} numberOfLines={1}>
              {compDeltaBig !== 0n && !compPctStr
                ? `${stripYear(comparison.priorRange.label)} net`
                : `vs ${stripYear(comparison.priorRange.label)}`}
            </Text>
          </TouchableOpacity>
        ) : meta.coverageStart ? (
          <Text style={styles.coverageText}>
            Since {formatShortLocalDate(meta.coverageStart)}
          </Text>
        ) : null}
      </View>

      {/* Cumulative Net Line Chart */}
      {hasSpending ? renderCumulativeTrace() : null}

      {/* Income-only / transfer-only factual notice */}
      {!hasSpending && (incomeBig > 0n || summary.transferCount > 0) ? (
        <Text style={styles.incomeOnlyNote}>
          {incomeBig > 0n
            ? `Income logged: ${formatMinorINR(incomeBig, { currency })}. `
            : ''}
          {summary.transferCount > 0
            ? `${summary.transferCount} transfers excluded from spending.`
            : ''}
        </Text>
      ) : null}

      {/* Footer Pair: Purchases | Refunds */}
      {hasSpending ? (
        <View style={styles.pairRow}>
          <TouchableOpacity
            style={styles.pairBtn}
            delayPressIn={0}
            activeOpacity={0.78}
            onPress={() =>
              setSheet({
                kind: 'EVIDENCE',
                title: 'Purchases',
                subtitle: `${summary.purchaseCount} ${summary.purchaseCount === 1 ? 'purchase' : 'purchases'} · ${meta.observed.label}`,
                evidenceRef: summary.purchasesEvidenceRef ?? summary.evidenceRef,
              })
            }
          >
            <View style={[styles.pairIcon, { backgroundColor: t.accentSoft }]}>
              <AppIcon name="ArrowUpRight" size={16} color={t.accent} strokeWidth={2.2} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.pairLabelRow}>
                <Text style={styles.pairLabel}>Purchases</Text>
                <AppIcon name="ChevronRight" size={13} color={t.quiet} />
              </View>
              <Text style={styles.pairVal} numberOfLines={1} adjustsFontSizeToFit>
                {formatMinorINR(purchasesBig, { currency })}
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.pairBtn, styles.pairRightDivider]}
            delayPressIn={0}
            activeOpacity={0.78}
            onPress={() =>
              setSheet({
                kind: 'EVIDENCE',
                title: 'Refunds received',
                subtitle: `${summary.refundCount} ${summary.refundCount === 1 ? 'refund' : 'refunds'} · ${meta.observed.label}`,
                evidenceRef: summary.refundsEvidenceRef ?? summary.evidenceRef,
              })
            }
          >
            <View style={[styles.pairIcon, { backgroundColor: t.greenSoft }]}>
              <AppIcon name="RotateCcw" size={16} color={t.green} strokeWidth={2.1} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.pairLabelRow}>
                <Text style={styles.pairLabel}>Refunds</Text>
                <AppIcon name="ChevronRight" size={13} color={t.quiet} />
              </View>
              <Text
                style={[styles.pairVal, refundsBig > 0n && { color: t.green }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatMinorINR(refundsBig, { currency })}
              </Text>
            </View>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );

  const renderSmartAnalysis = () => {
    if (!hasSpending) return null;
    const hasStories = visibleStories.length > 0 || Boolean(forecast);

    return (
      <View style={styles.analysisWrap}>
        <View style={styles.analysisHeader}>
          <Text style={styles.sectionTitle}>Smart Analysis</Text>
          <TouchableOpacity
            style={styles.infoIconBtn}
            delayPressIn={0}
            activeOpacity={0.75}
            onPress={() => setSheet({ kind: 'METHOD_INFO' })}
            accessibilityRole="button"
            accessibilityLabel="How Smart Analysis works"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <AppIcon name="Info" size={17} color={t.quiet} />
          </TouchableOpacity>
        </View>

        <View style={styles.findingsCard}>
          {!hasStories ? (
            <Text style={styles.emptyCardLine}>
              No unusual changes found for this period.
            </Text>
          ) : (
            <>
              {forecast ? (
                <TouchableOpacity
                  style={styles.storyRow}
                  delayPressIn={0}
                  activeOpacity={0.78}
                  onPress={() => setSheet({ kind: 'FORECAST' })}
                >
                  <View style={[styles.storyIconBox, { backgroundColor: t.accentSoft }]}>
                    <AppIcon name="BarChart3" size={19} color={t.accent} />
                  </View>
                  <View style={styles.storyCol}>
                    <Text style={styles.storyTitle}>
                      Month estimate · {formatMinorINR(forecast.estimateMinor, { currency })}
                    </Text>
                    <Text style={styles.storyDetail}>
                      {forecast.hasInterval && forecast.lowMinor && forecast.highMinor
                        ? `Likely range ${formatMinorINR(forecast.lowMinor, { currency })} to ${formatMinorINR(forecast.highMinor, { currency })}.`
                        : `Validated over ${forecast.validationPeriods} past months against a simple pace baseline.`}
                    </Text>
                    <View style={styles.storyFootRow}>
                      <Text style={styles.accentLinkText}>See estimate details</Text>
                      <AppIcon name="ArrowRight" size={14} color={t.accentText} />
                    </View>
                  </View>
                </TouchableOpacity>
              ) : null}

              {visibleStories.map((story, idx) => {
                const vis = storyVisual(story.kind, t);
                return (
                  <TouchableOpacity
                    key={story.id}
                    style={[
                      styles.storyRow,
                      (idx > 0 || Boolean(forecast)) && styles.rowDivider,
                    ]}
                    delayPressIn={0}
                    activeOpacity={0.78}
                    onPress={() => openStory(story)}
                  >
                    <View style={[styles.storyIconBox, { backgroundColor: vis.bg }]}>
                      <AppIcon name={vis.icon} size={19} color={vis.color} />
                    </View>
                    <View style={styles.storyCol}>
                      <Text style={styles.storyTitle}>{story.title}</Text>
                      <Text style={styles.storyDetail}>{story.detail}</Text>
                      <View style={styles.storyFootRow}>
                        <Text style={styles.accentLinkText}>{story.actionLabel}</Text>
                        <AppIcon name="ArrowRight" size={14} color={t.accentText} />
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </>
          )}

          {data.moreStories.length > 0 ? (
            <TouchableOpacity
              style={[styles.seeMoreFooter, styles.rowDivider]}
              delayPressIn={0}
              onPress={() => setShowAllStories((v) => !v)}
            >
              <Text style={styles.accentLinkText}>
                {showAllStories
                  ? 'Show fewer'
                  : `See ${data.moreStories.length} more`}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    );
  };

  const renderTrendCard = () => {
    if (!hasSpending || trend.length === 0) return null;
    const isActiveRefundOnly =
      activeTrendPoint?.totals &&
      parseMinorBigInt(activeTrendPoint.totals.purchasesMinor) === 0n &&
      parseMinorBigInt(activeTrendPoint.totals.refundsMinor) > 0n;

    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.sectionTitle}>Spending trend</Text>
          {meta.period === 'MONTH' ? (
            <View style={styles.segmentWrap}>
              {(
                [
                  { key: 'CALENDAR', icon: 'Calendar', label: 'Calendar view' },
                  { key: 'BARS', icon: 'BarChart3', label: 'Bars view' },
                ] as const
              ).map((opt) => {
                const active = effectiveTrendMode === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    delayPressIn={0}
                    activeOpacity={0.8}
                    onPress={() => {
                      if (opt.key === effectiveTrendMode) return;
                      trendTransition.trigger(() => setTrendMode(opt.key));
                    }}
                    style={[styles.segIconBtn, active && styles.segBtnActive]}
                    accessibilityRole="button"
                    accessibilityLabel={opt.label}
                  >
                    <AppIcon
                      name={opt.icon}
                      size={16}
                      color={active ? t.segTextActive : t.segText}
                    />
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}
        </View>

        {/* 2-Column Stat Strip */}
        <View style={styles.statsStrip}>
          <TouchableOpacity
            style={styles.statCol}
            delayPressIn={0}
            activeOpacity={0.78}
            onPress={() => setSheet({ kind: 'CALCULATION' })}
          >
            <View style={styles.statLabelRow}>
              <Text style={styles.statLabel}>
                {isNetRefund ? 'Net refunded / day' : 'Net spent / day'}
              </Text>
              <AppIcon name="ChevronRight" size={13} color={t.quiet} />
            </View>
            <Text style={styles.statVal} numberOfLines={1} adjustsFontSizeToFit>
              {summary.dailyAverageMinor !== null
                ? formatMinorINR(summary.dailyAverageMinor, { currency })
                : '₹0'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.statCol, styles.statDivider]}
            delayPressIn={0}
            activeOpacity={0.78}
            onPress={() => setSheet({ kind: 'SPEND_DAYS' })}
          >
            <View style={styles.statLabelRow}>
              <Text style={styles.statLabel}>Spend days</Text>
              <AppIcon name="ChevronRight" size={13} color={t.quiet} />
            </View>
            <Text style={styles.statVal}>
              {meta.spendDays}{' '}
              <Text style={styles.statMuted}>of {meta.elapsedDays}</Text>
            </Text>
          </TouchableOpacity>
        </View>

        {trendTransition.transitioning ? (
          <View
            testID="insights-trend-skeleton"
            style={{ gap: 10, paddingVertical: 8 }}
          >
            {effectiveTrendMode === 'CALENDAR' ? (
              Array.from({ length: 4 }).map((_, rowIdx) => (
                <View key={rowIdx} style={{ flexDirection: 'row', gap: 6 }}>
                  {Array.from({ length: 7 }).map((__, colIdx) => (
                    <SkeletonBox
                      key={colIdx}
                      width="100%"
                      height={34}
                      borderRadius={9}
                      style={{ flex: 1 }}
                    />
                  ))}
                </View>
              ))
            ) : (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-end',
                  justifyContent: 'space-between',
                  gap: 6,
                  height: 152,
                  paddingTop: 12,
                }}
              >
                {[38, 72, 24, 96, 54, 128, 64, 42, 88, 30, 76, 52].map((h, i) => (
                  <SkeletonBox
                    key={i}
                    width="100%"
                    height={h}
                    borderRadius={5}
                    style={{ flex: 1 }}
                  />
                ))}
              </View>
            )}
          </View>
        ) : effectiveTrendMode === 'CALENDAR'
          ? renderCalendarGrid()
          : renderStemBars()}

        {peakPoint && peakPoint.totals ? (
          <TouchableOpacity
            style={styles.peakBtn}
            delayPressIn={0}
            activeOpacity={0.78}
            onPress={() => openBucketSheet(peakPoint)}
          >
            <Text style={styles.accentLinkText}>
              Largest day · {getBucketShortLabel(peakPoint, meta.period)} ·{' '}
              {formatMinorINR(peakPoint.totals.purchasesMinor, { currency })}
            </Text>
            <AppIcon name="ChevronRight" size={14} color={t.accentText} />
          </TouchableOpacity>
        ) : null}

        {activeTrendPoint && activeTrendPoint.totals ? (
          <View style={styles.chartCtrl}>
            <TouchableOpacity
              style={[styles.ctrlStepBtn, !canStepPrev && styles.btnDisabled]}
              disabled={!canStepPrev}
              delayPressIn={0}
              onPress={() => prevBucket && setSelectedTrendDate(prevBucket.date)}
              accessibilityLabel="Previous bucket"
            >
              <AppIcon name="ChevronLeft" size={17} color={t.text} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.ctrlInspectBtn}
              delayPressIn={0}
              activeOpacity={0.78}
              onPress={() => openBucketSheet(activeTrendPoint)}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  style={[
                    styles.ctrlTitle,
                    isActiveRefundOnly && { color: t.green },
                  ]}
                  numberOfLines={1}
                >
                  {getBucketShortLabel(activeTrendPoint, meta.period)} ·{' '}
                  {formatMinorINR(
                    isActiveRefundOnly
                      ? activeTrendPoint.totals.refundsMinor
                      : activeTrendPoint.totals.purchasesMinor,
                    { currency },
                  )}
                  {activeTrendPoint.state === 'PARTIAL' ? ' (so far)' : ''}
                </Text>
                <Text style={styles.ctrlSub} numberOfLines={1}>
                  {isActiveRefundOnly
                    ? 'Refund received'
                    : `${activeTrendPoint.totals.purchaseCount} ${activeTrendPoint.totals.purchaseCount === 1 ? 'purchase' : 'purchases'}${parseMinorBigInt(activeTrendPoint.totals.refundsMinor) > 0n ? ` · ${formatMinorINR(activeTrendPoint.totals.refundsMinor, { currency })} refunded` : ''}`}
                </Text>
              </View>
              <AppIcon name="ChevronRight" size={16} color={t.accentText} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.ctrlStepBtn, !canStepNext && styles.btnDisabled]}
              disabled={!canStepNext}
              delayPressIn={0}
              onPress={() => nextBucket && setSelectedTrendDate(nextBucket.date)}
              accessibilityLabel="Next bucket"
            >
              <AppIcon name="ChevronRight" size={17} color={t.text} />
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    );
  };

  const renderCategoryCard = () => {
    const topCat = displayCats[0] ?? null;
    const topBps = topCat
      ? (effectiveCatBasis === 'NET' ? topCat.netShareBps : topCat.purchaseShareBps) ?? 0
      : 0;
    const topColor = topCat
      ? catColorMap.get(topCat.key) ?? t.catPalette[0]
      : t.accent;
    const totalParts = splitMinorParts(catTotalBig, currency);

    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.sectionTitle}>By category</Text>
          {data.canShowNetDonut && refundsBig > 0n ? (
            <View style={styles.segmentWrap}>
              {(['NET', 'PURCHASES'] as const).map((b) => {
                const active = effectiveCatBasis === b;
                return (
                  <TouchableOpacity
                    key={b}
                    delayPressIn={0}
                    activeOpacity={0.8}
                    onPress={() => {
                      if (b === effectiveCatBasis) return;
                      categoryTransition.trigger(() => setCategoryBasis(b));
                    }}
                    style={[styles.segTextBtn, active && styles.segBtnActive]}
                  >
                    <Text
                      style={[
                        styles.segText,
                        active && styles.segTextActive,
                      ]}
                    >
                      {b === 'PURCHASES' ? 'Purchases' : 'Net'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : (
            <Text style={styles.basisLabel}>
              {effectiveCatBasis === 'NET' ? 'Net' : 'Purchases'}
            </Text>
          )}
        </View>

        <Text style={styles.metaLine}>
          {effectiveCatBasis === 'NET' ? 'After refunds' : 'Before refunds'} ·{' '}
          {meta.observed.label}
        </Text>

        {categoryTransition.transitioning ? (
          <View
            testID="insights-category-skeleton"
            style={{ gap: 14, paddingTop: 6 }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
              <SkeletonBox width={142} height={142} borderRadius={71} />
              <View style={{ flex: 1, gap: 8 }}>
                <SkeletonBox width="52%" height={11} borderRadius={5} />
                <SkeletonBox width="78%" height={18} borderRadius={6} />
                <SkeletonBox width="64%" height={12} borderRadius={5} />
              </View>
            </View>
            {[0, 1, 2].map((i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <SkeletonBox width={36} height={36} borderRadius={12} />
                <SkeletonBox width="48%" height={14} borderRadius={6} style={{ flex: 1 }} />
                <SkeletonBox width={64} height={14} borderRadius={6} />
              </View>
            ))}
          </View>
        ) : visibleCats.length === 0 ? (
          <Text style={styles.emptyCardLine}>No category spending in this period.</Text>
        ) : (
          <>
            {canRenderDonut && topCat ? (
              <View style={styles.ringWrap}>
                <View style={styles.donutWrap}>
                  <Svg
                    width={donutSize}
                    height={donutSize}
                    viewBox={`0 0 ${donutSize} ${donutSize}`}
                  >
                    <Circle
                      cx={donutC}
                      cy={donutC}
                      r={donutR}
                      stroke={t.barTrack}
                      strokeWidth={donutStroke}
                      fill="none"
                    />
                    <G rotation={-90} origin={`${donutC}, ${donutC}`}>
                      {(() => {
                        const nonZeroCount =
                          displayCats.filter(
                            (c) =>
                              ((effectiveCatBasis === 'NET'
                                ? c.netShareBps
                                : c.purchaseShareBps) ?? 0) > 0,
                          ).length + (otherShareBps > 0 ? 1 : 0);
                        return (
                          <>
                            {displayCats.map((cat, idx) => {
                              const bps =
                                (effectiveCatBasis === 'NET'
                                  ? cat.netShareBps
                                  : cat.purchaseShareBps) ?? 0;
                              if (bps <= 0) return null;
                              const pct = bps / 100;
                              const strokeColor =
                                catColorMap.get(cat.key) ?? t.catPalette[idx % t.catPalette.length];
                              if (nonZeroCount === 1) {
                                return (
                                  <Circle
                                    key={cat.key}
                                    cx={donutC}
                                    cy={donutC}
                                    r={donutR}
                                    stroke={strokeColor}
                                    strokeWidth={donutStroke}
                                    fill="none"
                                  />
                                );
                              }
                              const gapPct = Math.min(0.8, pct * 0.22);
                              const segLen = (Math.max(0.2, pct - gapPct) / 100) * donutCirc;
                              const dashOffset = -((cumPct + gapPct / 2) / 100) * donutCirc;
                              cumPct += pct;
                              return (
                                <Circle
                                  key={cat.key}
                                  cx={donutC}
                                  cy={donutC}
                                  r={donutR}
                                  stroke={strokeColor}
                                  strokeWidth={donutStroke}
                                  strokeDasharray={`${segLen} ${donutCirc}`}
                                  strokeDashoffset={dashOffset}
                                  strokeLinecap="butt"
                                  fill="none"
                                />
                              );
                            })}
                            {otherCats.length > 0 && otherShareBps > 0 ? (
                              <Circle
                                cx={donutC}
                                cy={donutC}
                                r={donutR}
                                stroke={isDark ? '#63636D' : '#94A3B8'}
                                strokeWidth={donutStroke}
                                strokeDasharray={`${(otherShareBps / 10000) * donutCirc} ${donutCirc}`}
                                strokeDashoffset={-(cumPct / 100) * donutCirc}
                                strokeLinecap="butt"
                                fill="none"
                              />
                            ) : null}
                          </>
                        );
                      })()}
                    </G>
                  </Svg>
                  <View style={styles.donutCenter}>
                    <Text
                      style={styles.donutAmt}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                    >
                      {totalParts.whole}
                    </Text>
                    <Text style={styles.donutSub}>
                      {effectiveCatBasis === 'NET' ? 'Net spent' : 'Purchases'}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.topCatSpotlight}
                  delayPressIn={0}
                  activeOpacity={0.78}
                  onPress={() =>
                    setSheet({
                      kind: 'EVIDENCE',
                      title: topCat.label,
                      subtitle: `${topCat.purchaseCount} purchases${topCat.refundCount > 0 ? ` · ${topCat.refundCount} refunds` : ''} · ${meta.observed.label}`,
                      evidenceRef: topCat.evidenceRef,
                      categoryKey: topCat.key,
                    })
                  }
                >
                  <Text style={styles.topCatEyebrow}>Top category</Text>
                  <Text style={[styles.topCatShare, { color: topColor }]}>
                    {(topBps / 100).toFixed(1)}%
                  </Text>
                  <Text style={styles.topCatName} numberOfLines={2}>
                    {topCat.label}
                  </Text>
                  <View style={styles.legendCtaLeft}>
                    <Text style={styles.accentLinkText}>See entries</Text>
                    <AppIcon name="ChevronRight" size={14} color={t.accentText} />
                  </View>
                </TouchableOpacity>
              </View>
            ) : (
              <Text style={styles.blockNote}>
                {catTotalBig < 0n
                  ? `Refunds exceeded purchases by ${formatMinorINR(-catTotalBig, { currency })}.`
                  : catTotalBig === 0n
                    ? 'No positive net total to split for this period.'
                    : 'Some categories have more refunds than purchases.'}{' '}
                See exact amounts below.
              </Text>
            )}

            <View style={styles.rowsList}>
              {displayCats.map((cat, idx) => {
                const bps =
                  (effectiveCatBasis === 'NET'
                    ? cat.netShareBps
                    : cat.purchaseShareBps) ?? 0;
                const amt = parseMinorBigInt(
                  effectiveCatBasis === 'NET' ? cat.netSpendMinor : cat.purchasesMinor,
                );
                const catCfg = getCategoryIconConfig(cat.label, isDark);
                const catColor =
                  catColorMap.get(cat.key) ?? t.catPalette[idx % t.catPalette.length];

                return (
                  <TouchableOpacity
                    key={cat.key}
                    style={[styles.legendRow, idx > 0 && styles.rowDivider]}
                    delayPressIn={0}
                    activeOpacity={0.78}
                    onPress={() =>
                      setSheet({
                        kind: 'EVIDENCE',
                        title: cat.label,
                        subtitle: `${cat.purchaseCount} purchases${cat.refundCount > 0 ? ` · ${cat.refundCount} refunds` : ''} · ${meta.observed.label}`,
                        evidenceRef: cat.evidenceRef,
                        categoryKey: cat.key,
                      })
                    }
                  >
                    <View
                      style={[
                        styles.rowIconBox,
                        { backgroundColor: withAlpha(catColor, isDark ? 0.16 : 0.13) },
                      ]}
                    >
                      <AppIcon name={catCfg.iconName} size={18} color={catColor} />
                    </View>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {cat.label}
                    </Text>
                    <Text
                      style={[
                        styles.rowAmount,
                        amt < 0n ? { color: t.green } : amt > 0n ? { color: t.red } : null,
                      ]}
                    >
                      {formatMinorINR(amt < 0n ? -amt : amt, { currency })}
                    </Text>
                    {canRenderDonut ? (
                      <Text style={styles.rowShare}>{(bps / 100).toFixed(1)}%</Text>
                    ) : null}
                    <AppIcon name="ChevronRight" size={15} color={t.quiet} />
                  </TouchableOpacity>
                );
              })}

              {otherCats.length > 0 ? (
                <TouchableOpacity
                  style={[styles.legendRow, styles.rowDivider]}
                  delayPressIn={0}
                  onPress={() => setExpandOtherCats(true)}
                >
                  <View
                    style={[
                      styles.rowIconBox,
                      { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#EEF2F7' },
                    ]}
                  >
                    <AppIcon name="Tag" size={17} color={t.muted} />
                  </View>
                  <Text style={styles.rowTitle}>Other ({otherCats.length})</Text>
                  <Text style={styles.rowAmount}>
                    {formatMinorINR(otherAmtBig, { currency })}
                  </Text>
                  {canRenderDonut ? (
                    <Text style={styles.rowShare}>
                      {(otherShareBps / 100).toFixed(1)}%
                    </Text>
                  ) : null}
                  <AppIcon name="ChevronRight" size={15} color={t.quiet} />
                </TouchableOpacity>
              ) : null}
            </View>
          </>
        )}
      </View>
    );
  };

  const renderAccountsCard = () => {
    if (accounts.length === 0) return null;
    const detailText =
      accountChip === 'ALL'
        ? `Net spend across ${visibleAccounts.length} ${visibleAccounts.length === 1 ? 'account' : 'accounts'}`
        : `${accountChip.charAt(0) + accountChip.slice(1).toLowerCase()} · ${scopeTotals.entries} ${scopeTotals.entries === 1 ? 'entry' : 'entries'}`;

    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.sectionTitle}>Accounts</Text>
          {onOpenAllTransactions ? (
            <TouchableOpacity
              style={styles.inlineAction}
              delayPressIn={0}
              onPress={onOpenAllTransactions}
            >
              <Text style={styles.accentLinkText}>All entries</Text>
              <AppIcon name="ChevronRight" size={14} color={t.accentText} />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.chipsWrap}>
          {(
            [
              { key: 'ALL', label: 'All' },
              { key: 'CASH', label: 'Cash' },
              { key: 'BANK', label: 'Bank' },
              { key: 'WALLET', label: 'Wallet' },
            ] as const
          ).map((opt) => {
            const active = accountChip === opt.key;
            return (
              <TouchableOpacity
                key={opt.key}
                delayPressIn={0}
                activeOpacity={0.8}
                onPress={() => {
                  if (opt.key === accountChip) return;
                  accountsTransition.trigger(() => setAccountChip(opt.key));
                }}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {accountsTransition.transitioning ? (
          <View
            testID="insights-accounts-skeleton"
            style={{ gap: 12, paddingTop: 4 }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <SkeletonBox width="54%" height={12} borderRadius={5} />
              <SkeletonBox width={68} height={13} borderRadius={5} />
            </View>
            {accountChip === 'ALL' ? (
              <SkeletonBox width="100%" height={10} borderRadius={5} />
            ) : null}
            {[0, 1].map((i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <SkeletonBox width={36} height={36} borderRadius={12} />
                <View style={{ flex: 1, gap: 5 }}>
                  <SkeletonBox width={i === 0 ? '58%' : '46%'} height={14} borderRadius={6} />
                  <SkeletonBox width="38%" height={11} borderRadius={5} />
                </View>
                <SkeletonBox width={60} height={14} borderRadius={6} />
              </View>
            ))}
          </View>
        ) : (
        <>
        <View style={styles.metaBetween}>
          <Text style={styles.metaLine}>{detailText}</Text>
          <Text
            style={[
              styles.metaTotal,
              scopeTotals.net < 0n
                ? { color: t.green }
                : scopeTotals.net > 0n
                  ? { color: t.red }
                  : null,
            ]}
          >
            {formatMinorINR(
              scopeTotals.net < 0n ? -scopeTotals.net : scopeTotals.net,
              { currency },
            )}
          </Text>
        </View>

        {accountChip === 'ALL' && purchasesBig > 0n && allAccountsWithPurchases.length > 0 ? (
          <View style={styles.allocSection}>
            <View style={styles.allocationBar}>
              {allAccountsWithPurchases.map((acc, idx) => {
                const pAmt = parseMinorBigInt(acc.purchasesMinor);
                const cHex = accountColorMap.get(acc.key) ?? t.accPalette[idx % t.accPalette.length];
                const weight =
                  purchasesBig > 0n
                    ? Math.max(1, Number((pAmt * 10000n) / purchasesBig))
                    : 1;
                return (
                  <View
                    key={acc.key}
                    style={[
                      styles.allocSeg,
                      {
                        flex: weight,
                        backgroundColor: cHex,
                      },
                    ]}
                  />
                );
              })}
            </View>
            <Text style={styles.metaLine}>Bar shows purchases before refunds</Text>
          </View>
        ) : null}

        {visibleAccounts.length === 0 ? (
          <Text style={styles.emptyCardLine}>
            No {accountChip.toLowerCase()} account activity in this period.
          </Text>
        ) : (
          <View style={styles.rowsList}>
            {visibleAccounts.map((acc, idx) => {
              const net = parseMinorBigInt(acc.netSpendMinor);
              const ref = parseMinorBigInt(acc.refundsMinor);
              const cHex = accountColorMap.get(acc.key) ?? t.accPalette[idx % t.accPalette.length];
              return (
                <TouchableOpacity
                  key={acc.key}
                  style={[styles.accountRow, idx > 0 && styles.rowDivider]}
                  delayPressIn={0}
                  activeOpacity={0.78}
                  onPress={() =>
                    setSheet({
                      kind: 'EVIDENCE',
                      title: acc.label,
                      subtitle: `${acc.distinctTransactionCount} ${acc.distinctTransactionCount === 1 ? 'entry' : 'entries'} · ${meta.observed.label}`,
                      evidenceRef: acc.evidenceRef,
                      howItWorks:
                        acc.kind === 'SHARED_NO_ACCOUNT'
                          ? 'Shared expenses paid by someone else appear here until linked to one of your funding accounts.'
                          : 'Bar shows share of gross purchases before refunds across all accounts.',
                    })
                  }
                >
                  <View
                    style={[
                      styles.rowIconBox,
                      { backgroundColor: withAlpha(cHex, isDark ? 0.16 : 0.13) },
                    ]}
                  >
                    <AppIcon
                      name={accountKindIcon(acc.kind)}
                      size={18}
                      color={cHex}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {acc.label}
                      {acc.isArchived ? ' (Archived)' : ''}
                    </Text>
                    <Text style={styles.accSub} numberOfLines={1}>
                      {acc.distinctTransactionCount}{' '}
                      {acc.distinctTransactionCount === 1 ? 'entry' : 'entries'}
                      {ref > 0n
                        ? ` · ${formatMinorINR(ref, { currency })} refunded`
                        : ''}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.rowAmount,
                      net < 0n ? { color: t.green } : net > 0n ? { color: t.red } : null,
                    ]}
                  >
                    {formatMinorINR(net < 0n ? -net : net, { currency })}
                  </Text>
                  <AppIcon name="ChevronRight" size={15} color={t.quiet} />
                </TouchableOpacity>
              );
            })}
          </View>
        )}
        </>
        )}
      </View>
    );
  };

  return (
    <View style={styles.root}>
      {isWide ? (
        <View style={styles.wideGrid}>
          <View style={styles.gridCol}>
            {renderHeroCard()}
            {renderSmartAnalysis()}
            {renderTrendCard()}
          </View>
          <View style={styles.gridCol}>
            {renderCategoryCard()}
            {renderAccountsCard()}
          </View>
        </View>
      ) : (
        <View style={styles.stackCol}>
          {renderHeroCard()}
          {renderSmartAnalysis()}
          {renderTrendCard()}
          {renderCategoryCard()}
          {renderAccountsCard()}
        </View>
      )}

      <InsightsEvidenceSheet
        request={sheet}
        data={data}
        isDark={isDark}
        onClose={() => setSheet(null)}
        onRefreshInsights={onRefreshInsights}
        onOpenAllTransactions={onOpenAllTransactions}
        periodOptions={periodOptions}
        periodLabel={meta.period}
        onSelectPeriodOption={onSelectPeriodOption}
        onJumpToToday={onJumpToToday}
      />
    </View>
  );
};

const createStyles = (t: ReturnType<typeof getThemeTokens>, isDark: boolean) =>
  StyleSheet.create({
    root: {
      width: '100%',
    },
    stackCol: {
      gap: 18,
    },
    wideGrid: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 20,
    },
    gridCol: {
      flex: 1,
      minWidth: 0,
      gap: 18,
    },
    card: {
      backgroundColor: t.cardBg,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: t.border,
      padding: 19,
      gap: 10,
    },
    heroCard: {
      backgroundColor: t.heroGradEnd,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: t.heroBorder,
      paddingHorizontal: 19,
      paddingTop: 14,
      paddingBottom: 16,
      zIndex: 20,
      gap: 6,
    },
    stateCardFront: {
      zIndex: 20,
    },
    heroHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      width: '100%',
      gap: 8,
      zIndex: 30,
    },
    heroHeaderRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexShrink: 0,
    },
    rangeAnchor: {
      position: 'relative',
      zIndex: 40,
    },
    rangeChipBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      height: 34,
      paddingHorizontal: 10,
      borderRadius: 11,
      backgroundColor: isDark ? '#202024' : '#F1F5FA',
      borderWidth: 1,
      borderColor: isDark ? '#343439' : '#DCE3F0',
    },
    rangeChipText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: t.text,
    },
    rangeMenu: {
      position: 'absolute',
      top: 40,
      right: 0,
      width: 148,
      padding: 6,
      borderRadius: 16,
      backgroundColor: isDark ? '#202023' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? '#3E3E43' : '#DCE3F0',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: isDark ? 0.5 : 0.14,
      shadowRadius: 18,
      elevation: 14,
      zIndex: 50,
      gap: 2,
    },
    rangeMenuItem: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 10,
    },
    rangeMenuItemActive: {
      backgroundColor: isDark ? '#38291F' : '#FFF4E6',
    },
    rangeMenuItemText: {
      fontSize: 14,
      fontWeight: '500',
      color: t.text,
    },
    rangeMenuItemTextActive: {
      fontWeight: '700',
      color: t.accentText,
    },
    periodTitleBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 36,
      flexShrink: 1,
      minWidth: 0,
    },
    periodTitleText: {
      fontSize: 15.5,
      fontWeight: '700',
      color: t.text,
      letterSpacing: -0.3,
    },
    stepperRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    stepperBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: t.stepperBg,
      borderWidth: 1,
      borderColor: t.stepperBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    btnDisabled: {
      opacity: 0.32,
    },
    heroLine: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      gap: 10,
      marginTop: 4,
    },
    heroLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    heroLabel: {
      fontSize: 12.5,
      fontWeight: '500',
      color: t.muted,
    },
    heroTotal: {
      fontSize: 34,
      fontWeight: '800',
      color: t.text,
      letterSpacing: -1.3,
      lineHeight: 40,
      includeFontPadding: false,
      fontVariant: ['tabular-nums'],
    },
    heroFraction: {
      fontSize: 27,
      fontWeight: '700',
      color: isDark ? '#D8D6DA' : '#475569',
      letterSpacing: -0.8,
    },
    compareCol: {
      alignItems: 'flex-end',
      gap: 5,
      paddingBottom: 4,
    },
    compareTag: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 20,
      backgroundColor: t.indigoSoft,
    },
    compareTagText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: t.indigoText,
      fontVariant: ['tabular-nums'],
    },
    compareSub: {
      fontSize: 11.5,
      color: t.muted,
    },
    coverageText: {
      fontSize: 12,
      color: t.muted,
      paddingBottom: 6,
    },
    traceWrap: {
      marginTop: 10,
    },
    plotBox: {
      height: 108,
      width: '100%',
      position: 'relative',
    },
    plotTapOverlay: {
      ...StyleSheet.absoluteFill,
      flexDirection: 'row',
    },
    axisRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 4,
      paddingHorizontal: 2,
    },
    axisLabel: {
      fontSize: 11,
      color: t.quiet,
      fontVariant: ['tabular-nums'],
    },
    legendBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 10,
      minHeight: 28,
    },
    legendKeyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexShrink: 1,
    },
    legendLineSolid: {
      width: 14,
      height: 3,
      borderRadius: 2,
    },
    legendLineDash: {
      width: 14,
      height: 0,
      borderTopWidth: 2,
      borderStyle: 'dashed',
    },
    legendKeyText: {
      fontSize: 11.5,
      color: t.muted,
    },
    legendCta: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 1,
      marginLeft: 'auto',
    },
    trackerBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 10,
      minHeight: 28,
      gap: 8,
    },
    trackerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      flexShrink: 1,
    },
    trackerReset: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
    },
    trackerResetText: {
      fontSize: 12,
      color: t.muted,
      fontWeight: '600',
    },
    accentLinkText: {
      fontSize: 13,
      fontWeight: '600',
      color: t.accentText,
    },
    incomeOnlyNote: {
      fontSize: 12.5,
      color: t.muted,
      marginTop: 6,
    },
    pairRow: {
      flexDirection: 'row',
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.border,
      marginTop: 10,
      paddingTop: 13,
    },
    pairBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingRight: 8,
    },
    pairRightDivider: {
      borderLeftWidth: StyleSheet.hairlineWidth,
      borderLeftColor: t.border,
      paddingLeft: 14,
      paddingRight: 0,
    },
    pairIcon: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pairLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 1,
    },
    pairLabel: {
      fontSize: 12,
      color: t.muted,
    },
    pairVal: {
      fontSize: 17,
      fontWeight: '700',
      color: t.text,
      letterSpacing: -0.4,
      fontVariant: ['tabular-nums'],
    },
    analysisWrap: {
      gap: 9,
    },
    analysisHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 4,
    },
    sectionTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    sectionTitle: {
      fontSize: 19,
      fontWeight: '700',
      color: t.text,
      letterSpacing: -0.4,
    },
    infoIconBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    findingsCard: {
      backgroundColor: t.cardBg,
      borderRadius: 23,
      borderWidth: 1,
      borderColor: t.border,
      paddingHorizontal: 17,
      overflow: 'hidden',
    },
    storyRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 12,
      paddingVertical: 16,
    },
    storyIconBox: {
      width: 38,
      height: 38,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 1,
    },
    storyCol: {
      flex: 1,
      minWidth: 0,
      gap: 4,
    },
    storyTitle: {
      fontSize: 15.5,
      fontWeight: '700',
      color: t.text,
      letterSpacing: -0.25,
      lineHeight: 21,
    },
    storyDetail: {
      fontSize: 13.5,
      lineHeight: 20,
      color: t.muted,
    },
    storyFootRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      marginTop: 4,
    },
    seeMoreFooter: {
      alignItems: 'center',
      paddingVertical: 13,
    },
    rowDivider: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.hairline,
    },
    cardHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    segmentWrap: {
      flexDirection: 'row',
      backgroundColor: t.segTrack,
      borderRadius: 12,
      padding: 3,
      gap: 2,
    },
    segIconBtn: {
      width: 38,
      height: 31,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
    },
    segTextBtn: {
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
    },
    segBtnActive: {
      backgroundColor: t.segActive,
      ...(isDark
        ? {}
        : {
            borderWidth: 1,
            borderColor: 'rgba(3,29,68,0.06)',
            shadowColor: '#031D44',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.08,
            shadowRadius: 2,
            elevation: 1,
          }),
    },
    segText: {
      fontSize: 12.5,
      fontWeight: '500',
      color: t.segText,
    },
    segTextActive: {
      color: t.segTextActive,
      fontWeight: '700',
    },
    statsStrip: {
      flexDirection: 'row',
      marginTop: 2,
      marginBottom: 8,
    },
    statCol: {
      flex: 1,
      gap: 4,
    },
    statDivider: {
      borderLeftWidth: StyleSheet.hairlineWidth,
      borderLeftColor: t.border,
      paddingLeft: 16,
    },
    statLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
    },
    statLabel: {
      fontSize: 12.5,
      color: t.muted,
    },
    statVal: {
      fontSize: 19,
      fontWeight: '700',
      color: t.text,
      letterSpacing: -0.4,
      fontVariant: ['tabular-nums'],
    },
    statMuted: {
      color: t.quiet,
      fontWeight: '500',
    },
    calRow: {
      flexDirection: 'row',
      gap: 6,
    },
    calWeekday: {
      flex: 1,
      textAlign: 'center',
      fontSize: 11.5,
      fontWeight: '600',
      color: t.quiet,
      paddingBottom: 6,
    },
    calCellSpacer: {
      flex: 1,
      aspectRatio: 1,
    },
    calCell: {
      flex: 1,
      aspectRatio: 1,
      borderRadius: 10,
      borderWidth: 2,
      borderColor: 'transparent',
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    calCellFuture: {
      borderWidth: 1,
      borderColor: t.heatDisabledBorder,
      opacity: 0.42,
    },
    calCellSelected: {
      borderWidth: 2,
      borderColor: t.heatOutline,
    },
    calCellText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: t.text,
      fontVariant: ['tabular-nums'],
    },
    calRefundDot: {
      position: 'absolute',
      top: 3,
      right: 3,
      width: 7,
      height: 7,
      borderRadius: 3.5,
      borderWidth: 1.5,
      backgroundColor: t.green,
    },
    scaleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginTop: 12,
    },
    scaleLabel: {
      fontSize: 11.5,
      color: t.muted,
    },
    scaleSwatch: {
      width: 12,
      height: 12,
      borderRadius: 3,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: isDark ? 'rgba(255,255,255,0.08)' : '#CBD5E1',
    },
    scaleRefundKey: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginLeft: 'auto',
    },
    scaleRefundDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
    },
    stemChart: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 2.5,
      marginTop: 10,
      marginBottom: 4,
    },
    stemCol: {
      flex: 1,
      minWidth: 0,
      alignItems: 'center',
      gap: 6,
    },
    stemTrack: {
      width: '100%',
      height: 108,
      backgroundColor: t.barTrack,
      borderRadius: 5,
      justifyContent: 'flex-end',
      overflow: 'hidden',
    },
    stemFill: {
      width: '100%',
      borderRadius: 4,
    },
    stemLabel: {
      fontSize: 10,
      color: t.muted,
      minHeight: 14,
      fontVariant: ['tabular-nums'],
    },
    peakBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingTop: 6,
    },
    chartCtrl: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.border,
      marginTop: 8,
      paddingTop: 12,
    },
    ctrlStepBtn: {
      width: 38,
      height: 38,
      borderRadius: 12,
      backgroundColor: isDark ? '#232327' : '#EEF2F7',
      alignItems: 'center',
      justifyContent: 'center',
    },
    ctrlInspectBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 6,
      paddingHorizontal: 6,
    },
    ctrlTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: t.text,
      fontVariant: ['tabular-nums'],
    },
    ctrlSub: {
      fontSize: 12,
      color: t.muted,
    },
    basisLabel: {
      fontSize: 12.5,
      fontWeight: '600',
      color: t.muted,
    },
    metaLine: {
      fontSize: 12.5,
      color: t.muted,
    },
    metaBetween: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    metaTotal: {
      fontSize: 13.5,
      fontWeight: '700',
      color: t.text,
      fontVariant: ['tabular-nums'],
    },
    ringWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 18,
      marginVertical: 10,
    },
    donutWrap: {
      width: 142,
      height: 142,
      alignItems: 'center',
      justifyContent: 'center',
    },
    donutCenter: {
      position: 'absolute',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 16,
    },
    donutAmt: {
      fontSize: 16.5,
      fontWeight: '800',
      color: t.text,
      letterSpacing: -0.5,
      fontVariant: ['tabular-nums'],
    },
    donutSub: {
      fontSize: 11.5,
      color: t.muted,
      marginTop: 1,
    },
    topCatSpotlight: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    topCatEyebrow: {
      fontSize: 12,
      color: t.muted,
    },
    topCatShare: {
      fontSize: 28,
      fontWeight: '800',
      letterSpacing: -0.8,
      fontVariant: ['tabular-nums'],
    },
    topCatName: {
      fontSize: 15.5,
      fontWeight: '700',
      color: t.text,
      marginBottom: 4,
    },
    legendCtaLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 1,
    },
    blockNote: {
      fontSize: 13.5,
      color: t.muted,
      lineHeight: 19,
      marginVertical: 6,
    },
    rowsList: {
      marginTop: 2,
    },
    legendRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 12,
    },
    accountRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11,
      paddingVertical: 12,
    },
    rowIconBox: {
      width: 36,
      height: 36,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowTitle: {
      flex: 1,
      fontSize: 14.5,
      fontWeight: '600',
      color: t.text,
    },
    accSub: {
      fontSize: 12,
      color: t.muted,
    },
    rowAmount: {
      fontSize: 14.5,
      fontWeight: '700',
      color: t.text,
      fontVariant: ['tabular-nums'],
    },
    rowShare: {
      width: 44,
      textAlign: 'right',
      fontSize: 12.5,
      color: t.muted,
      fontVariant: ['tabular-nums'],
    },
    inlineAction: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
    },
    chipsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 7,
      marginVertical: 2,
    },
    chip: {
      paddingHorizontal: 15,
      paddingVertical: 7,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: t.chipBorder,
    },
    chipActive: {
      backgroundColor: t.chipActiveBg,
      borderColor: t.chipActiveBg,
    },
    chipText: {
      fontSize: 13,
      fontWeight: '500',
      color: t.chipText,
    },
    chipTextActive: {
      color: t.chipActiveText,
      fontWeight: '700',
    },
    allocSection: {
      gap: 6,
      marginTop: 2,
      marginBottom: 4,
    },
    allocationBar: {
      flexDirection: 'row',
      height: 7,
      borderRadius: 6,
      gap: 3,
      overflow: 'hidden',
    },
    allocSeg: {
      height: '100%',
      borderRadius: 2,
    },
    emptyCardLine: {
      fontSize: 13.5,
      color: t.muted,
      textAlign: 'center',
      paddingVertical: 18,
    },
    stateCard: {
      backgroundColor: t.cardBg,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: t.border,
      padding: 24,
      alignItems: 'center',
      gap: 10,
    },
    stateTitle: {
      fontSize: 16.5,
      fontWeight: '700',
      color: t.text,
      textAlign: 'center',
    },
    stateSub: {
      fontSize: 13.5,
      lineHeight: 19,
      color: t.muted,
      textAlign: 'center',
    },
    emptyActionsRow: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 6,
    },
    primaryBtn: {
      paddingHorizontal: 20,
      paddingVertical: 11,
      borderRadius: 999,
      backgroundColor: t.chipActiveBg,
    },
    primaryBtnText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: t.accentOnBg,
    },
    secondaryBtn: {
      paddingHorizontal: 18,
      paddingVertical: 11,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: t.border,
    },
    secondaryBtnText: {
      fontSize: 13.5,
      fontWeight: '600',
      color: t.text,
    },
  });
