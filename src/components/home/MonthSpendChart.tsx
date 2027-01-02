import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { getSurfaces } from '../../theme/surfaces';
import { formatCompactINR, formatINR } from '../../utils/rupees';
import { axisSteps } from './monthSpendDays';

const HEIGHT = 172;
const TOP = 10;
const BOTTOM = HEIGHT - 8;
/** Room for the amounts on the left, and for the dot on the right. */
const LEFT = 46;
const RIGHT = 10;
const TIP_WIDTH = 178;

interface MonthSpendChartProps {
  monthLabel: string;
  daysInMonth: number;
  /** Running total for each day so far this month. */
  current: number[];
  /** Running total for each day of last month; empty when nothing was spent. */
  previous: number[];
  isDark: boolean;
}

/** This month's running total next to last month's. Tap a day to compare the two. */
export const MonthSpendChart: React.FC<MonthSpendChartProps> = ({
  monthLabel,
  daysInMonth,
  current,
  previous,
  isDark,
}) => {
  const s = getSurfaces(isDark);
  const [width, setWidth] = useState(322);
  const [pickedDay, setPickedDay] = useState<number | null>(null);

  const today = current.length;
  const last = previous.slice(0, daysInMonth);
  const steps = axisSteps(Math.max(0, ...current, ...last));
  const top = steps[steps.length - 1];
  const dayWidth = (width - LEFT - RIGHT) / (daysInMonth - 1);
  const x = (day: number) => LEFT + (day - 1) * dayWidth;
  const y = (amount: number) => BOTTOM - (Math.max(0, amount) / top) * (BOTTOM - TOP);
  const lineOf = (totals: number[]) =>
    totals.map((total, i) => `${i === 0 ? 'M' : 'L'}${x(i + 1).toFixed(1)} ${y(total).toFixed(1)}`).join('');

  const currentLine = lineOf(current);
  const shownDay = pickedDay !== null && pickedDay <= today ? pickedDay : today;
  const shownTotal = current[shownDay - 1] ?? 0;

  const pickedCurrent = pickedDay !== null ? current[pickedDay - 1] : undefined;
  const pickedLast = pickedDay !== null && last.length > 0 ? last[Math.min(pickedDay, last.length) - 1] : undefined;
  const change =
    pickedCurrent !== undefined && pickedLast !== undefined && pickedLast > 0
      ? Math.round(((pickedCurrent - pickedLast) / pickedLast) * 100)
      : null;
  const money = (amount: number) => `${Math.round(amount) < 0 ? '−' : ''}₹${formatINR(amount)}`;

  return (
    <View style={styles.wrapper}>
      <View style={styles.plot} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width) || 322)}>
        <Svg width={width} height={HEIGHT} pointerEvents="none">
          <Defs>
            <LinearGradient id="monthArea" gradientUnits="userSpaceOnUse" x1={0} y1={y(shownTotal)} x2={0} y2={BOTTOM}>
              <Stop offset="0" stopColor={s.green} stopOpacity={0.26} />
              <Stop offset="1" stopColor={s.green} stopOpacity={0.02} />
            </LinearGradient>
            <LinearGradient id="lastMonthLine" gradientUnits="userSpaceOnUse" x1={LEFT} y1={0} x2={LEFT + 50} y2={0}>
              <Stop offset="0" stopColor={s.muted} stopOpacity={0.15} />
              <Stop offset="1" stopColor={s.muted} stopOpacity={0.75} />
            </LinearGradient>
          </Defs>
          {steps.map((amount) => (
            <Line
              key={amount}
              x1={LEFT}
              y1={y(amount)}
              x2={width - RIGHT}
              y2={y(amount)}
              stroke={s.muted}
              strokeOpacity={0.28}
              strokeWidth={1}
              strokeDasharray="3 4"
            />
          ))}
          {last.length > 1 ? (
            <Path d={lineOf(last)} fill="none" stroke="url(#lastMonthLine)" strokeWidth={2.4} strokeLinejoin="round" />
          ) : null}
          {today > 1 ? (
            <>
              <Path d={`${currentLine}L${x(today)} ${BOTTOM}L${x(1)} ${BOTTOM}Z`} fill="url(#monthArea)" />
              <Path
                d={currentLine}
                fill="none"
                stroke={s.green}
                strokeWidth={2.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          ) : null}
          {pickedDay !== null ? (
            <Line
              x1={x(pickedDay)}
              y1={TOP}
              x2={x(pickedDay)}
              y2={BOTTOM}
              stroke={s.muted}
              strokeOpacity={0.5}
              strokeWidth={1}
            />
          ) : null}
          {pickedDay !== null && pickedLast !== undefined ? (
            <Circle cx={x(pickedDay)} cy={y(pickedLast)} r={4} fill={s.muted} />
          ) : null}
          <Circle cx={x(shownDay)} cy={y(shownTotal)} r={10} fill={s.green} fillOpacity={0.24} />
          <Circle cx={x(shownDay)} cy={y(shownTotal)} r={5} fill={s.green} />
        </Svg>

        {steps.map((amount) => (
          <Text key={amount} style={[styles.amountLabel, { top: y(amount) - 8, color: s.muted }]} numberOfLines={1}>
            {formatCompactINR(amount)}
          </Text>
        ))}

        {/* One tap area per day. Tapping the same day again closes the details. */}
        {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => (
          <TouchableOpacity
            key={day}
            style={[styles.tapArea, { left: x(day) - dayWidth / 2, width: dayWidth }]}
            activeOpacity={1}
            disabled={day > today && last.length === 0}
            onPress={() => setPickedDay((prev) => (prev === day ? null : day))}
            accessibilityRole="button"
            accessibilityState={{ selected: day === pickedDay }}
            accessibilityLabel={[
              `${day} ${monthLabel}`,
              day <= today ? `this month ${money(current[day - 1])}` : '',
              last.length > 0 ? `last month ${money(last[Math.min(day, last.length) - 1])}` : '',
            ]
              .filter(Boolean)
              .join(', ')}
          />
        ))}

        {pickedDay !== null ? (
          <View
            pointerEvents="none"
            style={[
              styles.tip,
              {
                // Beside the picked day, on whichever side has room
                left:
                  x(pickedDay) + 14 + TIP_WIDTH <= width ? x(pickedDay) + 14 : Math.max(0, x(pickedDay) - 14 - TIP_WIDTH),
                backgroundColor: s.panel,
                borderColor: s.track,
              },
            ]}
          >
            <Text style={[styles.tipDay, { color: s.muted, borderBottomColor: s.track }]}>
              By day {pickedDay}
              {change !== null ? (
                <Text style={{ color: change > 0 ? s.coral : s.green }}>
                  {'  '}
                  {change === 0 ? 'same as last month' : `${Math.abs(change)}% ${change > 0 ? 'more' : 'less'}`}
                </Text>
              ) : null}
            </Text>
            {pickedCurrent !== undefined ? (
              <TipRow color={s.green} label="This month" value={money(pickedCurrent)} ink={s.ink} />
            ) : null}
            {pickedLast !== undefined ? (
              <TipRow color={s.muted} label="Last month" value={money(pickedLast)} ink={s.ink} />
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={styles.axis}>
        {[1, 5, 9, 13, 17, 21, 25, 29]
          .filter((day) => day <= daysInMonth)
          .map((day) => (
            <Text key={day} style={[styles.dayLabel, { left: x(day) - 14, color: s.muted }]}>
              {day}
            </Text>
          ))}
      </View>

      <View style={styles.legend}>
        <View style={[styles.swatch, { backgroundColor: s.green }]} />
        <Text style={[styles.legendText, { color: s.muted }]}>This month</Text>
        {last.length > 0 ? (
          <>
            <View style={[styles.swatch, styles.secondSwatch, { backgroundColor: s.muted }]} />
            <Text style={[styles.legendText, { color: s.muted }]}>Last month</Text>
          </>
        ) : null}
      </View>
    </View>
  );
};

const TipRow: React.FC<{ color: string; label: string; value: string; ink: string }> = ({
  color,
  label,
  value,
  ink,
}) => (
  <View style={styles.tipRow}>
    <View style={[styles.swatch, { backgroundColor: color }]} />
    <Text style={[styles.tipLabel, { color: ink }]}>{label}</Text>
    <Text style={[styles.tipValue, { color: ink }]}>{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  wrapper: { marginTop: 18 },
  plot: { height: HEIGHT },
  amountLabel: { position: 'absolute', left: 0, width: LEFT - 8, fontSize: 12, lineHeight: 16, fontWeight: '500' },
  tapArea: { position: 'absolute', top: 0, bottom: 0 },
  axis: { height: 18, marginTop: 4 },
  dayLabel: { position: 'absolute', width: 28, textAlign: 'center', fontSize: 12, fontWeight: '500' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, marginLeft: LEFT },
  legendText: { fontSize: 12.5, fontWeight: '500' },
  swatch: { width: 14, height: 3, borderRadius: 2 },
  secondSwatch: { marginLeft: 12 },
  tip: {
    position: 'absolute',
    top: 4,
    width: TIP_WIDTH,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 14,
    elevation: 6,
  },
  tipDay: { fontSize: 13, fontWeight: '600', paddingBottom: 8, marginBottom: 4, borderBottomWidth: 1 },
  tipRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 25 },
  tipLabel: { flex: 1, fontSize: 13.5, fontWeight: '500' },
  tipValue: { fontSize: 13.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
