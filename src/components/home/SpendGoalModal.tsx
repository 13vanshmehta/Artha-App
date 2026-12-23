import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { AppIcon } from '../icons/AppIcon';
import { useTheme } from '../../context/ThemeContext';

const QUICK_PRESETS = [5000, 10000, 15000, 25000, 50000];

function formatINR(amount: number): string {
  return Math.round(Math.max(0, amount)).toLocaleString('en-IN');
}

interface SpendGoalModalProps {
  visible: boolean;
  currentGoal: number | null;
  currentMonthSpent: number;
  monthLabel: string;
  onClose: () => void;
  onSave: (goalRupees: number | null) => Promise<void> | void;
}

export const SpendGoalModal: React.FC<SpendGoalModalProps> = ({
  visible,
  currentGoal,
  currentMonthSpent,
  monthLabel,
  onClose,
  onSave,
}) => {
  const { isDark } = useTheme();
  const [inputValue, setInputValue] = useState('');
  const [submitting, setSubmitting] = useState<'save' | 'clear' | null>(null);

  useEffect(() => {
    if (visible) {
      setInputValue(currentGoal ? String(currentGoal) : '');
      setSubmitting(null);
    }
  }, [visible, currentGoal]);

  const numericValue = Number(inputValue.replace(/[^0-9]/g, ''));
  const isValid = Number.isFinite(numericValue) && numericValue > 0;

  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const elapsedDays = Math.max(1, now.getDate());
  const daysLeft = Math.max(1, daysInMonth - elapsedDays);

  const dailyBudget = isValid ? Math.round(numericValue / daysInMonth) : 0;
  const remaining = isValid ? numericValue - currentMonthSpent : 0;
  const safePerDayLeft = isValid && remaining > 0 ? Math.round(remaining / daysLeft) : 0;
  const usedPct = isValid ? Math.min(100, Math.round((currentMonthSpent / numericValue) * 100)) : 0;

  const handleSave = async () => {
    if (!isValid || submitting) return;
    setSubmitting('save');
    try {
      await Promise.resolve(onSave(Math.round(numericValue)));
      onClose();
    } catch {
      // Error toast is shown by the caller; keep modal open so input isn't lost.
    } finally {
      setSubmitting(null);
    }
  };

  const handleClear = async () => {
    if (submitting) return;
    setSubmitting('clear');
    try {
      await Promise.resolve(onSave(null));
      onClose();
    } catch {
      // Error toast is shown by the caller; keep modal open.
    } finally {
      setSubmitting(null);
    }
  };

  const primaryText = isDark ? '#FFFFFF' : '#0F172A';
  const mutedText = isDark ? 'rgba(255, 255, 255, 0.62)' : '#64748B';
  const surfaceBg = isDark ? '#0D0D10' : '#F4F6FB';
  const borderCol = isDark ? 'rgba(255, 255, 255, 0.14)' : '#DCE3F0';
  const accentColor = isDark ? '#F58A07' : '#084887';

  return (
    <BottomSheetModal visible={visible} onClose={onClose} maxHeight="78%">
      <View style={styles.content}>
        {/* Header */}
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <View
              style={[
                styles.iconBadge,
                { backgroundColor: isDark ? 'rgba(245, 138, 7, 0.18)' : '#EDF3FA' },
              ]}
            >
              <AppIcon name="Shield" size={18} color={accentColor} />
            </View>
            <View>
              <Text style={[styles.title, { color: primaryText }]}>
                Monthly Spend Limit
              </Text>
              <Text style={[styles.subtitle, { color: mutedText }]}>
                Stay under this spending cap in {monthLabel}
              </Text>
            </View>
          </View>
          <TouchableOpacity
            onPress={onClose}
            delayPressIn={0}
            activeOpacity={0.7}
            style={[styles.closeBtn, { backgroundColor: surfaceBg }]}
            accessibilityLabel="Close spend limit modal"
          >
            <AppIcon name="X" size={17} color={mutedText} />
          </TouchableOpacity>
        </View>

        {/* Rupee Amount Input */}
        <View
          style={[
            styles.inputWrap,
            { backgroundColor: surfaceBg, borderColor: isValid ? accentColor : borderCol },
          ]}
        >
          <Text style={[styles.rupeePrefix, { color: mutedText }]}>₹</Text>
          <TextInput
            value={inputValue}
            onChangeText={(txt) => setInputValue(txt.replace(/[^0-9]/g, ''))}
            placeholder="e.g. 10000"
            placeholderTextColor={isDark ? 'rgba(255,255,255,0.3)' : '#94A3B8'}
            keyboardType="number-pad"
            maxLength={9}
            style={[styles.input, { color: primaryText }]}
            returnKeyType="done"
            onSubmitEditing={handleSave}
          />
          <Text style={[styles.perMonthTag, { color: mutedText }]}>/month</Text>
        </View>

        {/* Quick Preset Chips */}
        <View style={styles.presetsRow}>
          {QUICK_PRESETS.map((preset) => {
            const active = numericValue === preset;
            return (
              <TouchableOpacity
                key={preset}
                delayPressIn={0}
                activeOpacity={0.75}
                onPress={() => setInputValue(String(preset))}
                style={[
                  styles.presetChip,
                  {
                    backgroundColor: active
                      ? isDark
                        ? '#F58A07'
                        : '#084887'
                      : surfaceBg,
                    borderColor: active
                      ? isDark
                        ? '#F9AB55'
                        : '#084887'
                      : borderCol,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.presetText,
                    { color: active ? (isDark ? '#000000' : '#FFFFFF') : primaryText },
                  ]}
                >
                  ₹{preset >= 1000 ? `${preset / 1000}k` : preset}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Live Goal Pace Preview */}
        {isValid && (
          <View
            style={[
              styles.previewCard,
              {
                backgroundColor: surfaceBg,
                borderColor: borderCol,
              },
            ]}
          >
            <View style={styles.previewHeader}>
              <Text style={[styles.previewLabel, { color: mutedText }]}>
                {monthLabel} limit used · ₹{formatINR(currentMonthSpent)} spent
              </Text>
              <Text
                style={[
                  styles.previewPct,
                  {
                    color:
                      remaining < 0
                        ? '#F43F5E'
                        : usedPct >= 75
                        ? '#F59E0B'
                        : '#10B981',
                  },
                ]}
              >
                {usedPct}%
              </Text>
            </View>
            <View
              style={[
                styles.previewTrack,
                { backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : '#E2E8F0' },
              ]}
            >
              <View
                style={[
                  styles.previewFill,
                  {
                    width: `${usedPct}%`,
                    backgroundColor:
                      remaining < 0
                        ? '#F43F5E'
                        : usedPct >= 75
                        ? '#F59E0B'
                        : '#10B981',
                  },
                ]}
              />
            </View>
            <View style={styles.previewStats}>
              <Text style={[styles.previewStatText, { color: mutedText }]}>
                Daily allowance:{' '}
                <Text style={{ color: primaryText, fontWeight: '700' }}>
                  ₹{formatINR(dailyBudget)}/d
                </Text>
              </Text>
              <Text style={[styles.previewStatText, { color: mutedText }]}>
                {remaining >= 0 ? (
                  <>
                    Safe/day left:{' '}
                    <Text style={{ color: '#10B981', fontWeight: '700' }}>
                      ₹{formatINR(safePerDayLeft)}
                    </Text>
                  </>
                ) : (
                  <>
                    Over limit by:{' '}
                    <Text style={{ color: '#F43F5E', fontWeight: '700' }}>
                      ₹{formatINR(Math.abs(remaining))}
                    </Text>
                  </>
                )}
              </Text>
            </View>
          </View>
        )}

        {/* Primary Action Buttons */}
        <TouchableOpacity
          delayPressIn={0}
          activeOpacity={0.82}
          disabled={!isValid || submitting !== null}
          onPress={handleSave}
          style={[
            styles.saveBtn,
            {
              backgroundColor: isDark ? '#F58A07' : '#084887',
              opacity: isValid && submitting === null ? 1 : 0.55,
            },
          ]}
        >
          <Text style={[styles.saveBtnText, { color: isDark ? '#000000' : '#FFFFFF' }]}>
            {submitting === 'save'
              ? 'Saving...'
              : currentGoal
              ? 'Update Spend Limit'
              : 'Set Spend Limit'}
          </Text>
        </TouchableOpacity>

        {currentGoal !== null && (
          <TouchableOpacity
            delayPressIn={0}
            activeOpacity={0.75}
            disabled={submitting !== null}
            onPress={handleClear}
            style={styles.clearBtn}
          >
            <Text style={styles.clearBtnText}>
              {submitting === 'clear' ? 'Removing...' : 'Remove limit'}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </BottomSheetModal>
  );
};

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 24,
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1.5,
    paddingHorizontal: 16,
    height: 58,
    gap: 6,
  },
  rupeePrefix: {
    fontSize: 22,
    fontWeight: '700',
  },
  input: {
    flex: 1,
    fontSize: 24,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    paddingVertical: 0,
  },
  perMonthTag: {
    fontSize: 13,
    fontWeight: '600',
  },
  presetsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  presetText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  previewCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    gap: 8,
  },
  previewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  previewLabel: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  previewPct: {
    fontSize: 12,
    fontWeight: '800',
  },
  previewTrack: {
    width: '100%',
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  previewFill: {
    height: '100%',
    borderRadius: 3,
  },
  previewStats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  previewStatText: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  saveBtn: {
    height: 50,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  saveBtnText: {
    fontSize: 15,
    fontWeight: '800',
  },
  clearBtn: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  clearBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#F43F5E',
  },
});
