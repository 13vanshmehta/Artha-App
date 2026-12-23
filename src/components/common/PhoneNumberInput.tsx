import React, { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Modal,
  FlatList,
  StyleProp,
  TextStyle,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { AppIcon } from '../icons/AppIcon';

export interface CountryDialCode {
  code: string;
  iso: string;
  name: string;
  flag: string;
}

export const COUNTRY_DIAL_CODES: CountryDialCode[] = [
  { code: '+91', iso: 'IN', name: 'India', flag: '🇮🇳' },
  { code: '+1', iso: 'US', name: 'United States / Canada', flag: '🇺🇸' },
  { code: '+44', iso: 'GB', name: 'United Kingdom', flag: '🇬🇧' },
  { code: '+971', iso: 'AE', name: 'United Arab Emirates', flag: '🇦🇪' },
  { code: '+65', iso: 'SG', name: 'Singapore', flag: '🇸🇬' },
  { code: '+61', iso: 'AU', name: 'Australia', flag: '🇦🇺' },
  { code: '+49', iso: 'DE', name: 'Germany', flag: '🇩🇪' },
  { code: '+33', iso: 'FR', name: 'France', flag: '🇫🇷' },
  { code: '+81', iso: 'JP', name: 'Japan', flag: '🇯🇵' },
  { code: '+86', iso: 'CN', name: 'China', flag: '🇨🇳' },
  { code: '+966', iso: 'SA', name: 'Saudi Arabia', flag: '🇸🇦' },
  { code: '+974', iso: 'QA', name: 'Qatar', flag: '🇶🇦' },
  { code: '+60', iso: 'MY', name: 'Malaysia', flag: '🇲🇾' },
  { code: '+62', iso: 'ID', name: 'Indonesia', flag: '🇮🇩' },
  { code: '+66', iso: 'TH', name: 'Thailand', flag: '🇹🇭' },
  { code: '+94', iso: 'LK', name: 'Sri Lanka', flag: '🇱🇰' },
  { code: '+977', iso: 'NP', name: 'Nepal', flag: '🇳🇵' },
  { code: '+880', iso: 'BD', name: 'Bangladesh', flag: '🇧🇩' },
  { code: '+92', iso: 'PK', name: 'Pakistan', flag: '🇵🇰' },
  { code: '+27', iso: 'ZA', name: 'South Africa', flag: '🇿🇦' },
  { code: '+55', iso: 'BR', name: 'Brazil', flag: '🇧🇷' },
  { code: '+52', iso: 'MX', name: 'Mexico', flag: '🇲🇽' },
  { code: '+39', iso: 'IT', name: 'Italy', flag: '🇮🇹' },
  { code: '+34', iso: 'ES', name: 'Spain', flag: '🇪🇸' },
  { code: '+31', iso: 'NL', name: 'Netherlands', flag: '🇳🇱' },
  { code: '+41', iso: 'CH', name: 'Switzerland', flag: '🇨🇭' },
  { code: '+82', iso: 'KR', name: 'South Korea', flag: '🇰🇷' },
];

// Sort longest dial code first for unambiguous prefix matching
const CODES_BY_LENGTH = [...COUNTRY_DIAL_CODES].sort(
  (a, b) => b.code.length - a.code.length,
);

export function splitPhoneNumber(
  raw?: string | null,
  defaultCode = '+91',
): { countryCode: string; nationalNumber: string } {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return { countryCode: defaultCode, nationalNumber: '' };
  }
  if (trimmed.startsWith('+')) {
    const compact = trimmed.replace(/[\s()-]/g, '');
    const matched = CODES_BY_LENGTH.find((c) => compact.startsWith(c.code));
    if (matched) {
      return {
        countryCode: matched.code,
        nationalNumber: compact.slice(matched.code.length),
      };
    }
  }
  return { countryCode: defaultCode, nationalNumber: trimmed };
}

export function combinePhoneNumber(
  countryCode: string,
  nationalNumber: string,
): string {
  const digits = nationalNumber.replace(/\D/g, '');
  if (!digits) return '';
  return `${countryCode}${digits}`;
}

interface PhoneNumberInputProps {
  value: string;
  onChangeText: (fullPhone: string) => void;
  placeholder?: string;
  containerStyle?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
  testID?: string;
}

