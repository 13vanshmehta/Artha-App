import React, { useMemo } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Transaction, TransactionType } from '../../api/types';
import { useTheme } from '../../context/ThemeContext';
import { colors } from '../../theme/colors';
import { formatTransactionTime } from '../../utils/date';
import { AppIcon } from '../icons/AppIcon';

interface TransactionActionMenuModalProps {
  transaction: Transaction | null;
  onClose: () => void;
  onEdit?: (tx: Transaction) => void;
  onDuplicate?: (tx: Transaction) => void;
  onDelete?: (tx: Transaction) => void;
}

export const TransactionActionMenuModal: React.FC<TransactionActionMenuModalProps> = ({
  transaction,
  onClose,
  onEdit,
  onDuplicate,
  onDelete,
}) => {
  const { isDark } = useTheme();
  const styles = useMemo(() => createStyles(isDark), [isDark]);

  return (
    <Modal
      visible={Boolean(transaction)}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.menuBackdrop} onPress={onClose}>
        <Pressable style={styles.menuSheet} onPress={(e) => e.stopPropagation()}>
          {transaction && (
            <>
              <View style={styles.menuHeader}>
                <Text style={styles.menuTitle} numberOfLines={1}>
                  {transaction.merchant || transaction.category}
                </Text>
                <Text style={styles.menuSubtitle} numberOfLines={1}>
                  {transaction.type === TransactionType.INCOME ||
                  transaction.type === TransactionType.REFUND
                    ? `+₹${transaction.amount.toLocaleString('en-IN')}`
                    : transaction.type === TransactionType.TRANSFER
                    ? `₹${transaction.amount.toLocaleString('en-IN')}`
                    : `-₹${transaction.amount.toLocaleString('en-IN')}`}{' '}
                  · {formatTransactionTime(transaction.incurredAt)} ·{' '}
                  {transaction.paymentMethod}
                </Text>
              </View>

              {onEdit && (
                <TouchableOpacity
                  style={styles.menuOption}
                  activeOpacity={0.75}
                  onPress={() => {
                    const tx = transaction;
                    onClose();
                    onEdit(tx);
                  }}
                >
                  <View style={styles.menuOptionIcon}>
                    <AppIcon name="Pencil" size={16} color={colors.bluePrimary} />
                  </View>
                  <Text style={styles.menuOptionText}>Edit Transaction</Text>
                </TouchableOpacity>
              )}

              {onDuplicate && (
                <TouchableOpacity
                  style={styles.menuOption}
                  activeOpacity={0.75}
                  onPress={() => {
                    const tx = transaction;
                    onClose();
                    onDuplicate(tx);
                  }}
                >
                  <View style={styles.menuOptionIcon}>
                    <AppIcon name="Plus" size={16} color={colors.bluePrimary} />
                  </View>
                  <Text style={styles.menuOptionText}>Duplicate (Log Again)</Text>
                </TouchableOpacity>
              )}

              {onDelete && (
                <TouchableOpacity
                  style={[styles.menuOption, styles.menuOptionDestructive]}
                  activeOpacity={0.75}
                  onPress={() => {
                    const tx = transaction;
                    onClose();
                    onDelete(tx);
                  }}
                >
                  <View
                    style={[
                      styles.menuOptionIcon,
                      styles.menuOptionIconDestructive,
                    ]}
                  >
                    <AppIcon name="Trash2" size={16} color="#EF4444" />
                  </View>
                  <Text
                    style={[
                      styles.menuOptionText,
                      styles.menuOptionTextDestructive,
                    ]}
                  >
                    Delete Transaction
                  </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={styles.menuCancelBtn}
                activeOpacity={0.75}
                onPress={onClose}
              >
                <Text style={styles.menuCancelText}>Cancel</Text>
              </TouchableOpacity>
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const createStyles = (isDark: boolean) =>
  StyleSheet.create({
    menuBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 24,
    },
    menuSheet: {
      width: '100%',
      maxWidth: 360,
      backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
      borderRadius: 24,
      padding: 16,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#E2E8F0',
    },
    menuHeader: {
      paddingBottom: 12,
      marginBottom: 8,
      borderBottomWidth: 1,
      borderBottomColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#F1F5F9',
    },
    menuTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
      marginBottom: 3,
    },
    menuSubtitle: {
      fontSize: 12.5,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    menuOption: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 11,
      paddingHorizontal: 10,
      borderRadius: 14,
    },
    menuOptionDestructive: {
      marginTop: 2,
    },
    menuOptionIcon: {
      width: 34,
      height: 34,
      borderRadius: 10,
      backgroundColor: isDark ? 'rgba(59, 130, 246, 0.16)' : '#EFF6FF',
      alignItems: 'center',
      justifyContent: 'center',
    },
    menuOptionIconDestructive: {
      backgroundColor: isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2',
    },
    menuOptionText: {
      fontSize: 14.5,
      fontWeight: '700',
      color: isDark ? '#F4F4F5' : '#0F172A',
    },
    menuOptionTextDestructive: {
      color: '#EF4444',
    },
    menuCancelBtn: {
      marginTop: 10,
      paddingVertical: 11,
      borderRadius: 14,
      backgroundColor: isDark ? '#27272A' : '#F1F5F9',
      alignItems: 'center',
    },
    menuCancelText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: isDark ? '#E4E4E7' : '#334155',
    },
  });
