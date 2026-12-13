import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  ALL_PILLARS,
  HabitPillar,
  MIN_SELECTED_PILLARS,
  PILLAR_LABELS,
  PillarTargets,
  PointsLedgerEntry,
  SubscriptionTier,
  TIER_CONFIG,
  WeeklyHabitSummary,
  evaluateUserBadges,
  formatUtcDateKey,
  isValidReferralCode,
  normalizeReferralCode,
} from '@getit/shared';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { LimeBadge } from '../../src/components/LimeBadge';
import { useAuth } from '../../src/context/AuthContext';
import { useLanguage } from '../../src/context/LanguageContext';
import { api } from '../../src/services/api';
import { scheduleDailyHabitReminder } from '../../src/services/notifications';
import { subscriptionService } from '../../src/services/subscriptionService';
import { COLORS } from '../../src/theme/tokens';

export default function ProfileScreen() {
  const router = useRouter();
  const { token, user, setUser, logout } = useAuth();
  const { lang, toggleLang, t } = useLanguage();

  const [ledger, setLedger] = useState<PointsLedgerEntry[]>([]);
  const [exportFullJson, setExportFullJson] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [referralCode, setReferralCode] = useState<string | null>(user?.referralCode ?? null);
  const [referralsCount, setReferralsCount] = useState(0);
  const [weeklySummary, setWeeklySummary] = useState<WeeklyHabitSummary | null>(null);
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'earned' | 'spent'>('all');
  const [friendCodeInput, setFriendCodeInput] = useState('');
  const [editDisplayName, setEditDisplayName] = useState(user?.displayName ?? '');
  const [editPillars, setEditPillars] = useState<HabitPillar[]>(user?.selectedPillars ?? ['movement', 'nutrition']);
  const [editTargets, setEditTargets] = useState<PillarTargets>(
    user?.pillarTargets ?? { movement: 8000, nutrition: 3, sleep: 7.5, screen_time: 180 }
  );

  const selectedPillarsKey = user?.selectedPillars.join(',') ?? '';
  const pillarTargetsKey = user ? JSON.stringify(user.pillarTargets) : '';

  useEffect(() => {
    if (user?.displayName !== undefined) {
      setEditDisplayName(user.displayName);
    }
  }, [user?.id, user?.displayName]);

  useEffect(() => {
    if (user) {
      setEditPillars(user.selectedPillars);
      setEditTargets(user.pillarTargets);
    }
    // Sync only when server preferences or user identity change, preserving unsaved form edits
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, selectedPillarsKey, pillarTargetsKey]);

  const loadLedger = useCallback(async () => {
    if (!user?.id) return;
    const [res, refStats, weekly] = await Promise.all([
      api.getLedger(user.id),
      api.getReferralStats().catch(() => null),
      api.getWeeklySummary().catch(() => null),
    ]);
    setLedger(res.entries);
    if (refStats) {
      setReferralCode(refStats.referralCode);
      setReferralsCount(refStats.referralsCount);
    }
    if (weekly) {
      setWeeklySummary(weekly);
    }
  }, [user?.id]);

  const badges = useMemo(() => {
    if (!user) return [];
    const redemptionsCount = ledger.filter(
      (e) => e.type === 'voucher_redemption' || e.type === 'charity_donation'
    ).length;
    return evaluateUserBadges({
      streakCount: user.streakCount,
      longestStreak: user.longestStreak,
      pointsBalance: user.pointsBalance,
      clubId: user.clubId,
      referralsCount,
      selectedPillarsCount: user.selectedPillars.length,
      redemptionsCount,
      weeklyActiveDays: weeklySummary?.activeDays ?? 0,
    });
  }, [user, ledger, referralsCount, weeklySummary]);

  const unlockedBadgesCount = badges.filter((b) => b.unlocked).length;
  const totalEarned = ledger.filter((e) => e.delta > 0).reduce((sum, e) => sum + e.delta, 0);
  const totalSpent = ledger.filter((e) => e.delta < 0).reduce((sum, e) => sum + Math.abs(e.delta), 0);
  const filteredLedger = useMemo(() => {
    if (ledgerFilter === 'earned') return ledger.filter((e) => e.delta > 0);
    if (ledgerFilter === 'spent') return ledger.filter((e) => e.delta < 0);
    return ledger;
  }, [ledger, ledgerFilter]);

  useFocusEffect(
    useCallback(() => {
      loadLedger().catch(() => {});
    }, [loadLedger, user?.pointsBalance])
  );

  if (!user || !token) {
    return <Redirect href="/(auth)/welcome" />;
  }
  if (!user.onboardingCompleted) {
    return <Redirect href="/(auth)/onboarding" />;
  }

  const handleUseFreeze = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await api.useStreakFreeze();
      setUser(res.user);
      setStatusMsg('Streak freeze activated for today!');
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Unable to use streak freeze');
    } finally {
      setBusy(false);
    }
  };

  const handleSubscriptionChange = async (tier: SubscriptionTier) => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const updatedUser = await subscriptionService.purchaseTier(tier);
      setUser(updatedUser);
      setStatusMsg(
        tier === 'free'
          ? lang === 'de'
            ? 'Abo erfolgreich gekündigt (§ 312k BGB). Dein Konto nutzt wieder die kostenlose Basis-Version.'
            : 'Subscription cancelled (§ 312k BGB). Your account has been switched back to the Free tier.'
          : `Plan switched to ${TIER_CONFIG[tier].label} (${subscriptionService.providerName})`
      );
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Unable to switch subscription tier');
    } finally {
      setBusy(false);
    }
  };

  const handleRestorePurchases = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const restored = await subscriptionService.restorePurchases(user.id);
      setUser(restored);
      setStatusMsg(
        lang === 'de'
          ? `Käufe synchronisiert: Aktiver Tarif ist ${TIER_CONFIG[restored.tier].label}.`
          : `Purchases synced: Active plan is ${TIER_CONFIG[restored.tier].label}.`
      );
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Unable to restore purchases');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDisplayName = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await api.updateDisplayName(editDisplayName);
      setUser(res.user);
      setStatusMsg(
        lang === 'de'
          ? 'Anzeigename gemäß Art. 16 DSGVO berichtigt!'
          : 'Display name updated (GDPR Art. 16 Rectification)!'
      );
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Unable to update display name');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeAllHealth = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await api.revokeAllHealthConsents();
      setUser(res.user);
      setStatusMsg(
        lang === 'de'
          ? 'Alle Gesundheitsdaten-Einwilligungen widerrufen (Art. 7 Abs. 3 DSGVO).'
          : 'All health-data permissions revoked with immediate effect (GDPR Art. 7(3)).'
      );
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Unable to revoke health permissions');
    } finally {
      setBusy(false);
    }
  };

  const handleReminderUpdate = async (enabled: boolean, timeHHMM: string) => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await api.updateReminderSettings(user.id, enabled, timeHHMM);
      setUser(res.user);
      const notif = await scheduleDailyHabitReminder(enabled, timeHHMM, lang);
      setStatusMsg(notif.message);
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Unable to update reminder settings');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePillarEdit = (p: HabitPillar) => {
    setEditPillars((prev) =>
      prev.includes(p) ? prev.filter((item) => item !== p) : [...prev, p]
    );
  };

  const handleSaveHabitPreferences = async () => {
    if (editPillars.length < MIN_SELECTED_PILLARS) {
      setErrorMsg(`Select at least ${MIN_SELECTED_PILLARS} habit pillars.`);
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await api.updateHabitPreferences(editPillars, editTargets);
      setUser(res.user);
      await loadLedger().catch(() => {});
      setStatusMsg(lang === 'de' ? 'Tagesziele gespeichert!' : 'Habit pillars & daily targets updated!');
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Unable to save habit preferences');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePermission = async (pillar: keyof typeof user.healthPermissions, value: boolean) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const next = { ...user.healthPermissions, [pillar]: value };
      const res = await api.updateGdprPermissions(user.id, next);
      setUser(res.user);
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Unable to update health permission');
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const data = await api.exportGdprData();
      setExportFullJson(JSON.stringify(data, null, 2));
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Unable to export GDPR data');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadExportJson = () => {
    if (!exportFullJson || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const blob = new Blob([exportFullJson], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `getit-gdpr-export-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyExportJson = async () => {
    if (!exportFullJson || Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(exportFullJson);
      setStatusMsg(lang === 'de' ? 'Vollständiger DSGVO-Export kopiert!' : 'Full GDPR JSON copied to clipboard!');
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Clipboard copy failed');
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.deleteAccount();
      await logout();
      router.replace('/(auth)/welcome');
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Unable to delete account');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyReferralCode = async () => {
    if (!referralCode || Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(referralCode);
      setStatusMsg(lang === 'de' ? 'Einladungscode kopiert!' : 'Referral code copied!');
    } catch {
      setErrorMsg('Clipboard copy failed');
    }
  };

  const handleApplyReferralCode = async () => {
    const normalized = normalizeReferralCode(friendCodeInput);
    if (!isValidReferralCode(normalized)) {
      setErrorMsg(
        lang === 'de'
          ? 'Bitte einen gültigen Code im Format GETIT-XXXXXX eingeben.'
          : 'Please enter a valid code in GETIT-XXXXXX format.'
      );
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await api.applyReferralCode(normalized);
      setUser(res.user);
      setFriendCodeInput('');
      await loadLedger();
      setStatusMsg(
        lang === 'de'
          ? `+${res.bonusAwarded} Pkt Empfehlungsbonus erhalten (${res.referrerName})!`
          : `+${res.bonusAwarded} pts referral bonus earned from ${res.referrerName}!`
      );
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Unable to apply referral code');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    router.replace('/(auth)/welcome');
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 640, alignSelf: 'center', width: '100%' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View>
            <Text style={{ fontSize: 24, fontWeight: '900', color: COLORS.dark }}>{user.displayName}</Text>
            <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>
              {user.email} • 16+ Verified • {user.euRegion}
            </Text>
          </View>
          <Pressable
            onPress={toggleLang}
            style={{ backgroundColor: COLORS.dark, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999 }}
          >
            <Text style={{ color: COLORS.lime, fontWeight: '700', fontSize: 12 }}>
              {t('language')}: {lang.toUpperCase()}
            </Text>
          </Pressable>
        </View>

        {statusMsg && (
          <View style={{ backgroundColor: COLORS.lime, padding: 12, borderRadius: 14 }}>
            <Text style={{ color: COLORS.dark, fontWeight: '800', fontSize: 13 }}>{statusMsg}</Text>
          </View>
        )}

        {errorMsg && (
          <View style={{ backgroundColor: '#FEE2E2', padding: 12, borderRadius: 14 }}>
            <Text style={{ color: '#B91C1C', fontWeight: '700', fontSize: 13 }}>{errorMsg}</Text>
          </View>
        )}

        {/* Streak & Freezes */}
        {(() => {
          const protectedToday = user.lastCompletedDate === formatUtcDateKey();
          return (
            <Card variant="dark" style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View>
                  <Text style={{ color: COLORS.sage, fontSize: 12, fontWeight: '700' }}>STREAK PROTECTION</Text>
                  <Text style={{ color: COLORS.textOnDark, fontSize: 20, fontWeight: '900' }}>
                    {user.streakCount} days (best: {user.longestStreak})
                  </Text>
                </View>
                <LimeBadge label={`${user.streakFreezesRemaining} freezes left`} />
              </View>
              <Button
                title={
                  protectedToday
                    ? lang === 'de'
                      ? 'Heute bereits geschützt ✓'
                      : 'Today is already protected ✓'
                    : lang === 'de'
                      ? 'Streak-Schutz heute nutzen'
                      : 'Use Streak Freeze Today'
                }
                onPress={handleUseFreeze}
                disabled={busy || protectedToday || user.streakFreezesRemaining <= 0}
                variant="lime"
              />
            </Card>
          );
        })()}

        {/* Freemium vs Premium */}
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>{t('subscriptionTitle')}</Text>
            <LimeBadge label={TIER_CONFIG[user.tier].label} variant={user.adFree ? 'lime' : 'muted'} />
          </View>
          <Text style={{ fontSize: 12, color: COLORS.textSecondary, lineHeight: 18 }}>
            {lang === 'de'
              ? 'Die Basis-App bleibt dauerhaft kostenlos. Monatlich (2,99 €/Mon., inkl. MwSt.) & Jährlich (24,99 €/Jahr, inkl. MwSt.) bieten Werbefreiheit + 3 monatliche Streak-Freezes. Minderjährige (16–17) benötigen die Einwilligung der Erziehungsberechtigten (§§ 107, 110 BGB). 14 Tage Widerrufsrecht (§ 355 BGB).'
              : 'Core habits & rewards stay free forever. Monthly (€2.99/mo, incl. VAT) & Annual (€24.99/yr, incl. VAT) include an ad-free experience + 3 monthly streak freezes. Minors aged 16–17 require guardian consent for paid plans (§§ 107, 110 BGB). 14-day withdrawal right (§ 355 BGB).'}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(['free', 'premium_monthly', 'premium_yearly'] as SubscriptionTier[]).map((tierKey) => {
              const cfg = TIER_CONFIG[tierKey];
              const active = user.tier === tierKey;
              return (
                <Pressable
                  key={tierKey}
                  disabled={busy}
                  onPress={() => handleSubscriptionChange(tierKey)}
                  style={{
                    flex: 1,
                    minWidth: 110,
                    backgroundColor: active ? COLORS.dark : '#F6F7F4',
                    borderWidth: 1,
                    borderColor: active ? COLORS.dark : COLORS.border,
                    borderRadius: 14,
                    padding: 12,
                  }}
                >
                  <Text style={{ color: active ? COLORS.lime : COLORS.dark, fontWeight: '800', fontSize: 13 }}>
                    {cfg.label}
                  </Text>
                  <Text style={{ color: active ? COLORS.textOnDark : COLORS.textSecondary, fontSize: 12, marginTop: 2 }}>
                    {cfg.priceEur === 0
                      ? '€0'
                      : `€${cfg.priceEur}/${cfg.interval === 'month' ? 'mo' : 'yr'} (${lang === 'de' ? 'inkl. MwSt.' : 'incl. VAT'})`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {user.tier !== 'free' && (
              <Button
                title={lang === 'de' ? 'Abo hier kündigen (§ 312k BGB)' : 'Cancel Subscription (§ 312k BGB)'}
                onPress={() => handleSubscriptionChange('free')}
                disabled={busy}
                variant="danger"
              />
            )}
            <Button
              title={lang === 'de' ? 'Käufe wiederherstellen' : 'Restore Purchases'}
              onPress={handleRestorePurchases}
              disabled={busy}
              variant="outline"
            />
          </View>
        </Card>

        {/* Achievements & Badges */}
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>
              {lang === 'de' ? 'Erfolge & Abzeichen' : 'Achievements & Badges'}
            </Text>
            <LimeBadge
              label={`${unlockedBadgesCount} / ${badges.length}`}
              variant={unlockedBadgesCount > 0 ? 'lime' : 'dark'}
            />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {badges.map((badge) => (
              <View
                key={badge.id}
                style={{
                  width: '48%',
                  borderRadius: 16,
                  padding: 12,
                  backgroundColor: badge.unlocked ? COLORS.dark : '#F6F7F4',
                  borderWidth: 1,
                  borderColor: badge.unlocked ? COLORS.dark : COLORS.border,
                  opacity: badge.unlocked ? 1 : 0.65,
                  gap: 4,
                }}
              >
                <Text style={{ fontSize: 20 }}>{badge.icon}</Text>
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '800',
                    color: badge.unlocked ? COLORS.lime : COLORS.dark,
                  }}
                >
                  {lang === 'de' ? badge.titleDe : badge.titleEn}
                </Text>
                <Text
                  style={{
                    fontSize: 11,
                    color: badge.unlocked ? COLORS.textOnDark : COLORS.textSecondary,
                  }}
                >
                  {lang === 'de' ? badge.descDe : badge.descEn}
                </Text>
              </View>
            ))}
          </View>
        </Card>

        {/* Friend Referral Program (+75 pts each) */}
        <Card style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>
              {lang === 'de' ? 'Freunde einladen (+75 Pkt)' : 'Invite Friends (+75 pts each)'}
            </Text>
            <LimeBadge
              label={lang === 'de' ? `${referralsCount} eingeladen` : `${referralsCount} invited`}
              variant="dark"
            />
          </View>
          <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>
            {lang === 'de'
              ? 'Teile deinen Code: Du und dein Freund erhalten je +75 Punkte.'
              : 'Share your personal invite code: both you and your friend earn +75 bonus points.'}
          </Text>
          {referralCode && (
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                backgroundColor: '#F6F7F4',
                borderWidth: 1,
                borderColor: COLORS.border,
                borderRadius: 12,
                paddingHorizontal: 14,
                paddingVertical: 10,
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: '900', letterSpacing: 1.2, color: COLORS.dark }}>
                {referralCode}
              </Text>
              {Platform.OS === 'web' && (
                <Pressable
                  onPress={handleCopyReferralCode}
                  style={{ backgroundColor: COLORS.dark, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 }}
                >
                  <Text style={{ color: COLORS.lime, fontWeight: '800', fontSize: 11 }}>
                    {lang === 'de' ? 'Kopieren' : 'Copy'}
                  </Text>
                </Pressable>
              )}
            </View>
          )}
          {!user.referredBy && (
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <TextInput
                value={friendCodeInput}
                onChangeText={setFriendCodeInput}
                placeholder="GETIT-XXXXXX"
                autoCapitalize="characters"
                style={{
                  flex: 1,
                  backgroundColor: '#F6F7F4',
                  borderWidth: 1,
                  borderColor: COLORS.border,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  fontSize: 14,
                  color: COLORS.dark,
                }}
              />
              <Button
                title={lang === 'de' ? 'Einlösen' : 'Claim'}
                onPress={handleApplyReferralCode}
                loading={busy}
                variant="lime"
              />
            </View>
          )}
        </Card>

        {/* Points Ledger */}
        <Card style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>{t('pointsLedger')}</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <LimeBadge label={`+${totalEarned} pts`} variant="lime" />
              <LimeBadge label={`-${totalSpent} pts`} variant="muted" />
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(
              [
                { id: 'all', en: 'All', de: 'Alle' },
                { id: 'earned', en: 'Earned (+)', de: 'Erhalten (+)' },
                { id: 'spent', en: 'Spent (-)', de: 'Eingelöst (-)' },
              ] as const
            ).map((opt) => {
              const active = ledgerFilter === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => setLedgerFilter(opt.id)}
                  style={{
                    backgroundColor: active ? COLORS.dark : '#F6F7F4',
                    borderWidth: 1,
                    borderColor: active ? COLORS.dark : COLORS.border,
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: 999,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: active ? COLORS.lime : COLORS.dark }}>
                    {lang === 'de' ? opt.de : opt.en}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {filteredLedger.length === 0 ? (
            <Text style={{ fontSize: 12, color: COLORS.textSecondary, paddingVertical: 6 }}>
              {lang === 'de'
                ? 'Keine Buchungen für diesen Filter vorhanden.'
                : 'No points entries match this filter yet.'}
            </Text>
          ) : (
            filteredLedger.slice(0, 15).map((entry) => (
              <View
                key={entry.id}
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingVertical: 8,
                  borderBottomWidth: 1,
                  borderBottomColor: '#EEF1EC',
                }}
              >
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.dark }}>{entry.description}</Text>
                  <Text style={{ fontSize: 11, color: COLORS.textSecondary }}>
                    {entry.type} • {new Date(entry.createdAt).toLocaleDateString()}
                  </Text>
                </View>
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: '900',
                    color: entry.delta >= 0 ? COLORS.success : COLORS.dark,
                  }}
                >
                  {entry.delta >= 0 ? `+${entry.delta}` : entry.delta} pts
                </Text>
              </View>
            ))
          )}
        </Card>

        {/* Habit Pillars & Daily Goals Editor */}
        <Card style={{ gap: 12 }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>
            {lang === 'de' ? 'Bereiche & Tagesziele anpassen' : 'Habit Pillars & Daily Goals'}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {ALL_PILLARS.map((p) => {
              const active = editPillars.includes(p);
              return (
                <Pressable
                  key={p}
                  onPress={() => handleTogglePillarEdit(p)}
                  style={{
                    backgroundColor: active ? COLORS.dark : '#F6F7F4',
                    borderWidth: 1,
                    borderColor: active ? COLORS.dark : COLORS.border,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: 999,
                  }}
                >
                  <Text style={{ color: active ? COLORS.lime : COLORS.dark, fontSize: 12, fontWeight: '800' }}>
                    {PILLAR_LABELS[lang][p].title}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.textSecondary }}>
              Movement target (steps/day): {editTargets.movement}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[6000, 8000, 10000].map((v) => (
                <Pressable
                  key={v}
                  onPress={() => setEditTargets((tPrev) => ({ ...tPrev, movement: v }))}
                  style={{
                    backgroundColor: editTargets.movement === v ? COLORS.lime : '#F6F7F4',
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: 999,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.dark }}>{v}</Text>
                </Pressable>
              ))}
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.textSecondary }}>
              Sleep target (hrs/night): {editTargets.sleep}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[7, 7.5, 8].map((v) => (
                <Pressable
                  key={v}
                  onPress={() => setEditTargets((tPrev) => ({ ...tPrev, sleep: v }))}
                  style={{
                    backgroundColor: editTargets.sleep === v ? COLORS.lime : '#F6F7F4',
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: 999,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.dark }}>{v}h</Text>
                </Pressable>
              ))}
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.textSecondary }}>
              Screen Time limit (min/day): {editTargets.screen_time}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[120, 180, 240].map((v) => (
                <Pressable
                  key={v}
                  onPress={() => setEditTargets((tPrev) => ({ ...tPrev, screen_time: v }))}
                  style={{
                    backgroundColor: editTargets.screen_time === v ? COLORS.lime : '#F6F7F4',
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: 999,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.dark }}>≤{v}m</Text>
                </Pressable>
              ))}
            </View>
          </View>

          <Button
            title={lang === 'de' ? 'Ziele speichern' : 'Save Goals'}
            onPress={handleSaveHabitPreferences}
            disabled={busy || editPillars.length < MIN_SELECTED_PILLARS}
            variant="lime"
          />
        </Card>

        {/* Daily Habit Reminders */}
        <Card style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="notifications-outline" size={20} color={COLORS.dark} />
              <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>
                {lang === 'de' ? 'Tägliche Erinnerungen' : 'Daily Habit Reminders'}
              </Text>
            </View>
            <Switch
              value={Boolean(user.dailyReminderEnabled)}
              disabled={busy}
              onValueChange={(v) => handleReminderUpdate(v, user.dailyReminderTime ?? '19:00')}
              trackColor={{ false: '#D1D5DB', true: COLORS.lime }}
              thumbColor={COLORS.dark}
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {['18:00', '19:00', '20:00', '21:00'].map((slot) => {
              const selected = (user.dailyReminderTime ?? '19:00') === slot;
              return (
                <Pressable
                  key={slot}
                  disabled={busy}
                  onPress={() => handleReminderUpdate(true, slot)}
                  style={{
                    backgroundColor: selected ? COLORS.dark : '#F6F7F4',
                    borderWidth: 1,
                    borderColor: selected ? COLORS.dark : COLORS.border,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 999,
                  }}
                >
                  <Text style={{ color: selected ? COLORS.lime : COLORS.dark, fontWeight: '800', fontSize: 12 }}>
                    {slot}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Card>

        {/* GDPR Privacy Center */}
        <Card style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="shield-checkmark" size={20} color={COLORS.dark} />
            <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>{t('gdprCenter')}</Text>
          </View>
          <Text style={{ fontSize: 11, color: COLORS.textSecondary, lineHeight: 16 }}>
            {lang === 'de'
              ? 'Das Deaktivieren eines Bereichs widerruft deine Einwilligung nach Art. 9 Abs. 2 lit. a & Art. 7 Abs. 3 DSGVO mit sofortiger Wirkung.'
              : 'Switching any pillar off immediately withdraws your Art. 9(2)(a) & Art. 7(3) GDPR health-data consent going forward.'}
          </Text>
          {/* Art. 16 Rectification: Display Name */}
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.textSecondary }}>
              {lang === 'de' ? 'Anzeigename berichtigen (Art. 16 DSGVO)' : 'Rectify Display Name (GDPR Art. 16)'}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <TextInput
                value={editDisplayName}
                onChangeText={setEditDisplayName}
                style={{
                  flex: 1,
                  backgroundColor: '#F6F7F4',
                  borderWidth: 1,
                  borderColor: COLORS.border,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  fontSize: 14,
                  color: COLORS.dark,
                }}
              />
              <Button
                title={lang === 'de' ? 'Speichern' : 'Save'}
                onPress={handleSaveDisplayName}
                disabled={busy}
                variant="outline"
              />
            </View>
          </View>
          {ALL_PILLARS.map((p) => (
            <View key={p} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: COLORS.dark }}>
                {PILLAR_LABELS[lang][p].title}
              </Text>
              <Switch
                value={user.healthPermissions[p]}
                disabled={busy}
                onValueChange={(v) => handleTogglePermission(p, v)}
                trackColor={{ false: '#D1D5DB', true: COLORS.lime }}
                thumbColor={COLORS.dark}
              />
            </View>
          ))}
          <Button
            title={
              lang === 'de'
                ? 'Alle Gesundheits-Einwilligungen widerrufen (Art. 7 Abs. 3)'
                : 'Revoke All Health Permissions (GDPR Art. 7(3))'
            }
            onPress={handleRevokeAllHealth}
            disabled={busy}
            variant="outline"
          />
          <Button title={t('exportData')} onPress={handleExport} loading={busy} variant="outline" />
          <Button
            title={lang === 'de' ? 'Impressum & Datenschutz (DSGVO)' : 'Privacy Policy & Impressum'}
            onPress={() => router.push('/legal')}
            variant="outline"
          />
          {exportFullJson && (
            <View style={{ backgroundColor: '#F6F7F4', padding: 12, borderRadius: 12, gap: 8 }}>
              <Text style={{ fontSize: 11, fontFamily: 'monospace', color: COLORS.dark }}>
                {exportFullJson.slice(0, 1200)}
                {exportFullJson.length > 1200
                  ? `\n... (${exportFullJson.length.toLocaleString()} bytes total)`
                  : ''}
              </Text>
              {Platform.OS === 'web' && (
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <Button
                    title={lang === 'de' ? 'JSON herunterladen' : 'Download JSON'}
                    onPress={handleDownloadExportJson}
                    variant="lime"
                  />
                  <Button
                    title={lang === 'de' ? 'Vollständiges JSON kopieren' : 'Copy Full JSON'}
                    onPress={handleCopyExportJson}
                    variant="outline"
                  />
                </View>
              )}
            </View>
          )}
          {!confirmDelete ? (
            <Button title={t('deleteAccount')} onPress={() => setConfirmDelete(true)} variant="danger" />
          ) : (
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 12, color: COLORS.danger, fontWeight: '700' }}>
                GDPR Art. 17: Permanently erase your profile, habit logs, ledger, and vouchers?
              </Text>
              <Button title="Confirm Permanent Deletion" onPress={handleDelete} loading={busy} variant="danger" />
              <Button title="Cancel" onPress={() => setConfirmDelete(false)} variant="outline" />
            </View>
          )}
        </Card>

        <Button title={t('logout')} onPress={handleLogout} variant="dark" />
      </ScrollView>
    </SafeAreaView>
  );
}
