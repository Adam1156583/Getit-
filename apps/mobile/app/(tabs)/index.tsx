import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { DailyHabitLog } from '@getit/shared';
import { AdBanner } from '../../src/components/AdBanner';
import { BrandLogo } from '../../src/components/BrandLogo';
import { Card } from '../../src/components/Card';
import { LimeBadge } from '../../src/components/LimeBadge';
import { PillarCard } from '../../src/components/PillarCard';
import { useAuth } from '../../src/context/AuthContext';
import { useLanguage } from '../../src/context/LanguageContext';
import { MockHealthProvider } from '../../src/providers/HealthDataProvider';
import { api } from '../../src/services/api';
import { COLORS } from '../../src/theme/tokens';

export default function HomeScreen() {
  const router = useRouter();
  const { token, user, setUser } = useAuth();
  const { lang, toggleLang, t } = useLanguage();

  const [logs, setLogs] = useState<DailyHabitLog[]>([]);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const loadToday = useCallback(async () => {
    if (!token) return;
    const res = await api.getTodayHabits(token);
    setLogs(res.logs);
    setUser(res.user);
  }, [token, setUser]);

  useEffect(() => {
    loadToday().catch(() => {});
  }, [loadToday]);

  if (!user || !token) {
    return <Redirect href="/(auth)/welcome" />;
  }
  if (!user.onboardingCompleted) {
    return <Redirect href="/(auth)/onboarding" />;
  }

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await loadToday();
    } finally {
      setRefreshing(false);
    }
  };

  const showRewardToast = (points: number) => {
    if (points > 0) {
      setBannerMsg(`+${points} pts earned! Keep your streak going.`);
      setTimeout(() => setBannerMsg(null), 3500);
    }
  };

  const handleAddSteps = async () => {
    setBusy(true);
    try {
      const res = await api.syncHabit(token, {
        pillar: 'movement',
        value: 1000,
        mode: 'increment',
        source: 'manual',
      });
      setLogs((prev) => prev.map((l) => (l.pillar === 'movement' ? res.log : l)));
      setUser(res.user);
      showRewardToast(res.pointsEarned);
    } finally {
      setBusy(false);
    }
  };

  const handleSyncProvider = async (pillar: 'movement' | 'sleep' | 'screen_time', platform: 'apple' | 'google') => {
    setBusy(true);
    try {
      const provider = new MockHealthProvider(platform);
      const snap = await provider.readDailySnapshot();
      const value =
        pillar === 'movement'
          ? snap.steps
          : pillar === 'sleep'
            ? snap.sleepHours
            : snap.screenTimeMinutes;
      const res = await api.syncHabit(token, {
        pillar,
        value,
        mode: 'set',
        source: snap.source,
      });
      setLogs((prev) => prev.map((l) => (l.pillar === pillar ? res.log : l)));
      setUser(res.user);
      showRewardToast(res.pointsEarned);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleNutritionItem = async (itemId: string) => {
    const nutLog = logs.find((l) => l.pillar === 'nutrition');
    const existing = nutLog?.checkedItems ?? [];
    const next = existing.includes(itemId)
      ? existing.filter((i) => i !== itemId)
      : [...existing, itemId];
    setBusy(true);
    try {
      const res = await api.checkinHabit(token, {
        pillar: 'nutrition',
        checkedItems: next,
      });
      setLogs((prev) => prev.map((l) => (l.pillar === 'nutrition' ? res.log : l)));
      setUser(res.user);
      showRewardToast(res.pointsEarned);
    } finally {
      setBusy(false);
    }
  };

  const handleDirectCheckin = async (pillar: 'sleep' | 'screen_time', value: number) => {
    setBusy(true);
    try {
      const res = await api.checkinHabit(token, { pillar, value });
      setLogs((prev) => prev.map((l) => (l.pillar === pillar ? res.log : l)));
      setUser(res.user);
      showRewardToast(res.pointsEarned);
    } finally {
      setBusy(false);
    }
  };

  const completedCount = logs.filter((l) => l.completed).length;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 640, alignSelf: 'center', width: '100%' }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
      >
        {/* Header */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View>
            <BrandLogo size="md" />
            <Text style={{ fontSize: 12, color: COLORS.textSecondary, fontWeight: '600' }}>
              Hi {user.displayName} • EU-GDPR ({user.euRegion})
            </Text>
          </View>
          <Pressable
            onPress={toggleLang}
            style={{ backgroundColor: COLORS.dark, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 }}
          >
            <Text style={{ color: COLORS.lime, fontWeight: '700', fontSize: 12 }}>
              {lang.toUpperCase()}
            </Text>
          </Pressable>
        </View>

        {/* Points & Streak Hero */}
        <Card variant="dark" style={{ gap: 14 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={{ color: COLORS.sage, fontSize: 12, fontWeight: '700', textTransform: 'uppercase' }}>
                {t('pointsBalance')}
              </Text>
              <Text style={{ color: COLORS.lime, fontSize: 38, fontWeight: '900', letterSpacing: -1 }}>
                {user.pointsBalance.toLocaleString()} pts
              </Text>
            </View>
            <Pressable
              onPress={() => router.push('/(tabs)/rewards')}
              style={{
                backgroundColor: COLORS.lime,
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderRadius: 999,
              }}
            >
              <Text style={{ color: COLORS.dark, fontWeight: '800', fontSize: 13 }}>{t('redeemNow')} →</Text>
            </Pressable>
          </View>

          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
            <View style={pillStatStyle}>
              <Ionicons name="flame" size={16} color={COLORS.lime} />
              <Text style={{ color: COLORS.textOnDark, fontWeight: '700', fontSize: 13 }}>
                {user.streakCount} {t('dailyStreak')}
              </Text>
            </View>
            <View style={pillStatStyle}>
              <Ionicons name="snow" size={16} color={COLORS.lime} />
              <Text style={{ color: COLORS.textOnDark, fontWeight: '700', fontSize: 13 }}>
                {user.streakFreezesRemaining} {t('freezesLeft')}
              </Text>
            </View>
            <LimeBadge
              label={`${completedCount}/${logs.length} done`}
              variant="lime"
            />
          </View>
        </Card>

        {bannerMsg && (
          <View style={{ backgroundColor: COLORS.lime, padding: 12, borderRadius: 14 }}>
            <Text style={{ color: COLORS.dark, fontWeight: '800', fontSize: 13 }}>{bannerMsg}</Text>
          </View>
        )}

        {/* Free tier AdBanner (hidden automatically for Premium users) */}
        {!user.adFree && (
          <AdBanner onUpgradePress={() => router.push('/(tabs)/profile')} />
        )}

        {/* Today's 4-Pillar Habits */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 19, fontWeight: '900', color: COLORS.dark }}>{t('todayHabits')}</Text>
          <LimeBadge label={t('noCalorieBadge')} variant="muted" />
        </View>

        {logs.map((log) => (
          <PillarCard
            key={log.id}
            log={log}
            busy={busy}
            onAddSteps={handleAddSteps}
            onSyncProvider={(platform) => {
              if (log.pillar === 'movement' || log.pillar === 'sleep' || log.pillar === 'screen_time') {
                handleSyncProvider(log.pillar, platform);
              }
            }}
            onToggleNutritionItem={handleToggleNutritionItem}
            onAdjustSleep={(hrs) => handleDirectCheckin('sleep', hrs)}
            onLogScreenTime={(mins) => handleDirectCheckin('screen_time', mins)}
          />
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const pillStatStyle = {
  flexDirection: 'row' as const,
  alignItems: 'center' as const,
  gap: 6,
  backgroundColor: '#1D2E23',
  paddingHorizontal: 10,
  paddingVertical: 6,
  borderRadius: 999,
};
