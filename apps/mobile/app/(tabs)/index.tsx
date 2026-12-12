import React from 'react';
import { ScrollView, Text, View, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BrandLogo } from '../../src/components/BrandLogo';
import { Card } from '../../src/components/Card';
import { LimeBadge } from '../../src/components/LimeBadge';
import { ProgressRing } from '../../src/components/ProgressRing';
import { useLanguage } from '../../src/context/LanguageContext';
import { COLORS } from '../../src/theme/tokens';

export default function HomePlaceholderScreen() {
  const { lang, toggleLang, t } = useLanguage();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <BrandLogo size="md" />
          <Pressable
            onPress={toggleLang}
            style={{
              backgroundColor: COLORS.dark,
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 999,
            }}
          >
            <Text style={{ color: COLORS.lime, fontWeight: '700', fontSize: 12 }}>
              {lang.toUpperCase()}
            </Text>
          </Pressable>
        </View>

        <Card variant="dark">
          <LimeBadge label={t('freeBadge')} />
          <Text style={{ color: COLORS.textOnDark, fontSize: 22, fontWeight: '800', marginTop: 12 }}>
            {t('tagline')}
          </Text>
          <Text style={{ color: COLORS.sage, fontSize: 14, marginTop: 6 }}>
            {t('subTagline')}
          </Text>
        </Card>

        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View>
              <Text style={{ fontSize: 16, fontWeight: '700', color: COLORS.dark }}>
                {t('todayHabits')}
              </Text>
              <Text style={{ fontSize: 13, color: COLORS.textSecondary, marginTop: 4 }}>
                {t('noCalorieBadge')}
              </Text>
            </View>
            <ProgressRing progress={0.68} />
          </View>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
