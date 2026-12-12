import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useLanguage } from '../context/LanguageContext';
import { COLORS } from '../theme/tokens';

interface AdBannerProps {
  onUpgradePress?: () => void;
}

export function AdBanner({ onUpgradePress }: AdBannerProps) {
  const { lang, t } = useLanguage();
  const isDe = lang === 'de';

  return (
    <Pressable
      onPress={onUpgradePress}
      style={{
        backgroundColor: '#EDF1E9',
        borderColor: COLORS.border,
        borderWidth: 1,
        borderRadius: 16,
        padding: 12,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.sage, marginBottom: 2 }}>
          {isDe ? 'WERBUNG • KOSTENLOSE VERSION' : 'AD • FREE TIER'}
        </Text>
        <Text style={{ fontSize: 12, color: COLORS.textSecondary, fontWeight: '600' }}>
          {t('sponsoredAdLabel')}
        </Text>
      </View>
      <View
        style={{
          backgroundColor: COLORS.dark,
          paddingHorizontal: 10,
          paddingVertical: 6,
          borderRadius: 999,
          alignItems: 'center',
        }}
      >
        <Text style={{ color: COLORS.lime, fontSize: 11, fontWeight: '700' }}>
          {isDe ? '2,99 €/Mon.' : '€2.99/mo'}
        </Text>
        <Text style={{ color: COLORS.sage, fontSize: 9, fontWeight: '700' }}>
          {isDe ? 'inkl. MwSt.' : 'incl. VAT'}
        </Text>
      </View>
    </Pressable>
  );
}
