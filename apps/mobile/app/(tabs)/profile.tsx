import React from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLanguage } from '../../src/context/LanguageContext';
import { COLORS } from '../../src/theme/tokens';

export default function ProfilePlaceholder() {
  const { t } = useLanguage();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas, padding: 20 }}>
      <View>
        <Text style={{ fontSize: 22, fontWeight: '800', color: COLORS.dark }}>{t('tabProfile')}</Text>
      </View>
    </SafeAreaView>
  );
}
