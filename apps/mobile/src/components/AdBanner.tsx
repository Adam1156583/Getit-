import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useLanguage } from '../context/LanguageContext';
import { COLORS } from '../theme/tokens';

interface AdBannerProps {
  onUpgradePress?: () => void;
}

export function AdBanner({ onUpgradePress }: AdBannerProps) {
  const { t } = useLanguage();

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
        <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.sage, marginBottom: 2 }}>
          AD • FREE TIER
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
        }}
      >
        <Text style={{ color: COLORS.lime, fontSize: 11, fontWeight: '700' }}>
          €2.99/mo
        </Text>
      </View>
    </Pressable>
  );
}
