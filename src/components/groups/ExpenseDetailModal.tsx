import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Linking,
  StyleSheet,
} from 'react-native';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { AppIcon } from '../icons/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../context/ToastContext';
import { alert } from '../../context/AlertContext';
import { describeApiError } from '../../utils/apiErrors';
import { formatPaise, toPaiseBigInt } from '../../utils/money';
import { formatSplitMethodLabel, getCurrencySymbol } from '../../utils/splitCalculator';
import { sharedExpensesApi } from '../../api/sharedExpenses';
import { ExpenseCommentView, SharedExpenseView } from '../../api/groupsTypes';
import { invalidateAllGroupsFinancialViews, useExpenseDetail } from '../../hooks/useGroupsQueries';
import {
  Avatar,
  GroupsErrorState,
  GroupsLoadingBlock,
  GroupsModalHeader,
  makeSharedGroupStyles,
} from './GroupsSharedUI';

interface ExpenseDetailModalProps {
  visible: boolean;
  expenseId: string | null;
  onClose: () => void;
  onEdit: (expense: SharedExpenseView) => void;
  onDuplicate: (expense: SharedExpenseView) => void;
}

export const ExpenseDetailModal: React.FC<ExpenseDetailModalProps> = ({
  visible,
  expenseId,
  onClose,
  onEdit,
  onDuplicate,
}) => {
  const { colors: c, isDark } = useTheme();
  const { user } = useAuth();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const { data: expense, isLoading, isError, error, refetch } = useExpenseDetail(
    visible ? expenseId : null,
  );

  const [comments, setComments] = useState<ExpenseCommentView[]>([]);
  const [commentBody, setCommentBody] = useState('');
  const [sendingComment, setSendingComment] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  const loadComments = useCallback(async () => {
    if (!expenseId) return;
    try {
      const list = await sharedExpensesApi.listComments(expenseId);
      setComments(list);
    } catch {
      // ignore if comments unavailable
    }
  }, [expenseId]);

  useEffect(() => {
    if (visible && expenseId) {
      loadComments();
    }
  }, [visible, expenseId, loadComments]);

  const handleAddComment = async () => {
    if (!expenseId || !commentBody.trim() || sendingComment) return;
    setSendingComment(true);
    try {
      const created = await sharedExpensesApi.addComment(expenseId, commentBody.trim());
      setComments((prev) => [...prev, created]);
      setCommentBody('');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'post comment');
      toast.error(message, title);
    } finally {
      setSendingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!expenseId) return;
    try {
      await sharedExpensesApi.deleteComment(expenseId, commentId);
      setComments((prev) => prev.filter((cm) => cm.id !== commentId));
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'delete comment');
      toast.error(message, title);
    }
  };

  const handleDeleteExpense = async () => {
    if (!expense || busyAction) return;
    const ok = await alert.confirm({
      title: `Delete "${expense.title}"?`,
      message: 'This will delete the expense and update group balances.',
      confirmText: 'Delete',
      cancelText: 'Cancel',
      type: 'danger',
    });
    if (!ok) return;

    setBusyAction(true);
    try {
      await sharedExpensesApi.deleteExpense(expense.id);
      invalidateAllGroupsFinancialViews(
        expense.groupId ?? undefined,
        expense.directWithUserId ?? undefined,
      );
      onClose();
      toast.success(`Deleted "${expense.title}".`, 'Expense Deleted');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'delete expense');
      toast.error(message, title);
    } finally {
      setBusyAction(false);
    }
  };

  const handleSendReminder = async (targetUserId: string, name: string, amountMinor: string) => {
    if (!expense) return;
    try {
      await sharedExpensesApi.sendPaymentReminder({
        targetUserId,
        groupId: expense.groupId ?? undefined,
        currency: expense.currency,
        amountMinor,
        message: `Friendly reminder for "${expense.title}"`,
      });
      toast.success(`Reminder sent to ${name}.`, 'Reminder Sent');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'send payment reminder');
      toast.error(message, title);
    }
  };

  const sym = getCurrencySymbol(expense?.currency);

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="85%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader
          title="Expense Details"
          subtitle={expense?.groupName ?? (expense?.directWithUserId ? 'Direct Expense' : undefined)}
          onBack={onClose}
          rightElement={
            expense ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity
                  onPress={() => {
                    onClose();
                    onDuplicate(expense);
                  }}
                  accessibilityLabel="Duplicate expense"
                  style={{ padding: 8 }}
                  delayPressIn={0}
                >
                  <AppIcon name="Copy" size={18} color={c.textPrimary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    onClose();
                    onEdit(expense);
                  }}
                  accessibilityLabel="Edit expense"
                  style={{ padding: 8 }}
                  delayPressIn={0}
                >
                  <AppIcon name="Pencil" size={18} color={c.textPrimary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleDeleteExpense}
                  disabled={busyAction}
                  accessibilityLabel="Delete expense"
                  style={{ padding: 8 }}
                  delayPressIn={0}
                >
                  <AppIcon name="Trash2" size={18} color={c.negative} />
                </TouchableOpacity>
              </View>
            ) : null
          }
        />

        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }}>
          {isLoading ? (
            <GroupsLoadingBlock variant="expenseDetail" />
          ) : isError ? (
            <GroupsErrorState
              message={error?.message || 'Unable to load expense details.'}
              onRetry={() => refetch()}
            />
          ) : expense ? (
            <>
              {/* Hero Summary */}
              <View style={[s.card, { gap: 8, alignItems: 'center', paddingVertical: 20 }]}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: c.textMuted }}>
                  {expense.category} • {formatSplitMethodLabel(expense.splitMethod)} Split
                </Text>
                <Text style={{ fontSize: 20, fontWeight: '800', color: c.textPrimary }}>
                  {expense.title}
                </Text>
                <Text style={{ fontSize: 30, fontWeight: '800', color: c.accent }}>
                  {formatPaise(expense.totalAmountMinor, { currencySymbol: sym })}
                </Text>
                <Text style={{ fontSize: 12, color: c.textMuted }}>
                  {new Date(expense.occurredAt).toLocaleDateString('en-IN', {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </Text>
              </View>

              {/* Payers */}
              <View style={[s.card, { gap: 8 }]}>
                <Text style={s.sectionTitle}>Paid By</Text>
                {expense.payers.map((p, idx) => (
                  <View
                    key={`${p.memberId}-${idx}`}
                    style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '600', color: c.textPrimary }}>
                      {p.displayName || 'Member'}
                    </Text>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: c.positive }}>
                      {formatPaise(p.paidAmountMinor, { currencySymbol: sym })}
                    </Text>
                  </View>
                ))}
              </View>

              {/* Splits */}
              <View style={[s.card, { gap: 10 }]}>
                <Text style={s.sectionTitle}>Split Breakdown</Text>
                {expense.splits.map((sp, idx) => {
                  const canRemind =
                    sp.userId &&
                    sp.userId !== user?.id &&
                    toPaiseBigInt(sp.owedAmountMinor) > 0n &&
                    toPaiseBigInt(expense.myNetMinor) > 0n;
                  return (
                    <View
                      key={`${sp.memberId}-${idx}`}
                      style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
                    >
                      <Text style={{ fontSize: 14, color: c.textPrimary, flex: 1 }}>
                        {sp.displayName || 'Member'}
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        {canRemind ? (
                          <TouchableOpacity
                            onPress={() =>
                              handleSendReminder(
                                sp.userId!,
                                sp.displayName || 'Member',
                                sp.owedAmountMinor,
                              )
                            }
                            style={{
                              paddingHorizontal: 8,
                              paddingVertical: 4,
                              borderRadius: 8,
                              backgroundColor: isDark ? c.midnightSubtle : c.bluePale,
                            }}
                            delayPressIn={0}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '700', color: c.accent }}>
                              Remind
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                        <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>
                          {formatPaise(sp.owedAmountMinor, { currencySymbol: sym })}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>

              {/* Notes & Receipt */}
              {(expense.notes || expense.receiptUrl) ? (
                <View style={[s.card, { gap: 8 }]}>
                  <Text style={s.sectionTitle}>Notes & Receipt</Text>
                  {expense.notes ? (
                    <Text style={{ fontSize: 14, color: c.textPrimary }}>{expense.notes}</Text>
                  ) : null}
                  {expense.receiptUrl ? (
                    <TouchableOpacity
                      onPress={() => Linking.openURL(expense.receiptUrl!).catch(() => {})}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                      delayPressIn={0}
                    >
                      <AppIcon name="Receipt" size={15} color={c.accent} />
                      <Text style={{ fontSize: 13, fontWeight: '600', color: c.accent }}>
                        Open Receipt Attachment
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}

              {/* Comments */}
              <View style={[s.card, { gap: 10 }]}>
                <Text style={s.sectionTitle}>Comments ({comments.length})</Text>
                {comments.map((cm) => (
                  <View
                    key={cm.id}
                    style={{
                      flexDirection: 'row',
                      gap: 10,
                      paddingVertical: 6,
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: c.border,
                    }}
                  >
                    <Avatar
                      name={cm.authorDisplayName}
                      avatarUrl={cm.authorAvatarUrl}
                      size={30}
                    />
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                          {cm.authorDisplayName}
                        </Text>
                        {cm.authorUserId === user?.id ? (
                          <TouchableOpacity onPress={() => handleDeleteComment(cm.id)} delayPressIn={0}>
                            <Text style={{ fontSize: 11, color: c.negative }}>Delete</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                      <Text style={{ fontSize: 14, color: c.textPrimary }}>{cm.body}</Text>
                    </View>
                  </View>
                ))}

                <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                  <TextInput
                    value={commentBody}
                    onChangeText={setCommentBody}
                    placeholder="Add a comment..."
                    placeholderTextColor={c.textMuted}
                    style={[s.input, { flex: 1, paddingVertical: 9 }]}
                  />
                  <TouchableOpacity
                    onPress={handleAddComment}
                    disabled={sendingComment || !commentBody.trim()}
                    style={[
                      s.primaryBtn,
                      { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12 },
                      (!commentBody.trim() || sendingComment) && { opacity: 0.5 },
                    ]}
                    delayPressIn={0}
                  >
                    <AppIcon name="Send" size={16} color={c.onAccent} />
                  </TouchableOpacity>
                </View>
              </View>
            </>
          ) : null}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};
