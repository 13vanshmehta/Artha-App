import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { colors } from '../../theme/colors';
import { isSameLocalDay, startOfLocalDay } from '../../utils/date';
import { AppIcon } from '../icons/AppIcon';

interface CalendarPickerModalProps {
  visible: boolean;
  selectedDate: Date;
  minDate: Date;
  maxDate: Date;
  onSelectDate: (date: Date) => void;
  onClose: () => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const CalendarPickerModal: React.FC<CalendarPickerModalProps> = ({
  visible,
  selectedDate,
  minDate,
  maxDate,
  onSelectDate,
  onClose,
}) => {
  const { isDark } = useTheme();
  const styles = useMemo(() => createStyles(isDark), [isDark]);

  const normalizedMin = useMemo(() => startOfLocalDay(minDate), [minDate]);
  const normalizedMax = useMemo(() => startOfLocalDay(maxDate), [maxDate]);
  const normalizedSelected = useMemo(
    () => startOfLocalDay(selectedDate),
    [selectedDate],
  );

  const [displayYear, setDisplayYear] = useState(() =>
    normalizedSelected.getFullYear(),
  );
  const [displayMonth, setDisplayMonth] = useState(() =>
    normalizedSelected.getMonth(),
  );

  useEffect(() => {
    if (visible) {
      setDisplayYear(normalizedSelected.getFullYear());
      setDisplayMonth(normalizedSelected.getMonth());
    }
  }, [visible, normalizedSelected]);

  const canGoPrevMonth = useMemo(() => {
    return (
      displayYear > normalizedMin.getFullYear() ||
      (displayYear === normalizedMin.getFullYear() &&
        displayMonth > normalizedMin.getMonth())
    );
  }, [displayYear, displayMonth, normalizedMin]);

  const canGoNextMonth = useMemo(() => {
    return (
      displayYear < normalizedMax.getFullYear() ||
      (displayYear === normalizedMax.getFullYear() &&
        displayMonth < normalizedMax.getMonth())
    );
  }, [displayYear, displayMonth, normalizedMax]);

  const handlePrevMonth = () => {
    if (!canGoPrevMonth) return;
    if (displayMonth === 0) {
      setDisplayYear((y) => y - 1);
      setDisplayMonth(11);
    } else {
      setDisplayMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (!canGoNextMonth) return;
    if (displayMonth === 11) {
      setDisplayYear((y) => y + 1);
      setDisplayMonth(0);
    } else {
      setDisplayMonth((m) => m + 1);
    }
  };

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

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          {/* Month / Year Navigation Header */}
          <View style={styles.monthHeader}>
            <TouchableOpacity
              onPress={handlePrevMonth}
              disabled={!canGoPrevMonth}
              style={[
                styles.navBtn,
                !canGoPrevMonth && styles.navBtnDisabled,
              ]}
              accessibilityLabel="Previous month"
            >
              <AppIcon
                name="ChevronLeft"
                size={18}
                color={
                  canGoPrevMonth
                    ? isDark
                      ? '#FFFFFF'
                      : '#0F172A'
                    : isDark
                    ? '#3F3F46'
                    : '#CBD5E1'
                }
              />
            </TouchableOpacity>

            <Text style={styles.monthTitle}>{monthLabel}</Text>

            <TouchableOpacity
              onPress={handleNextMonth}
              disabled={!canGoNextMonth}
              style={[
                styles.navBtn,
                !canGoNextMonth && styles.navBtnDisabled,
              ]}
              accessibilityLabel="Next month"
            >
              <AppIcon
                name="ChevronRight"
                size={18}
                color={
                  canGoNextMonth
                    ? isDark
                      ? '#FFFFFF'
                      : '#0F172A'
                    : isDark
                    ? '#3F3F46'
                    : '#CBD5E1'
                }
              />
            </TouchableOpacity>
          </View>

          {/* Weekday Labels */}
          <View style={styles.weekdaysRow}>
            {WEEKDAYS.map((day) => (
              <Text key={day} style={styles.weekdayText}>
                {day}
              </Text>
            ))}
          </View>

          {/* Calendar Grid */}
          <View style={styles.grid}>
            {calendarCells.map((cellDate, idx) => {
              if (!cellDate) {
                return <View key={`empty-${idx}`} style={styles.dayCell} />;
              }

              const time = cellDate.getTime();
              const isDisabled =
                time < normalizedMin.getTime() || time > normalizedMax.getTime();
              const isSelected = isSameLocalDay(cellDate, normalizedSelected);
              const isToday = isSameLocalDay(cellDate, normalizedMax);

              return (
                <View key={cellDate.toISOString()} style={styles.dayCell}>
                  <TouchableOpacity
                    disabled={isDisabled}
                    activeOpacity={0.75}
                    onPress={() => {
                      onSelectDate(cellDate);
                      onClose();
                    }}
                    style={[
                      styles.dayCircle,
                      isToday && !isSelected && styles.todayRing,
                      isSelected && styles.selectedCircle,
                    ]}
                    accessibilityLabel={cellDate.toDateString()}
                    accessibilityState={{ disabled: isDisabled, selected: isSelected }}
                  >
                    <Text
                      style={[
                        styles.dayText,
                        isDisabled && styles.dayTextDisabled,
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

          {/* Footer: Joined date info + Today shortcut */}
          <View style={styles.footer}>
            <Text style={styles.joinedHint}>Joined {joinedLabel}</Text>
            <View style={styles.footerActions}>
              {!isSelectedToday && (
                <TouchableOpacity
                  style={styles.todayBtn}
                  onPress={() => {
                    onSelectDate(normalizedMax);
                    onClose();
                  }}
                >
                  <Text style={styles.todayBtnText}>Today</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
                <Text style={styles.closeBtnText}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const createStyles = (isDark: boolean) =>
  StyleSheet.create({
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
      backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
      borderRadius: 24,
      padding: 18,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#E2E8F0',
    },
    monthHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    navBtn: {
      width: 36,
      height: 36,
      borderRadius: 12,
      backgroundColor: isDark ? '#27272A' : '#F1F5F9',
      alignItems: 'center',
      justifyContent: 'center',
    },
    navBtnDisabled: {
      opacity: 0.45,
    },
    monthTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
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
      color: isDark ? '#A1A1AA' : '#64748B',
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
      borderColor: colors.bluePrimary,
    },
    selectedCircle: {
      backgroundColor: colors.bluePrimary,
    },
    dayText: {
      fontSize: 13.5,
      fontWeight: '600',
      color: isDark ? '#F4F4F5' : '#0F172A',
    },
    dayTextDisabled: {
      color: isDark ? '#3F3F46' : '#CBD5E1',
      fontWeight: '500',
    },
    todayText: {
      color: colors.bluePrimary,
      fontWeight: '800',
    },
    selectedText: {
      color: '#FFFFFF',
      fontWeight: '800',
    },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 14,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#F1F5F9',
    },
    joinedHint: {
      fontSize: 11.5,
      fontWeight: '600',
      color: isDark ? '#71717A' : '#94A3B8',
    },
    footerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    todayBtn: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 12,
      backgroundColor: isDark ? 'rgba(59, 130, 246, 0.18)' : '#EFF6FF',
    },
    todayBtnText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.bluePrimary,
    },
    closeBtn: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 12,
      backgroundColor: isDark ? '#27272A' : '#F1F5F9',
    },
    closeBtnText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: isDark ? '#E4E4E7' : '#334155',
    },
  });
