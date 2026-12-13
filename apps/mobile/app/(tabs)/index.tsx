import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  DailyHabitLog,
  STREAK_MILESTONE_BONUS,
  STREAK_MILESTONE_INTERVAL,
  SponsoredChallengeWithState,
  WeeklyHabitSummary,
  getTimeOfDayGreeting,
} from '@getit/shared';
import { AdBanner } from '../../src/components/AdBanner';
import { BrandLogo } from '../../src/components/BrandLogo';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { LimeBadge } from '../../src/components/LimeBadge';
import { PillarCard } from '../../src/components/PillarCard';
import { SkeletonCard } from '../../src/components/SkeletonCard';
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
  const [challenges, setChallenges] = useState<SponsoredChallengeWithState[]>([]);
  const [weeklySummary, setWeeklySummary] = useState<WeeklyHabitSummary | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const loadToday = useCallback(async () => {
    if (!token) return;
    const [habitRes, chalRes, summaryRes] = await Promise.all([
      api.getTodayHabits(),
      api.getActiveChallenges(),
      api.getWeeklySummary(),
    ]);
    setLogs(habitRes.logs);
    setUser(habitRes.user);
    setChallenges(chalRes.challenges);
    setWeeklySummary(summaryRes);
    setErrorMsg(null);
    setInitialLoading(false);
  }, [token, setUser]);

  useFocusEffect(
    useCallback(() => {
      loadToday().catch((err: unknown) => {
        setInitialLoading(false);
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load daily habits');
      });
    }, [loadToday])
  );

  if (!user || !token) {
    return <Redirect href="/(auth)/welcome" />;
  }
  if (!user.onboardingCompleted) {
    return <Redirect href="/(auth)/onboarding" />;
  }

  const handleRefresh = async () => {
    setRefreshing(true);
    setErrorMsg(null);
    try {
      await loadToday();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to refresh daily habits');
    } finally {
      setRefreshing(false);
    }
  };

  const showRewardToast = (points: number) => {
    if (points > 0) {
      setBannerMsg(
        lang === 'de'
          ? `+${points} Punkte erhalten! Bleib an deiner Serie dran.`
          : `+${points} pts earned! Keep your streak going.`
      );
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setBannerMsg(null), 3500);
    }
  };

  const handleAddSteps = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.syncHabit({
        pillar: 'movement',
        value: 1000,
        mode: 'increment',
        source: 'manual',
      });
      setLogs((prev) => prev.map((l) => (l.pillar === 'movement' ? res.log : l)));
      setUser(res.user);
      showRewardToast(res.pointsEarned);
      api.getActiveChallenges().then((c) => { if (mountedRef.current) setChallenges(c.challenges); }).catch(() => {});
      api.getWeeklySummary().then((s) => { if (mountedRef.current) setWeeklySummary(s); }).catch(() => {});
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update steps');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncProvider = async (pillar: 'movement' | 'sleep' | 'screen_time', platform: 'apple' | 'google') => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const provider = new MockHealthProvider(platform);
      const snap = await provider.readDailySnapshot();
      const value =
        pillar === 'movement'
          ? snap.steps
          : pillar === 'sleep'
            ? snap.sleepHours
            : snap.screenTimeMinutes;
      const res = await api.syncHabit({
        pillar,
        value,
        mode: 'set',
        source: snap.source,
      });
      setLogs((prev) => prev.map((l) => (l.pillar === pillar ? res.log : l)));
      setUser(res.user);
      showRewardToast(res.pointsEarned);
      api.getActiveChallenges().then((c) => { if (mountedRef.current) setChallenges(c.challenges); }).catch(() => {});
      api.getWeeklySummary().then((s) => { if (mountedRef.current) setWeeklySummary(s); }).catch(() => {});
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sync health data');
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
    setErrorMsg(null);
    try {
      const res = await api.checkinHabit({
        pillar: 'nutrition',
        checkedItems: next,
      });
      setLogs((prev) => prev.map((l) => (l.pillar === 'nutrition' ? res.log : l)));
      setUser(res.user);
      showRewardToast(res.pointsEarned);
      api.getActiveChallenges().then((c) => { if (mountedRef.current) setChallenges(c.challenges); }).catch(() => {});
      api.getWeeklySummary().then((s) => { if (mountedRef.current) setWeeklySummary(s); }).catch(() => {});
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save nutrition check-in');
    } finally {
      setBusy(false);
    }
  };

  const handleDirectCheckin = async (pillar: 'sleep' | 'screen_time', value: number) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.checkinHabit({ pillar, value });
      setLogs((prev) => prev.map((l) => (l.pillar === pillar ? res.log : l)));
      setUser(res.user);
      showRewardToast(res.pointsEarned);
      api.getActiveChallenges().then((c) => { if (mountedRef.current) setChallenges(c.challenges); }).catch(() => {});
      api.getWeeklySummary().then((s) => { if (mountedRef.current) setWeeklySummary(s); }).catch(() => {});
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save habit check-in');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinChallenge = async (challengeId: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.joinSponsoredChallenge(challengeId);
      const chalRes = await api.getActiveChallenges();
      setChallenges(chalRes.challenges);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to join challenge');
    } finally {
      setBusy(false);
    }
  };

  const handleClaimChallenge = async (challengeId: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.claimSponsoredChallenge(challengeId);
      setUser(res.user);
      showRewardToast(res.bonusAwarded);
      const chalRes = await api.getActiveChallenges();
      setChallenges(chalRes.challenges);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to claim challenge bonus');
    } finally {
      setBusy(false);
    }
  };

  const completedCount = logs.filter((l) => l.completed).length;
  const allTodayDone = logs.length > 0 && completedCount === logs.length;
  const milestoneRemainder = user.streakCount % STREAK_MILESTONE_INTERVAL;
  const milestoneStep =
    user.streakCount > 0 && milestoneRemainder === 0
      ? STREAK_MILESTONE_INTERVAL
      : milestoneRemainder;
  const milestonePct = Math.round((milestoneStep / STREAK_MILESTONE_INTERVAL) * 100);
  const greeting = getTimeOfDayGreeting(lang);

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
              {greeting}, {user.displayName} • EU-GDPR ({user.euRegion})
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

          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ color: COLORS.sage, fontSize: 11, fontWeight: '700' }}>
                {lang === 'de'
                  ? `Serien-Meilenstein (${milestoneStep}/${STREAK_MILESTONE_INTERVAL} Tage)`
                  : `Streak Milestone (Day ${milestoneStep}/${STREAK_MILESTONE_INTERVAL})`}
              </Text>
              <Text style={{ color: COLORS.lime, fontSize: 11, fontWeight: '800' }}>
                +{STREAK_MILESTONE_BONUS} pts bonus
              </Text>
            </View>
            <View style={{ height: 8, borderRadius: 999, backgroundColor: '#1D2E23', overflow: 'hidden' }}>
              <View style={{ height: '100%', width: `${milestonePct}%`, backgroundColor: COLORS.lime, borderRadius: 999 }} />
            </View>
          </View>
        </Card>

        {allTodayDone && (
          <View
            style={{
              backgroundColor: '#EEF8DC',
              borderWidth: 1,
              borderColor: COLORS.lime,
              padding: 12,
              borderRadius: 16,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <Ionicons name="trophy" size={20} color={COLORS.dark} />
            <Text style={{ flex: 1, color: COLORS.dark, fontWeight: '800', fontSize: 13 }}>
              {lang === 'de'
                ? 'Alle heutigen Ziele geschafft! Schau bei den Prämien oder Challenges vorbei.'
                : 'All daily goals completed! Check Marketplace rewards or Sponsored Challenges.'}
            </Text>
          </View>
        )}

        {bannerMsg && (
          <View style={{ backgroundColor: COLORS.lime, padding: 12, borderRadius: 14 }}>
            <Text style={{ color: COLORS.dark, fontWeight: '800', fontSize: 13 }}>{bannerMsg}</Text>
          </View>
        )}

        {errorMsg && (
          <View style={{ backgroundColor: '#FEE2E2', padding: 12, borderRadius: 14 }}>
            <Text style={{ color: '#B91C1C', fontWeight: '700', fontSize: 13 }}>{errorMsg}</Text>
          </View>
        )}

        {/* Free tier AdBanner (hidden automatically for Premium users) */}
        {!user.adFree && (
          <AdBanner onUpgradePress={() => router.push('/(tabs)/profile')} />
        )}

        {/* 7-Day Consistency Tracker */}
        {weeklySummary && (
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: COLORS.dark }}>
                {lang === 'de' ? '7-Tage Konsistenz' : '7-Day Consistency'}
              </Text>
              <LimeBadge
                label={`${weeklySummary.consistencyPct}% • ${weeklySummary.activeDays}/7`}
                variant="dark"
              />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 6 }}>
              {weeklySummary.days.map((day) => {
                const isActive = day.completedPillars > 0;
                const isFull = day.completedPillars >= day.totalPillars;
                return (
                  <View key={day.date} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                    <View
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 17,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: isFull
                          ? COLORS.lime
                          : isActive
                            ? '#DDF89C'
                            : '#F0F3EC',
                        borderWidth: isActive ? 1.5 : 1,
                        borderColor: isActive ? COLORS.dark : COLORS.border,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '900', color: COLORS.dark }}>
                        {isActive ? `${day.completedPillars}` : '–'}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 10, fontWeight: '700', color: COLORS.textSecondary }}>
                      {day.date.slice(5)}
                    </Text>
                  </View>
                );
              })}
            </View>
            <Text style={{ fontSize: 12, color: COLORS.textSecondary, fontWeight: '600' }}>
              {lang === 'de'
                ? `+${weeklySummary.totalWeeklyPoints} Pkt in den letzten 7 Tagen gesammelt`
                : `+${weeklySummary.totalWeeklyPoints} pts earned across the last 7 days`}
            </Text>
          </Card>
        )}

        {/* Today's 4-Pillar Habits */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 19, fontWeight: '900', color: COLORS.dark }}>{t('todayHabits')}</Text>
          <LimeBadge label={t('noCalorieBadge')} variant="muted" />
        </View>

        {initialLoading && logs.length === 0 ? (
          <>
            <SkeletonCard />
            <SkeletonCard />
          </>
        ) : (
          logs.map((log) => (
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
          ))
        )}

        {/* Partner Sponsored Challenges */}
        {challenges.length > 0 && (
          <View style={{ gap: 12, marginTop: 6 }}>
            <Text style={{ fontSize: 19, fontWeight: '900', color: COLORS.dark }}>
              {lang === 'de' ? 'Gesponserte Challenges' : 'Sponsored Challenges'}
            </Text>
            {challenges.map((chal) => (
              <Card key={chal.id} style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <LimeBadge label={chal.partnerName} variant="dark" />
                    <LimeBadge
                      label={lang === 'de' ? 'Anzeige / Gesponsert' : 'Sponsored'}
                      variant="muted"
                    />
                  </View>
                  <LimeBadge label={`+${chal.bonusPoints} pts`} variant="lime" />
                </View>
                <Text style={{ fontSize: 16, fontWeight: '800', color: COLORS.dark }}>{chal.title}</Text>
                <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>{chal.goalDescription}</Text>
                <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.sage }}>
                  {chal.participantsCount} participants • Pillar: {chal.pillar}
                </Text>
                {chal.completed ? (
                  <LimeBadge label="Bonus Claimed ✓" variant="lime" />
                ) : !chal.joined ? (
                  <Button
                    title={lang === 'de' ? 'Challenge beitreten' : 'Join Challenge'}
                    onPress={() => handleJoinChallenge(chal.id)}
                    disabled={busy}
                    variant="dark"
                  />
                ) : (
                  <Button
                    title={
                      chal.eligibleToClaim
                        ? `Claim +${chal.bonusPoints} pts`
                        : `Complete today's ${chal.pillar} goal to claim`
                    }
                    onPress={() => handleClaimChallenge(chal.id)}
                    disabled={busy || !chal.eligibleToClaim}
                    variant="lime"
                  />
                )}
              </Card>
            ))}
          </View>
        )}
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
