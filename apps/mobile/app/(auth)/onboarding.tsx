import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  ALL_PILLARS,
  DEFAULT_PILLAR_TARGETS,
  HabitPillar,
  MIN_SELECTED_PILLARS,
  PILLAR_LABELS,
  PILLAR_POINTS,
  getErrorMessage,
} from '@getit/shared';
import { BrandLogo } from '../../src/components/BrandLogo';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { LimeBadge } from '../../src/components/LimeBadge';
import { useAuth } from '../../src/context/AuthContext';
import { useLanguage } from '../../src/context/LanguageContext';
import { COLORS } from '../../src/theme/tokens';

const LOCALIZED_UNITS: Record<'en' | 'de', Record<HabitPillar, string>> = {
  en: { movement: 'steps', nutrition: 'checks', sleep: 'hrs', screen_time: 'min' },
  de: { movement: 'Schritte', nutrition: 'Checks', sleep: 'Std.', screen_time: 'Min.' },
};

export default function OnboardingScreen() {
  const router = useRouter();
  const { loading, token, user, completeOnboarding, passwordRecoveryMode } = useAuth();
  const { lang, t } = useLanguage();
  const isDe = lang === 'de';

  const [selected, setSelected] = useState<HabitPillar[]>(['movement', 'nutrition']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={COLORS.lime} />
        </View>
      </SafeAreaView>
    );
  }

  if (passwordRecoveryMode) {
    return <Redirect href="/(auth)/reset-password" />;
  }

  if (!user || !token) {
    return <Redirect href="/(auth)/welcome" />;
  }

  if (user.onboardingCompleted) {
    return <Redirect href="/(tabs)" />;
  }

  const togglePillar = (pillar: HabitPillar) => {
    setSelected((prev) =>
      prev.includes(pillar) ? prev.filter((p) => p !== pillar) : [...prev, pillar]
    );
  };

  const handleFinish = async () => {
    setError(null);
    if (selected.length < MIN_SELECTED_PILLARS) {
      setError(
        isDe
          ? `Bitte wähle mindestens ${MIN_SELECTED_PILLARS} Bereiche aus.`
          : `Please select at least ${MIN_SELECTED_PILLARS} habit pillars.`
      );
      return;
    }
    setBusy(true);
    try {
      await completeOnboarding(selected, DEFAULT_PILLAR_TARGETS);
      router.replace('/(tabs)');
    } catch (e: unknown) {
      setError(
        getErrorMessage(e, isDe ? 'Ziele konnten nicht gespeichert werden.' : 'Failed to save goals')
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 520, alignSelf: 'center', width: '100%' }}>
        <BrandLogo size="md" />
        <View style={{ gap: 6 }}>
          <LimeBadge
            label={
              isDe
                ? `${selected.length} / 4 ausgewählt (min. ${MIN_SELECTED_PILLARS})`
                : `${selected.length} / 4 selected (min ${MIN_SELECTED_PILLARS})`
            }
          />
          <Text style={{ fontSize: 26, fontWeight: '900', color: COLORS.dark }}>
            {t('choosePillarsTitle')}
          </Text>
          <Text style={{ fontSize: 14, color: COLORS.textSecondary }}>
            {t('choosePillarsSubtitle')}
          </Text>
        </View>

        {ALL_PILLARS.map((pillar) => {
          const isSelected = selected.includes(pillar);
          const meta = PILLAR_LABELS[lang][pillar];
          return (
            <Pressable key={pillar} onPress={() => togglePillar(pillar)}>
              <Card
                variant={isSelected ? 'dark' : 'surface'}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text
                      style={{
                        fontSize: 18,
                        fontWeight: '800',
                        color: isSelected ? COLORS.lime : COLORS.dark,
                      }}
                    >
                      {meta.title}
                    </Text>
                    <LimeBadge
                      label={isDe ? `+${PILLAR_POINTS[pillar]} Pkt/Tag` : `+${PILLAR_POINTS[pillar]} pts/day`}
                      variant={isSelected ? 'lime' : 'muted'}
                    />
                  </View>
                  <Text
                    style={{
                      fontSize: 13,
                      color: isSelected ? COLORS.textOnDark : COLORS.textSecondary,
                    }}
                  >
                    {meta.subtitle}
                  </Text>
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: isSelected ? COLORS.sage : COLORS.textSecondary,
                    }}
                  >
                    {isDe ? 'Tagesziel:' : 'Daily goal:'} {DEFAULT_PILLAR_TARGETS[pillar]}{' '}
                    {LOCALIZED_UNITS[lang][pillar]}
                  </Text>
                </View>

                <Ionicons
                  name={isSelected ? 'checkmark-circle' : 'ellipse-outline'}
                  size={28}
                  color={isSelected ? COLORS.lime : COLORS.sage}
                />
              </Card>
            </Pressable>
          );
        })}

        {error && (
          <View style={{ backgroundColor: '#FEE2E2', padding: 12, borderRadius: 14 }}>
            <Text style={{ color: COLORS.danger, fontSize: 13, fontWeight: '700' }}>{error}</Text>
          </View>
        )}

        <Button
          title={t('startEarning')}
          onPress={handleFinish}
          loading={busy}
          disabled={selected.length < MIN_SELECTED_PILLARS}
          variant="lime"
        />
      </ScrollView>
    </SafeAreaView>
  );
}
