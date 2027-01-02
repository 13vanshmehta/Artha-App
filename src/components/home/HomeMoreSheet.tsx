import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { getSurfaces } from '../../theme/surfaces';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { AppIcon, AppIconName } from '../icons/AppIcon';

export interface HomeMoreAction {
  label: string;
  hint: string;
  icon: AppIconName;
  onPress: () => void;
}

interface HomeMoreSheetProps {
  visible: boolean;
  isDark: boolean;
  actions: HomeMoreAction[];
  onClose: () => void;
}

/** iOS cannot open one sheet while another is still closing. */
const SHEET_CLOSE_MS = 340;

export const HomeMoreSheet: React.FC<HomeMoreSheetProps> = ({ visible, isDark, actions, onClose }) => {
  const s = getSurfaces(isDark);
  return (
    <BottomSheetModal visible={visible} onClose={onClose}>
      <View style={styles.body}>
        <Text style={[styles.title, { color: s.ink }]}>More</Text>
        <View style={[styles.list, { backgroundColor: s.card }]}>
          {actions.map((action, i) => (
            <TouchableOpacity
              key={action.label}
              style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: s.hairline }]}
              activeOpacity={0.7}
              onPress={() => {
                onClose();
                setTimeout(action.onPress, SHEET_CLOSE_MS);
              }}
              accessibilityRole="button"
              accessibilityLabel={action.label}
            >
              <View style={[styles.icon, { backgroundColor: s.panel }]}>
                <AppIcon name={action.icon} size={20} color={s.ink} />
              </View>
              <View style={styles.text}>
                <Text style={[styles.label, { color: s.ink }]}>{action.label}</Text>
                <Text style={[styles.hint, { color: s.muted }]}>{action.hint}</Text>
              </View>
              <AppIcon name="ChevronRight" size={18} color={s.muted} />
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </BottomSheetModal>
  );
};

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 12 },
  title: { fontSize: 20, fontWeight: '700', textAlign: 'center', marginBottom: 14 },
  list: { borderRadius: 26, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 68 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1 },
  label: { fontSize: 16, fontWeight: '600' },
  hint: { fontSize: 13, marginTop: 1 },
});
