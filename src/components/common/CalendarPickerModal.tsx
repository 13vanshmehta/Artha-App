import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  Easing,
  LayoutChangeEvent,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Modal } from './Modal';
import { useTheme } from '../../context/ThemeContext';
import { getSurfaces } from '../../theme/surfaces';
import { isSameLocalDay, startOfLocalDay } from '../../utils/date';
import { AppIcon } from '../icons/AppIcon';

export type CalendarRangeMode = 'all' | 'day' | 'week' | 'month' | 'year';

interface CalendarPickerModalProps {
  visible: boolean;
  selectedDate: Date;
  minDate: Date;
  maxDate: Date;
  onSelectDate: (date: Date) => void;
  onClose: () => void;
  /** Optional range mode controls (used by HistoryScreen bottom navbar capsule). */
  rangeMode?: CalendarRangeMode;
  onRangeModeChange?: (mode: CalendarRangeMode) => void;
  /** Which range modes to offer. */
  modes?: CalendarRangeMode[];
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
const RANGE_MODES: Array<{ key: CalendarRangeMode; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'year', label: 'Year' },
];
const DEFAULT_MODES: CalendarRangeMode[] = ['all', 'day', 'week', 'month'];

/** Monday–Sunday week start (matches Insights & History week ranges). */
const startOfIsoWeek = (d: Date) => {
  const dayOfWeek = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - dayOfWeek);
};
const endOfIsoWeek = (d: Date) => {
  const s = startOfIsoWeek(d);
  return new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6);
};

/** Horizontal travel (px) or flick speed (px/ms) that commits a month change. */
const SWIPE_DISTANCE = 48;
const SWIPE_VELOCITY = 0.35;
/** How far the grid follows the finger past the first/last allowed month. */
const EDGE_RESISTANCE = 0.22;

/** Months since year 0, so prev/next is just ±1. */
const monthIndexOf = (d: Date) => d.getFullYear() * 12 + d.getMonth();

