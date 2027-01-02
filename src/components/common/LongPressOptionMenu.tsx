import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { BottomSheetModal } from './BottomSheetModal';
import { useTheme } from '../../context/ThemeContext';
import { AppIcon, AppIconName } from '../icons/AppIcon';

export interface LongPressMenuItem {
  key: string;
  label: string;
  icon: AppIconName;
  variant?: 'primary' | 'default' | 'danger';
  onPress: () => void;
}

interface LongPressOptionMenuProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  leadingElement?: React.ReactNode;
  items: LongPressMenuItem[];
  onClose: () => void;
}

export const LongPressOptionMenu: React.FC<LongPressOptionMenuProps> = ({
  visible,
  title,
  subtitle,
  leadingElement,
  items,
  onClose,
}) => {
  const { isDark, colors: c } = useTheme();

  return (
    <BottomSheetModal
      visible={visible}
      onClose={onClose}
      height="auto"
      maxHeight="60%"
    >
      <View style={{ padding: 20, gap: 12 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingBottom: 6,
          }}
        >
          {leadingElement}
          <View style={{ flex: 1, gap: 2 }}>
            <Text
              style={{
                fontSize: 16,
                fontWeight: '800',
                color: c.textPrimary,
              }}
              numberOfLines={1}
            >
              {title}
            </Text>
            {Boolean(subtitle) ? (
              <Text
                style={{
                  fontSize: 13,
                  lineHeight: 19,
                  color: c.textMuted,
                }}
                numberOfLines={8}
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
        </View>

        {items.map((item) => {
          const isPrimary = item.variant === 'primary';
          const isDanger = item.variant === 'danger';
          const rowBg = isDanger
            ? isDark
              ? 'rgba(239, 68, 68, 0.12)'
              : '#FEE2E2'
            : isDark
              ? c.midnightSubtle
              : c.backgroundSecondary;
          const rowColor = isDanger
            ? c.negative
            : isPrimary
              ? c.accent
              : c.textPrimary;

          return (
            <TouchableOpacity
              key={item.key}
              activeOpacity={0.85}
              onPress={() => {
                onClose();
                item.onPress();
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingVertical: 13,
                paddingHorizontal: 14,
                borderRadius: 12,
                backgroundColor: rowBg,
              }}
              delayPressIn={0}
            >
              <AppIcon name={item.icon} size={18} color={rowColor} />
              <Text
                style={{
                  fontSize: 15,
                  fontWeight: isDanger || isPrimary ? '700' : '600',
                  color: rowColor,
                }}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </BottomSheetModal>
  );
};