export const PhoneNumberInput: React.FC<PhoneNumberInputProps> = ({
  value,
  onChangeText,
  placeholder = 'Mobile number',
  containerStyle,
  inputStyle,
  testID,
}) => {
  const { colors: c, isDark } = useTheme();
  const parsed = useMemo(() => splitPhoneNumber(value), [value]);
  const [selectedCode, setSelectedCode] = useState(parsed.countryCode);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (value.trim().startsWith('+')) {
      setSelectedCode(parsed.countryCode);
    }
  }, [value, parsed.countryCode]);

  const activeCountry = useMemo(
    () =>
      COUNTRY_DIAL_CODES.find((item) => item.code === selectedCode) ??
      COUNTRY_DIAL_CODES[0],
    [selectedCode],
  );

  const filteredCountries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return COUNTRY_DIAL_CODES;
    return COUNTRY_DIAL_CODES.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.code.includes(q) ||
        item.iso.toLowerCase().includes(q),
    );
  }, [search]);

  const handleNumberChange = (text: string) => {
    if(text.trim().startsWith('+')){
      onChangeText('+'+text.replace(/\D/g,''));
      return;
    }
    const cleaned = text.replace(/[^\d\s-]/g, '');
    onChangeText(combinePhoneNumber(selectedCode, cleaned));
  };

  const handleSelectCountry = (item: CountryDialCode) => {
    setSelectedCode(item.code);
    setPickerOpen(false);
    setSearch('');
    if (parsed.nationalNumber) {
      onChangeText(combinePhoneNumber(item.code, parsed.nationalNumber));
    }
  };

  const boxBg = isDark ? '#0A0A0C' : '#FFFFFF';
  const borderColor = isDark ? 'rgba(255, 255, 255, 0.14)' : '#DCE3F0';
  const pillShadow = {
    shadowColor: isDark ? '#000000' : '#031D44',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: isDark ? 0 : 0.05,
    shadowRadius: 8,
    elevation: isDark ? 0 : 2,
  };

  return (
    <>
      <View
        style={[
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
          },
          containerStyle,
        ]}
      >
        <TouchableOpacity
          onPress={() => setPickerOpen(true)}
          activeOpacity={0.7}
          style={[
            {
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              height: 48,
              paddingHorizontal: 14,
              borderRadius: 999,
              backgroundColor: boxBg,
              borderWidth: 1,
              borderColor,
            },
            pillShadow,
          ]}
          delayPressIn={0}
        >
          <Text style={{ fontSize: 15 }}>{activeCountry.flag}</Text>
          <Text style={{ fontSize: 14, fontWeight: '600', color: c.textPrimary }}>
            {activeCountry.code}
          </Text>
          <AppIcon name="ChevronDown" size={14} color={c.textMuted} />
        </TouchableOpacity>

        <TextInput
          value={parsed.nationalNumber}
          onChangeText={handleNumberChange}
          placeholder={placeholder}
          placeholderTextColor={c.textMuted}
          keyboardType="phone-pad"
          testID={testID}
          style={[
            {
              flex: 1,
              height: 48,
              paddingHorizontal: 18,
              borderRadius: 999,
              backgroundColor: boxBg,
              borderWidth: 1,
              borderColor,
              fontSize: 14,
              fontWeight: '600',
              color: c.textPrimary,
            },
            pillShadow,
            inputStyle,
          ]}
        />
      </View>

      <Modal
        visible={pickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerOpen(false)}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setPickerOpen(false)}
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.5)',
            justifyContent: 'center',
            padding: 24,
          }}
          delayPressIn={0}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={{
              backgroundColor: isDark ? c.midnightCard : c.card,
              borderRadius: 16,
              maxHeight: '70%',
              padding: 16,
              gap: 12,
            }}
            delayPressIn={0}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: '700', color: c.textPrimary }}>
                Select Country Code
              </Text>
              <TouchableOpacity onPress={() => setPickerOpen(false)} delayPressIn={0}>
                <AppIcon name="X" size={18} color={c.textMuted} />
              </TouchableOpacity>
            </View>

            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search country or code..."
              placeholderTextColor={c.textMuted}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 10,
                borderRadius: 10,
                backgroundColor: boxBg,
                fontSize: 14,
                color: c.textPrimary,
              }}
              autoCapitalize="none"
            />

            <FlatList
              data={filteredCountries}
              keyExtractor={(item) => item.iso}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => {
                const active = item.code === selectedCode;
                return (
                  <TouchableOpacity
                    onPress={() => handleSelectCountry(item)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingVertical: 10,
                      paddingHorizontal: 8,
                      borderRadius: 8,
                      backgroundColor: active ? boxBg : 'transparent',
                    }}
                    delayPressIn={0}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Text style={{ fontSize: 18 }}>{item.flag}</Text>
                      <Text style={{ fontSize: 14, fontWeight: '500', color: c.textPrimary }}>
                        {item.name}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: c.accent }}>
                      {item.code}
                    </Text>
                  </TouchableOpacity>
                );
              }}
            />
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </>
  );
};