export const CalendarPickerModal: React.FC<CalendarPickerModalProps> = ({
  visible,
  selectedDate,
  minDate,
  maxDate,
  onSelectDate,
  onClose,
  rangeMode,
  onRangeModeChange,
  modes = DEFAULT_MODES,
}) => {
  const { isDark } = useTheme();
  const surfaces = getSurfaces(isDark);
  const styles = useMemo(() => createStyles(isDark), [isDark]);
  const hasRangeModes = Boolean(onRangeModeChange);
  const [draftMode, setDraftMode] = useState<CalendarRangeMode>(rangeMode ?? 'day');

  const normalizedMin = useMemo(() => startOfLocalDay(minDate), [minDate]);
  const normalizedMax = useMemo(() => startOfLocalDay(maxDate), [maxDate]);
  const normalizedSelected = useMemo(
    () => startOfLocalDay(selectedDate),
    [selectedDate],
  );

  const selectedWeekStart = useMemo(
    () => startOfIsoWeek(normalizedSelected).getTime(),
    [normalizedSelected],
  );
  const selectedWeekEnd = useMemo(
    () => endOfIsoWeek(normalizedSelected).getTime(),
    [normalizedSelected],
  );

  const [displayIndex, setDisplayIndex] = useState(() =>
    monthIndexOf(normalizedSelected),
  );
  const displayYear = Math.floor(displayIndex / 12);
  const displayMonth = displayIndex % 12;

  const minIndex = monthIndexOf(normalizedMin);
  const maxIndex = monthIndexOf(normalizedMax);
  const canGoPrevMonth = displayIndex > minIndex;
  const canGoNextMonth = displayIndex < maxIndex;
  const canGoPrevYear = displayYear > normalizedMin.getFullYear();
  const canGoNextYear = displayYear < normalizedMax.getFullYear();

  // --- Swipe / slide animation -------------------------------------------
  const slideX = useRef(new Animated.Value(0)).current;
  const gridWidthRef = useRef(320);
  const animatingRef = useRef(false);
  /** Direction of a month change waiting to slide in after re-render. */
  const enteringFromRef = useRef<0 | 1 | -1>(0);

  useEffect(() => {
    if (visible) {
      slideX.setValue(0);
      animatingRef.current = false;
      enteringFromRef.current = 0;
      setDisplayIndex(monthIndexOf(normalizedSelected));
      setDraftMode(rangeMode ?? 'day');
    }
  }, [visible, normalizedSelected, rangeMode, slideX]);

  /** Slide the current month out, switch, then slide the new one in. */
  const goToMonth = (delta: 1 | -1) => {
    if (animatingRef.current) return;
    const allowed = delta < 0 ? canGoPrevMonth : canGoNextMonth;
    if (!allowed) {
      Animated.spring(slideX, {
        toValue: 0,
        useNativeDriver: true,
        bounciness: 6,
      }).start();
      return;
    }
    animatingRef.current = true;
    Animated.timing(slideX, {
      toValue: -delta * gridWidthRef.current,
      duration: 150,
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start(() => {
      enteringFromRef.current = delta;
      setDisplayIndex(i => i + delta);
    });
  };

  // Runs before paint, so the new month never flashes in the old position.
  useLayoutEffect(() => {
    const delta = enteringFromRef.current;
    if (delta === 0) return;
    enteringFromRef.current = 0;
    slideX.setValue(delta * gridWidthRef.current);
    Animated.timing(slideX, {
      toValue: 0,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      animatingRef.current = false;
    });
  }, [displayIndex, slideX]);

  // The responder is created once; it reads the latest values through refs.
  const goToMonthRef = useRef(goToMonth);
  goToMonthRef.current = goToMonth;
  const edgesRef = useRef({ prev: canGoPrevMonth, next: canGoNextMonth });
  edgesRef.current = { prev: canGoPrevMonth, next: canGoNextMonth };

  const panResponder = useRef(
    PanResponder.create({
      // Only claim clearly horizontal drags, so taps and vertical scrolls on
      // the day cells keep working.
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onMoveShouldSetPanResponderCapture: (_, g) =>
        Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderGrant: () => {
        slideX.stopAnimation();
      },
      onPanResponderMove: (_, g) => {
        if (animatingRef.current) return;
        const blocked =
          (g.dx > 0 && !edgesRef.current.prev) ||
          (g.dx < 0 && !edgesRef.current.next);
        slideX.setValue(blocked ? g.dx * EDGE_RESISTANCE : g.dx);
      },
      onPanResponderRelease: (_, g) => {
        if (animatingRef.current) return;
        if (g.dx <= -SWIPE_DISTANCE || g.vx <= -SWIPE_VELOCITY) {
          goToMonthRef.current(1);
        } else if (g.dx >= SWIPE_DISTANCE || g.vx >= SWIPE_VELOCITY) {
          goToMonthRef.current(-1);
        } else {
          Animated.spring(slideX, {
            toValue: 0,
            useNativeDriver: true,
            bounciness: 6,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(slideX, { toValue: 0, useNativeDriver: true }).start();
      },
    }),
  ).current;

  const onGridLayout = (e: LayoutChangeEvent) => {
    gridWidthRef.current = e.nativeEvent.layout.width || gridWidthRef.current;
  };

  const handlePrevMonth = () => goToMonth(-1);
  const handleNextMonth = () => goToMonth(1);

  const slideOpacity = slideX.interpolate({
    inputRange: [-320, 0, 320],
    outputRange: [0.2, 1, 0.2],
    extrapolate: 'clamp',
  });

  const monthLabel = useMemo(() => {
    const d = new Date(displayYear, displayMonth, 1);
    return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  }, [displayYear, displayMonth]);

  const calendarCells = useMemo(() => {
    const firstDayOfWeek = new Date(displayYear, displayMonth, 1).getDay();
    const daysInMonth = new Date(displayYear, displayMonth + 1, 0).getDate();
    const cells: Array<Date | null> = [];

    for (let i = 0; i < firstDayOfWeek; i++) {
      cells.push(null);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      cells.push(new Date(displayYear, displayMonth, day));
    }
    while (cells.length % 7 !== 0) {
      cells.push(null);
    }
    return cells;
  }, [displayYear, displayMonth]);

  const joinedLabel = useMemo(() => {
    return normalizedMin.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }, [normalizedMin]);

  const isSelectedToday = isSameLocalDay(normalizedSelected, normalizedMax);
  const isMonthMode = hasRangeModes && draftMode === 'month';
  const isYearMode = hasRangeModes && draftMode === 'year';
  const years = Array.from(
    { length: normalizedMax.getFullYear() - normalizedMin.getFullYear() + 1 },
    (_, i) => normalizedMax.getFullYear() - i,
  );
  const isWeekMode = hasRangeModes && draftMode === 'week';

  const commitDate = (date: Date, mode: CalendarRangeMode) => {
    if (hasRangeModes) {
      onRangeModeChange?.(mode === 'all' ? 'day' : mode);
    }
    onSelectDate(date);
    onClose();
  };

  const handleModePress = (next: CalendarRangeMode) => {
    setDraftMode(next);
    onRangeModeChange?.(next);
    if (next === 'all') {
      onClose();
    }
  };

  const handlePrevHeader = () => {
    if (isMonthMode) {
      if (!canGoPrevYear) return;
      setDisplayIndex((displayYear - 1) * 12 + displayMonth);
      return;
    }
    handlePrevMonth();
  };

  const handleNextHeader = () => {
    if (isMonthMode) {
      if (!canGoNextYear) return;
      setDisplayIndex((displayYear + 1) * 12 + displayMonth);
      return;
    }
    handleNextMonth();
  };

  const shortcutLabel = isYearMode
    ? 'This Year'
    : isMonthMode
    ? 'This Month'
    : isWeekMode
    ? 'This Week'
    : 'Today';
  const showShortcut = isYearMode
    ? normalizedSelected.getFullYear() !== normalizedMax.getFullYear()
    : isMonthMode
    ? normalizedSelected.getFullYear() !== normalizedMax.getFullYear() ||
      normalizedSelected.getMonth() !== normalizedMax.getMonth() ||
      (hasRangeModes && rangeMode !== 'month')
    : isWeekMode
    ? !(
        normalizedMax.getTime() >= selectedWeekStart &&
        normalizedMax.getTime() <= selectedWeekEnd
      ) || (hasRangeModes && rangeMode !== 'week')
    : !isSelectedToday || (hasRangeModes && rangeMode !== 'day');

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={e => e.stopPropagation()}>
          {/* Optional Range Mode Switcher  */}
          {hasRangeModes && (
            <View style={styles.modeTrack}>
              {RANGE_MODES.filter((opt) => modes.includes(opt.key)).map((opt) => {
                const active = draftMode === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    delayPressIn={0}
                    activeOpacity={0.8}
                    onPress={() => handleModePress(opt.key)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[styles.modeBtn, active && styles.modeBtnActive]}
                  >
                    <Text style={[styles.modeText, active && styles.modeTextActive]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* Month / Year Navigation Header */}
          {!isYearMode && (
          <View style={styles.monthHeader}>
            <TouchableOpacity
              onPress={handlePrevHeader}
              disabled={isMonthMode ? !canGoPrevYear : !canGoPrevMonth}
              delayPressIn={0}
              style={[
                styles.navBtn,
                (isMonthMode ? !canGoPrevYear : !canGoPrevMonth) && styles.navBtnDisabled,
              ]}
              accessibilityLabel={isMonthMode ? 'Previous year' : 'Previous month'}
            >
              <AppIcon
                name="ChevronLeft"
                size={18}
                color={
                  (isMonthMode ? canGoPrevYear : canGoPrevMonth)
                    ? surfaces.ink
                    : surfaces.muted
                }
              />
            </TouchableOpacity>

            <Text style={styles.monthTitle}>
              {isMonthMode ? String(displayYear) : monthLabel}
            </Text>

            <TouchableOpacity
              onPress={handleNextHeader}
              disabled={isMonthMode ? !canGoNextYear : !canGoNextMonth}
              delayPressIn={0}
              style={[
                styles.navBtn,
                (isMonthMode ? !canGoNextYear : !canGoNextMonth) && styles.navBtnDisabled,
              ]}
              accessibilityLabel={isMonthMode ? 'Next year' : 'Next month'}
            >
              <AppIcon
                name="ChevronRight"
                size={18}
                color={
                  (isMonthMode ? canGoNextYear : canGoNextMonth)
                    ? surfaces.ink
                    : surfaces.muted
                }
              />
            </TouchableOpacity>
          </View>
          )}

          {isYearMode ? (
            <View style={styles.monthGrid}>
              {years.map((year) => {
                const selected = year === normalizedSelected.getFullYear();
                return (
                  <View key={year} style={styles.monthCell}>
                    <TouchableOpacity
                      delayPressIn={0}
                      activeOpacity={0.78}
                      onPress={() =>
                        commitDate(
                          new Date(Math.max(new Date(year, 0, 1).getTime(), normalizedMin.getTime())),
                          'year',
                        )
                      }
                      style={[styles.monthPill, selected && styles.selectedMonthPill]}
                      accessibilityRole="button"
                      accessibilityLabel={String(year)}
                      accessibilityState={{ selected }}
                    >
                      <Text style={[styles.monthPillText, selected && styles.selectedText]}>{year}</Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          ) : isMonthMode ? (
            <View style={styles.monthGrid}>
              {SHORT_MONTHS.map((label, mIdx) => {
                const idx = displayYear * 12 + mIdx;
                const isDisabled = idx < minIndex || idx > maxIndex;
                const isSelectedMonth =
                  hasRangeModes &&
                  rangeMode === 'month' &&
                  displayYear === normalizedSelected.getFullYear() &&
                  mIdx === normalizedSelected.getMonth();
                const isCurrentMonth =
                  displayYear === normalizedMax.getFullYear() &&
                  mIdx === normalizedMax.getMonth();

                return (
                  <View key={label} style={styles.monthCell}>
                    <TouchableOpacity
                      disabled={isDisabled}
                      delayPressIn={0}
                      activeOpacity={0.78}
                      onPress={() => {
                        const target = new Date(displayYear, mIdx, 1);
                        const clamped =
                          target.getTime() < normalizedMin.getTime()
                            ? normalizedMin
                            : target.getTime() > normalizedMax.getTime()
                            ? normalizedMax
                            : target;
                        commitDate(clamped, 'month');
                      }}
                      style={[
                        styles.monthPill,
                        isCurrentMonth && !isSelectedMonth && styles.todayRing,
                        isSelectedMonth && styles.selectedMonthPill,
                      ]}
                      accessibilityLabel={`${label} ${displayYear}`}
                      accessibilityState={{
                        disabled: isDisabled,
                        selected: isSelectedMonth,
                      }}
                    >
                      <Text
                        style={[
                          styles.monthPillText,
                          isDisabled && styles.dayTextDisabled,
                          isCurrentMonth && !isSelectedMonth && styles.todayText,
                          isSelectedMonth && styles.selectedText,
                        ]}
                      >
                        {label}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          ) : (
            /* Swipeable month body: weekdays + grid */
            <View
              style={styles.swipeViewport}
              onLayout={onGridLayout}
              {...panResponder.panHandlers}
            >
              {/* Weekday Labels */}
              <View style={styles.weekdaysRow}>
                {WEEKDAYS.map(day => (
                  <Text key={day} style={styles.weekdayText}>
                    {day}
                  </Text>
                ))}
              </View>

              <Animated.View
                style={{
                  transform: [{ translateX: slideX }],
                  opacity: slideOpacity,
                }}
              >
                {/* Calendar Grid */}
                <View style={styles.grid}>
                  {calendarCells.map((cellDate, idx) => {
                    if (!cellDate) {
                      return <View key={`empty-${idx}`} style={styles.dayCell} />;
                    }

                    const time = cellDate.getTime();
                    const isDisabled =
                      time < normalizedMin.getTime() ||
                      time > normalizedMax.getTime();
                    const isInSelectedWeek =
                      isWeekMode &&
                      time >= selectedWeekStart &&
                      time <= selectedWeekEnd;
                    const isSelected = isWeekMode
                      ? isInSelectedWeek &&
                        !isDisabled &&
                        (time === selectedWeekStart ||
                          time === selectedWeekEnd ||
                          isSameLocalDay(cellDate, normalizedSelected))
                      : hasRangeModes && rangeMode === 'all' && draftMode === 'all'
                      ? false
                      : isSameLocalDay(cellDate, normalizedSelected);
                    const isToday = isSameLocalDay(cellDate, normalizedMax);

                    return (
                      <View
                        key={cellDate.toISOString()}
                        style={[
                          styles.dayCell,
                          isInSelectedWeek && !isDisabled && styles.weekHighlightCell,
                        ]}
                      >
                        <TouchableOpacity
                          disabled={isDisabled}
                          delayPressIn={0}
                          activeOpacity={0.75}
                          onPress={() => commitDate(cellDate, draftMode)}
                          style={[
                            styles.dayCircle,
                            isToday && !isSelected && styles.todayRing,
                            isSelected && styles.selectedCircle,
                          ]}
                          accessibilityLabel={cellDate.toDateString()}
                          accessibilityState={{
                            disabled: isDisabled,
                            selected: isSelected || isInSelectedWeek,
                          }}
                        >
                          <Text
                            style={[
                              styles.dayText,
                              isDisabled && styles.dayTextDisabled,
                              isInSelectedWeek && !isSelected && styles.weekHighlightText,
                              isToday && !isSelected && styles.todayText,
                              isSelected && styles.selectedText,
                            ]}
                          >
                            {cellDate.getDate()}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              </Animated.View>
            </View>
          )}

          {/* Footer: Joined date info + Today/This Week/This Month shortcut */}
          <View style={styles.footer}>
            <Text style={styles.joinedHint}>Joined {joinedLabel}</Text>
            <View style={styles.footerActions}>
              {showShortcut && (
                <TouchableOpacity
                  style={styles.todayBtn}
                  delayPressIn={0}
                  onPress={() => commitDate(normalizedMax, draftMode)}
                >
                  <Text style={styles.todayBtnText}>{shortcutLabel}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={styles.closeBtn}
                delayPressIn={0}
                onPress={onClose}
              >
                <Text style={styles.closeBtnText}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const createStyles = (isDark: boolean) => {
  const s = getSurfaces(isDark);
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 20,
    },
    sheet: {
      width: '100%',
      maxWidth: 380,
      backgroundColor: isDark ? s.card : s.page,
      borderRadius: 26,
      padding: 18,
      borderWidth: 1,
      borderColor: s.cardBorder,
    },
    monthHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    modeTrack: {
      flexDirection: 'row',
      backgroundColor: s.control,
      borderRadius: 999,
      padding: 4,
      gap: 4,
      marginBottom: 14,
      borderWidth: 1,
      borderColor: s.cardBorder,
    },
    modeBtn: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 7,
      borderRadius: 999,
    },
    modeBtnActive: {
      backgroundColor: s.solid,
    },
    modeText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: s.muted,
    },
    modeTextActive: {
      color: s.onSolid,
      fontWeight: '800',
    },
    monthGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      paddingVertical: 6,
    },
    monthCell: {
      width: '33.3333%',
      padding: 5,
    },
    monthPill: {
      height: 44,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? s.panel : s.control,
    },
    selectedMonthPill: {
      backgroundColor: s.solid,
    },
    monthPillText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: s.ink,
    },
    weekHighlightCell: {
      backgroundColor: isDark ? s.panel : s.control,
      borderRadius: 12,
    },
    weekHighlightText: {
      color: s.ink,
      fontWeight: '700',
    },
    navBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: isDark ? s.panel : s.control,
      borderWidth: 1,
      borderColor: s.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    navBtnDisabled: {
      opacity: 0.45,
    },
    monthTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: s.ink,
    },
    swipeViewport: {
      overflow: 'hidden',
    },
    weekdaysRow: {
      flexDirection: 'row',
      marginBottom: 8,
    },
    weekdayText: {
      flex: 1,
      textAlign: 'center',
      fontSize: 11.5,
      fontWeight: '700',
      color: s.muted,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
    },
    dayCell: {
      width: '14.2857%',
      aspectRatio: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 2,
    },
    dayCircle: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    todayRing: {
      borderWidth: 1.5,
      borderColor: s.solid,
    },
    selectedCircle: {
      backgroundColor: s.solid,
    },
    dayText: {
      fontSize: 13.5,
      fontWeight: '600',
      color: s.ink,
    },
    dayTextDisabled: {
      color: isDark ? '#3F3F46' : '#CBD5E1',
      fontWeight: '500',
    },
    todayText: {
      color: s.solid,
      fontWeight: '800',
    },
    selectedText: {
      color: s.onSolid,
      fontWeight: '800',
    },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 14,
      paddingTop: 14,
      borderTopWidth: 1,
      borderTopColor: s.hairline,
      gap: 10,
    },
    joinedHint: {
      fontSize: 11.5,
      fontWeight: '600',
      color: s.muted,
      flexShrink: 1,
    },
    footerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexShrink: 0,
    },
    todayBtn: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: s.solid,
      alignItems: 'center',
      justifyContent: 'center',
    },
    todayBtnText: {
      fontSize: 12.5,
      fontWeight: '800',
      color: s.onSolid,
    },
    closeBtn: {
      paddingHorizontal: 15,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: s.control,
      borderWidth: 1,
      borderColor: s.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeBtnText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: s.ink,
    },
  });
};
