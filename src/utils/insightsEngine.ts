import { AnalyticsChartsData, AnalyticsSummaryData } from '../api/types';

export interface SmartInsightSignal {
  id: string;
  tone: 'positive' | 'warning' | 'danger' | 'info';
  title: string;
  detail: string;
  metric?: string;
}

export interface SmartInsightsReport {
  hasData: boolean;
  /** Composite 0–100 financial health score (savings rate + burn pace + diversification). */
  healthScore: number;
  healthLabel: 'Excellent' | 'Healthy' | 'Watch' | 'Critical' | 'Tracking';
  /** Linear burn-rate projection for the full selected period. */
  projectedSpend: number;
  projectedSavings: number;
  dailyMean: number;
  dailyStdDev: number;
  volatilityLabel: 'Steady' | 'Moderate' | 'Spiky';
  /** Herfindahl-Hirschman concentration index normalized 0–100. */
  concentrationIndex: number;
  concentrationLabel: 'Balanced' | 'Focused' | 'Concentrated';
  /** Number of top categories that make up >= 80% of spending (Pareto). */
  paretoCount: number;
  topCategory: { category: string; percentage: number; amount: number } | null;
  spikePoint: { label: string; amount: number; ratio: number } | null;
  signals: SmartInsightSignal[];
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

function stdDev(values: number[], avg: number): number {
  if (values.length < 2) return 0;
  const variance =
    values.reduce((acc, v) => acc + Math.pow(v - avg, 2), 0) / values.length;
  return Math.sqrt(variance);
}

export function computeSmartInsights(params: {
  summary: AnalyticsSummaryData | null;
  charts: AnalyticsChartsData | null;
  timeRange: 'week' | 'month' | 'year';
  daysInPeriod: number;
}): SmartInsightsReport {
  const { summary, charts, timeRange, daysInPeriod } = params;
  const income = summary?.income ?? 0;
  const netSpending = summary?.netSpending ?? 0;
  const refunds = summary?.refunds ?? 0;
  const categories = charts?.categoryBreakdown ?? [];
  const series = charts?.spendingTrend ?? [];

  if (income <= 0 && netSpending <= 0 && categories.length === 0) {
    return {
      hasData: false,
      healthScore: 0,
      healthLabel: 'Tracking',
      projectedSpend: 0,
      projectedSavings: 0,
      dailyMean: 0,
      dailyStdDev: 0,
      volatilityLabel: 'Steady',
      concentrationIndex: 0,
      concentrationLabel: 'Balanced',
      paretoCount: 0,
      topCategory: null,
      spikePoint: null,
      signals: [
        {
          id: 'empty',
          tone: 'info',
          title: 'Add a few transactions to unlock forecasts',
          detail:
            'Once you record income and expenses, Artha calculates your burn rate, spending spikes, diversification, and savings score.',
        },
      ],
    };
  }

  // 1. Linear burn-rate forecast across the full period window
  const fullWindowDays =
    timeRange === 'week' ? 7 : timeRange === 'month' ? 30 : 365;
  const elapsedDays = Math.max(1, daysInPeriod);
  const dailyMean = netSpending / elapsedDays;
  const projectedSpend = Math.round(dailyMean * Math.max(elapsedDays, fullWindowDays));
  const projectedSavings = Math.round(income - projectedSpend);

  // 2. Daily/bucket volatility & z-score spike detection (mu + 1.5 * sigma)
  const amounts = series.map((p) => p.amount).filter((v) => v > 0);
  const bucketMean = mean(amounts);
  const bucketStd = stdDev(amounts, bucketMean);
  const cv = bucketMean > 0 ? bucketStd / bucketMean : 0;
  const volatilityLabel: SmartInsightsReport['volatilityLabel'] =
    cv < 0.45 ? 'Steady' : cv < 0.9 ? 'Moderate' : 'Spiky';

  let spikePoint: SmartInsightsReport['spikePoint'] = null;
  if (amounts.length >= 3 && bucketStd > 0) {
    const threshold = bucketMean + 1.5 * bucketStd;
    const peak = series.reduce(
      (best, cur) => (cur.amount > best.amount ? cur : best),
      series[0],
    );
    if (peak && peak.amount > threshold && bucketMean > 0) {
      spikePoint = {
        label: peak.label,
        amount: peak.amount,
        ratio: Math.round((peak.amount / bucketMean) * 10) / 10,
      };
    }
  }

  // 3. Category Concentration (Herfindahl-Hirschman Index, normalized 0–100)
  const totalCat = categories.reduce((sum, c) => sum + Math.max(0, c.amount), 0);
  const sortedCats = [...categories]
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  let hhi = 0;
  if (totalCat > 0) {
    hhi = sortedCats.reduce((sum, c) => {
      const share = c.amount / totalCat;
      return sum + share * share;
    }, 0);
  }
  const concentrationIndex = Math.round(hhi * 100);
  const concentrationLabel: SmartInsightsReport['concentrationLabel'] =
    concentrationIndex >= 45
      ? 'Concentrated'
      : concentrationIndex >= 25
        ? 'Focused'
        : 'Balanced';

  // 4. Pareto (80/20) top categories driving >= 80% of spending
  let cum = 0;
  let paretoCount = 0;
  for (const c of sortedCats) {
    cum += totalCat > 0 ? c.amount / totalCat : 0;
    paretoCount += 1;
    if (cum >= 0.8) break;
  }

  const topCategory = sortedCats[0]
    ? {
        category: sortedCats[0].category,
        percentage:
          totalCat > 0
            ? Math.round((sortedCats[0].amount / totalCat) * 100)
            : sortedCats[0].percentage,
        amount: sortedCats[0].amount,
      }
    : null;

  // 5. Weighted Financial Health Score (0–100)
  let score = 0;
  if (income > 0) {
    const savingsRate = (income - netSpending) / income;
    // Savings rate component (45 pts): 20%+ savings = full 45 pts
    score += Math.max(0, Math.min(45, (savingsRate / 0.2) * 45));
    // Burn pace component (30 pts): projected spend <= income earns 30 pts
    const paceRatio = projectedSpend / income;
    score +=
      paceRatio <= 0.85
        ? 30
        : paceRatio <= 1
          ? 22
          : Math.max(0, 22 - (paceRatio - 1) * 44);
  } else {
    // No income logged yet — base partial score on diversification only
    score += 35;
  }
  // Diversification component (25 pts): balanced spending earns more
  score += Math.max(0, Math.min(25, ((100 - concentrationIndex) / 75) * 25));

  const healthScore = Math.round(Math.max(0, Math.min(100, score)));
  const healthLabel: SmartInsightsReport['healthLabel'] =
    healthScore >= 80
      ? 'Excellent'
      : healthScore >= 60
        ? 'Healthy'
        : healthScore >= 40
          ? 'Watch'
          : 'Critical';

  // 6. Actionable plain-English signals
  const signals: SmartInsightSignal[] = [];

  if (income > 0) {
    if (projectedSavings >= 0) {
      signals.push({
        id: 'forecast-pos',
        tone: 'positive',
        title: `Projected surplus: ₹${projectedSavings.toLocaleString('en-IN')}`,
        detail: `At ₹${Math.round(dailyMean).toLocaleString('en-IN')}/day, you are on track to finish this ${timeRange} spending ₹${projectedSpend.toLocaleString('en-IN')}.`,
        metric: `${Math.round(((income - projectedSpend) / income) * 100)}% left`,
      });
    } else {
      signals.push({
        id: 'forecast-neg',
        tone: 'danger',
        title: `Burn-rate warning: ₹${Math.abs(projectedSavings).toLocaleString('en-IN')} over`,
        detail: `Current pace projects ₹${projectedSpend.toLocaleString('en-IN')} vs ₹${income.toLocaleString('en-IN')} income. Try capping daily spend to ₹${Math.round(income / Math.max(elapsedDays, fullWindowDays)).toLocaleString('en-IN')}/day.`,
        metric: 'Over pace',
      });
    }
  }

  if (spikePoint) {
    let readableLabel = spikePoint.label;
    if (/^\d{4}-\d{2}-\d{2}$/.test(spikePoint.label)) {
      const parsed = new Date(`${spikePoint.label}T00:00:00`);
      if (!Number.isNaN(parsed.getTime())) {
        readableLabel = parsed.toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
        });
      }
    }
    signals.push({
      id: 'spike',
      tone: 'warning',
      title: `Spending spike on ${readableLabel}`,
      detail: `Spent ₹${Math.round(spikePoint.amount).toLocaleString('en-IN')} — ${spikePoint.ratio}× higher than your typical ₹${Math.round(bucketMean).toLocaleString('en-IN')} average.`,
        metric: `${spikePoint.ratio}× avg`,
    });
  }

  if (topCategory && sortedCats.length >= 2) {
    signals.push({
      id: 'pareto',
      tone: topCategory.percentage >= 50 ? 'warning' : 'info',
      title:
        topCategory.percentage >= 50
          ? `${topCategory.category} dominates ${topCategory.percentage}% of spend`
          : `${paretoCount} ${paretoCount === 1 ? 'category drives' : 'categories drive'} 80% of spend`,
      detail: `Top category is ${topCategory.category} (₹${Math.round(topCategory.amount).toLocaleString('en-IN')}). Diversification score: ${100 - concentrationIndex}/100 (${concentrationLabel}).`,
      metric: `${topCategory.percentage}%`,
    });
  }

  if (refunds > 0) {
    signals.push({
      id: 'refunds',
      tone: 'positive',
      title: `₹${Math.round(refunds).toLocaleString('en-IN')} recovered via refunds`,
      detail: 'Refunds are already netted out of your spending total for accurate analysis.',
    });
  }

  return {
    hasData: true,
    healthScore,
    healthLabel,
    projectedSpend,
    projectedSavings,
    dailyMean: Math.round(dailyMean),
    dailyStdDev: Math.round(bucketStd),
    volatilityLabel,
    concentrationIndex,
    concentrationLabel,
    paretoCount,
    topCategory,
    spikePoint,
    signals,
  };
}
