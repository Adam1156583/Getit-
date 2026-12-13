import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  Share,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  ALL_PILLARS,
  HabitPillar,
  LedgerEntryType,
  MIN_SELECTED_PILLARS,
  PILLAR_LABELS,
  PillarTargets,
  PointsLedgerEntry,
  SubscriptionTier,
  TIER_CONFIG,
  WeeklyHabitSummary,
  evaluateUserBadges,
  formatUtcDateKey,
  getErrorMessage,
  isValidReferralCode,
  normalizeReferralCode,
} from '@getit/shared';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { LimeBadge } from '../../src/components/LimeBadge';
import { useAuth } from '../../src/context/AuthContext';
import { useLanguage } from '../../src/context/LanguageContext';
import { api } from '../../src/services/api';
import {
  checkOrRequestNotificationPermission,
  scheduleDailyHabitReminder,
} from '../../src/services/notifications';
import { subscriptionService } from '../../src/services/subscriptionService';
import { COLORS } from '../../src/theme/tokens';

async function copyWebText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function formatLedgerType(type: LedgerEntryType, isDe: boolean): string {
  switch (type) {
    case 'welcome_bonus':
      return isDe ? 'Willkommensbonus' : 'Welcome bonus';
    case 'habit_completion':
      return isDe ? 'Tagesziel erreicht' : 'Daily goal completed';
    case 'streak_bonus':
      return isDe ? 'Serien-Meilenstein' : 'Streak milestone';
    case 'voucher_redemption':
      return isDe ? 'Gutschein eingelöst' : 'Voucher redeemed';
    case 'charity_donation':
      return isDe ? 'Spende' : 'Charity donation';
    case 'battle_reward':
      return isDe ? 'Challenge / Battle' : 'Challenge / Battle';
    case 'referral_bonus':
      return isDe ? 'Empfehlungsbonus' : 'Referral bonus';
    default:
      return type;
  }
}

export default function ProfileScreen() {
  const router = useRouter();
  const { loading: authLoading, token, user, setUser, logout } = useAuth();
  const { lang, toggleLang, t } = useLanguage();
  const isDe = lang === 'de';

  const [ledger, setLedger] = useState<PointsLedgerEntry[]>([]);
  const [voucherCount, setVoucherCount] = useState(0);
  const [exportFullJson, setExportFullJson] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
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
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const activeUserIdRef = useRef<string | null>(user?.id ?? null);
  activeUserIdRef.current = user?.id ?? null;

  const isBusy = busyAction !== null;
  const selectedPillarsKey = user?.selectedPillars.join(',') ?? '';
  const pillarTargetsKey = user ? JSON.stringify(user.pillarTargets) : '';

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    loadSeqRef.current++;
    setLedger([]);
    setVoucherCount(0);
    setExportFullJson(null);
    setConfirmDelete(false);
    setFriendCodeInput('');
    setStatusMsg(null);
    setErrorMsg(null);
    setReferralsCount(0);
    setWeeklySummary(null);
    setReferralCode(user?.referralCode ?? null);
  }, [user?.id, user?.referralCode]);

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
    if (!user?.id || !user.onboardingCompleted) return;
    const seq = ++loadSeqRef.current;
    const [res, refStats, weekly, myVouchers] = await Promise.all([
      api.getLedger(user.id),
      api.getReferralStats().catch(() => null),
      api.getWeeklySummary().catch(() => null),
      api.getMyVouchers(user.id).catch(() => null),
    ]);
    if (!mountedRef.current || seq !== loadSeqRef.current) return;
    setLedger(res.entries);
    if (myVouchers) {
      setVoucherCount(myVouchers.vouchers.length);
    }
    if (refStats) {
      setReferralCode(refStats.referralCode);
      setReferralsCount(refStats.referralsCount);
    }
    if (weekly) {
      setWeeklySummary(weekly);
    }
  }, [user?.id, user?.onboardingCompleted]);

  const badges = useMemo(() => {
    if (!user) return [];
    const ledgerRedemptions = ledger.filter(
      (e) => e.type === 'voucher_redemption' || e.type === 'charity_donation'
    ).length;
    const redemptionsCount = Math.max(ledgerRedemptions, voucherCount);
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
  }, [user, ledger, voucherCount, referralsCount, weeklySummary]);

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
      if (!user?.id || !user.onboardingCompleted) return;
      loadLedger().catch((err: unknown) => {
        if (mountedRef.current) {
          setErrorMsg(
            getErrorMessage(err, isDe ? 'Punkteverlauf konnte nicht geladen werden.' : 'Unable to load profile stats')
          );
        }
      });
    }, [loadLedger, user?.id, user?.onboardingCompleted, user?.pointsBalance, isDe])
  );

  if (authLoading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={COLORS.lime} />
        </View>
      </SafeAreaView>
    );
  }

  if (!user || !token) {
    return <Redirect href="/(auth)/welcome" />;
  }
  if (!user.onboardingCompleted) {
    return <Redirect href="/(auth)/onboarding" />;
  }

  const handleUseFreeze = async () => {
    if (isBusy || !user?.id) return;
    const reqUid = user.id;
    setBusyAction('freeze');
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await api.useStreakFreeze();
      if (!mountedRef.current || activeUserIdRef.current !== reqUid) return;
      setUser(res.user);
      setStatusMsg(isDe ? 'Streak-Schutz für heute aktiviert!' : 'Streak freeze activated for today!');
    } catch (e: unknown) {
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setErrorMsg(getErrorMessage(e, isDe ? 'Streak-Schutz fehlgeschlagen.' : 'Unable to use streak freeze'));
      }
    } finally {
      if (mountedRef.current) setBusyAction(null);
    }
  };

  const handleSubscriptionChange = async (tier: SubscriptionTier) => {
    if (isBusy || !user?.id || tier === user.tier) return;
    const reqUid = user.id;
    setBusyAction('sub');
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const updatedUser = await subscriptionService.purchaseTier(tier);
      if (!mountedRef.current || activeUserIdRef.current !== reqUid) return;
      setUser(updatedUser);
      setStatusMsg(
        tier === 'free'
          ? isDe
            ? 'Abo erfolgreich gekündigt (§ 312k BGB). Dein Konto nutzt wieder die kostenlose Basis-Version.'
            : 'Subscription cancelled (§ 312k BGB). Your account has been switched back to the Free tier.'
          : isDe
            ? `Tarif gewechselt zu ${TIER_CONFIG[tier].label} (${subscriptionService.providerName})`
            : `Plan switched to ${TIER_CONFIG[tier].label} (${subscriptionService.providerName})`
      );
    } catch (e: unknown) {
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setErrorMsg(getErrorMessage(e, isDe ? 'Tarifwechsel fehlgeschlagen.' : 'Unable to switch subscription tier'));
      }
    } finally {
      if (mountedRef.current) setBusyAction(null);
    }
  };

  const handleRestorePurchases = async () => {
    if (isBusy || !user?.id) return;
    const reqUid = user.id;
    setBusyAction('restore');
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const restored = await subscriptionService.restorePurchases(reqUid);
      if (!mountedRef.current || activeUserIdRef.current !== reqUid) return;
      setUser(restored);
      setStatusMsg(
        isDe
          ? `Käufe synchronisiert: Aktiver Tarif ist ${TIER_CONFIG[restored.tier].label}.`
          : `Purchases synced: Active plan is ${TIER_CONFIG[restored.tier].label}.`
      );
    } catch (e: unknown) {
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setErrorMsg(getErrorMessage(e, isDe ? 'Käufe konnten nicht synchronisiert werden.' : 'Unable to restore purchases'));
      }
    } finally {
      if (mountedRef.current) setBusyAction(null);
    }
  };

  const handleSaveDisplayName = async () => {
    if (isBusy || !user?.id) return;
    const reqUid = user.id;
    const trimmed = editDisplayName.trim();
    if (trimmed.length < 2 || trimmed.length > 60) {
      setErrorMsg(
        isDe
          ? 'Der Anzeigename muss zwischen 2 und 60 Zeichen lang sein.'
          : 'Display name must be between 2 and 60 characters.'
      );
      return;
    }
    setBusyAction('name');
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await api.updateDisplayName(trimmed);
      if (!mountedRef.current || activeUserIdRef.current !== reqUid) return;
      setUser(res.user);
      setStatusMsg(
        isDe
          ? 'Anzeigename gemäß Art. 16 DSGVO berichtigt!'
          : 'Display name updated (GDPR Art. 16 Rectification)!'
      );
    } catch (e: unknown) {
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setErrorMsg(getErrorMessage(e, isDe ? 'Anzeigename konnte nicht gespeichert werden.' : 'Unable to update display name'));
      }
    } finally {
      if (mountedRef.current) setBusyAction(null);
    }
  };

  const handleRevokeAllHealth = async () => {
    if (isBusy) return;
    setBusyAction('revoke_all');
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await api.revokeAllHealthConsents();
      if (!mountedRef.current) return;
      setUser(res.user);
      setStatusMsg(
        isDe
          ? 'Alle Gesundheitsdaten-Einwilligungen widerrufen (Art. 7 Abs. 3 DSGVO).'
          : 'All health-data permissions revoked with immediate effect (GDPR Art. 7(3)).'
      );
    } catch (e: unknown) {
      if (mountedRef.current) {
        setErrorMsg(getErrorMessage(e, isDe ? 'Widerruf fehlgeschlagen.' : 'Unable to revoke health permissions'));
      }
    } finally {
      if (mountedRef.current) setBusyAction(null);
    }
  };

  const handleReminderUpdate = async (enabled: boolean, timeHHMM: string) => {
    if (isBusy || !user?.id) return;
    const reqUid = user.id;
    setBusyAction('reminder');
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      if (Platform.OS !== 'web' && enabled) {
        const perm = await checkOrRequestNotificationPermission(lang);
        if (!perm.granted) {
          if (mountedRef.current && activeUserIdRef.current === reqUid) {
            setErrorMsg(
              perm.message ??
                (isDe
                  ? 'Benachrichtigungsberechtigung wurde nicht erteilt.'
                  : 'Notification permission was not granted.')
            );
          }
          return;
        }
      }
      const res = await api.updateReminderSettings(reqUid, enabled, timeHHMM);
      if (!mountedRef.current || activeUserIdRef.current !== reqUid) return;
      setUser(res.user);
      const notif = await scheduleDailyHabitReminder(enabled, timeHHMM, lang);
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setStatusMsg(notif.message);
      }
    } catch (e: unknown) {
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setErrorMsg(getErrorMessage(e, isDe ? 'Erinnerungen konnten nicht gespeichert werden.' : 'Unable to update reminder settings'));
      }
    } finally {
      if (mountedRef.current) setBusyAction(null);
    }
  };

  const handleTogglePillarEdit = (p: HabitPillar) => {
    setEditPillars((prev) =>
      prev.includes(p) ? prev.filter((item) => item !== p) : [...prev, p]
    );
  };

  const handleSaveHabitPreferences = async () => {
    if (isBusy || !user?.id) return;
    const reqUid = user.id;
    if (editPillars.length < MIN_SELECTED_PILLARS) {
      setErrorMsg(
        isDe
          ? `Bitte mindestens ${MIN_SELECTED_PILLARS} Bereiche auswählen.`
          : `Select at least ${MIN_SELECTED_PILLARS} habit pillars.`
      );
      return;
    }
    setBusyAction('prefs');
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await api.updateHabitPreferences(editPillars, editTargets);
      if (!mountedRef.current || activeUserIdRef.current !== reqUid) return;
      setUser(res.user);
      loadLedger().catch(() => {});
      setStatusMsg(isDe ? 'Tagesziele gespeichert!' : 'Habit pillars & daily targets updated!');
    } catch (e: unknown) {
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setErrorMsg(getErrorMessage(e, isDe ? 'Ziele konnten nicht gespeichert werden.' : 'Unable to save habit preferences'));
      }
    } finally {
      if (mountedRef.current) setBusyAction(null);
    }
  };

  const handleTogglePermission = async (pillar: keyof typeof user.healthPermissions, value: boolean) => {
    if (isBusy || !user?.id) return;
    const reqUid = user.id;
    setBusyAction(`perm:${pillar}`);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const next = { ...user.healthPermissions, [pillar]: value };
      const res = await api.updateGdprPermissions(reqUid, next);
      if (mountedRef.current && activeUserIdRef.current === reqUid) setUser(res.user);
    } catch (e: unknown) {
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setErrorMsg(getErrorMessage(e, isDe ? 'Einwilligung konnte nicht geändert werden.' : 'Unable to update health permission'));
      }
    } finally {
      if (mountedRef.current) setBusyAction(null);
    }
  };

  const handleExport = async () => {
    if (isBusy) return;
    setBusyAction('export');
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const data = await api.exportGdprData();
      if (mountedRef.current) setExportFullJson(JSON.stringify(data, null, 2));
    } catch (e: unknown) {
      if (mountedRef.current) {
        setErrorMsg(getErrorMessage(e, isDe ? 'DSGVO-Export fehlgeschlagen.' : 'Unable to export GDPR data'));
      }
    } finally {
      if (mountedRef.current) setBusyAction(null);
    }
  };

  const handleDownloadExportJson = () => {
    if (!exportFullJson || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const blob = new Blob([exportFullJson], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `getit-gdpr-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopyExportJson = async () => {
    if (!exportFullJson || Platform.OS !== 'web') return;
    const copied = await copyWebText(exportFullJson);
    if (copied) {
      setStatusMsg(isDe ? 'Vollständiger DSGVO-Export kopiert!' : 'Full GDPR JSON copied to clipboard!');
    } else {
      setErrorMsg(isDe ? 'Kopieren fehlgeschlagen. Bitte JSON herunterladen.' : 'Clipboard copy failed. Please use Download JSON.');
    }
  };

  const handleShareExportJson = async () => {
    if (!exportFullJson) return;
    try {
      await Share.share({
        title: `getit-gdpr-export-${new Date().toISOString().slice(0, 10)}.json`,
        message: exportFullJson,
      });
    } catch (e: unknown) {
      setErrorMsg(getErrorMessage(e, isDe ? 'Teilen fehlgeschlagen.' : 'Share failed'));
    }
  };

  const handleDelete = async () => {
    if (isBusy || !user?.id) return;
    const reqUid = user.id;
    setBusyAction('delete');
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      await api.deleteAccount();
      await logout();
      router.replace('/(auth)/welcome');
    } catch (e: unknown) {
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setErrorMsg(getErrorMessage(e, isDe ? 'Konto konnte nicht gelöscht werden.' : 'Unable to delete account'));
        setBusyAction(null);
      }
    }
  };

  const handleShareOrCopyReferralCode = async () => {
    if (!referralCode) return;
    if (Platform.OS === 'web') {
      const copied = await copyWebText(referralCode);
      if (copied) {
        setStatusMsg(isDe ? 'Einladungscode kopiert!' : 'Referral code copied!');
      } else {
        setErrorMsg(isDe ? 'Kopieren fehlgeschlagen.' : 'Clipboard copy failed');
      }
      return;
    }
    try {
      await Share.share({
        message: isDe
          ? `Mach mit bei getit! Nutze meinen Empfehlungscode ${referralCode} für +75 Startpunkte.`
          : `Join me on getit! Use my invite code ${referralCode} to get +75 bonus points.`,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const handleApplyReferralCode = async () => {
    if (isBusy || !user?.id) return;
    const reqUid = user.id;
    const normalized = normalizeReferralCode(friendCodeInput);
    if (!isValidReferralCode(normalized)) {
      setErrorMsg(
        isDe
          ? 'Bitte einen gültigen Code im Format GETIT-XXXXXX eingeben.'
          : 'Please enter a valid code in GETIT-XXXXXX format.'
      );
      return;
    }
    setBusyAction('referral');
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await api.applyReferralCode(normalized);
      if (!mountedRef.current || activeUserIdRef.current !== reqUid) return;
      setUser(res.user);
      setFriendCodeInput('');
      await loadLedger();
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setStatusMsg(
          isDe
            ? `+${res.bonusAwarded} Pkt Empfehlungsbonus erhalten (${res.referrerName})!`
            : `+${res.bonusAwarded} pts referral bonus earned from ${res.referrerName}!`
        );
      }
    } catch (e: unknown) {
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setErrorMsg(getErrorMessage(e, isDe ? 'Code konnte nicht eingelöst werden.' : 'Unable to apply referral code'));
      }
    } finally {
      if (mountedRef.current) setBusyAction(null);
    }
  };

  const handleLogout = async () => {
    if (isBusy) return;
    setBusyAction('logout');
    try {
      await logout();
      router.replace('/(auth)/welcome');
    } finally {
      if (mountedRef.current) setBusyAction(null);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 640, alignSelf: 'center', width: '100%' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View>
            <Text style={{ fontSize: 24, fontWeight: '900', color: COLORS.dark }}>{user.displayName}</Text>
            <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>
              {user.email} • {isDe ? '16+ Verifiziert' : '16+ Verified'} • {user.euRegion}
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
          const todayUtc = formatUtcDateKey();
          const yesterdayUtc = formatUtcDateKey(new Date(Date.now() - 86_400_000));
          const protectedToday =
            user.lastCompletedDate === todayUtc || user.lastFreezeDate === todayUtc;
          const hasProtectableStreak =
            user.streakCount > 0 && user.lastCompletedDate === yesterdayUtc;
          const freezeDisabled =
            isBusy ||
            protectedToday ||
            !hasProtectableStreak ||
            user.streakFreezesRemaining <= 0;
          const freezeLabel = protectedToday
            ? isDe
              ? 'Heute bereits geschützt ✓'
              : 'Today is already protected ✓'
            : user.streakCount <= 0
              ? isDe
                ? 'Mindestens 1 Tag Serie erforderlich'
                : 'Complete 1 habit day first'
              : !hasProtectableStreak
                ? isDe
                  ? 'Serie bereits unterbrochen'
                  : 'Streak already broken'
                : user.streakFreezesRemaining <= 0
                  ? isDe
                    ? 'Keine Freezes mehr übrig'
                    : 'No freezes remaining'
                  : isDe
                    ? 'Streak-Schutz heute nutzen'
                    : 'Use Streak Freeze Today';
          return (
            <Card variant="dark" style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View>
                  <Text style={{ color: COLORS.sage, fontSize: 12, fontWeight: '700' }}>
                    {isDe ? 'SERIEN-SCHUTZ' : 'STREAK PROTECTION'}
                  </Text>
                  <Text style={{ color: COLORS.textOnDark, fontSize: 20, fontWeight: '900' }}>
                    {isDe
                      ? `${user.streakCount} Tage (Rekord: ${user.longestStreak})`
                      : `${user.streakCount} days (best: ${user.longestStreak})`}
                  </Text>
                </View>
                <LimeBadge
                  label={`${user.streakFreezesRemaining} ${t('freezesLeft')}`}
                />
              </View>
              <Button
                title={freezeLabel}
                onPress={handleUseFreeze}
                loading={busyAction === 'freeze'}
                disabled={freezeDisabled}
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
            {isDe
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
                  disabled={isBusy || active}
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
                      : `€${cfg.priceEur}/${cfg.interval === 'month' ? (isDe ? 'Mon.' : 'mo') : isDe ? 'Jahr' : 'yr'} (${isDe ? 'inkl. MwSt.' : 'incl. VAT'})`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {user.tier !== 'free' && (
              <Button
                title={isDe ? 'Abo hier kündigen (§ 312k BGB)' : 'Cancel Subscription (§ 312k BGB)'}
                onPress={() => handleSubscriptionChange('free')}
                loading={busyAction === 'sub'}
                disabled={isBusy}
                variant="danger"
              />
            )}
            <Button
              title={isDe ? 'Käufe wiederherstellen' : 'Restore Purchases'}
              onPress={handleRestorePurchases}
              loading={busyAction === 'restore'}
              disabled={isBusy}
              variant="outline"
            />
          </View>
        </Card>

        {/* Achievements & Badges */}
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>
              {isDe ? 'Erfolge & Abzeichen' : 'Achievements & Badges'}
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
                  {isDe ? badge.titleDe : badge.titleEn}
                </Text>
                <Text
                  style={{
                    fontSize: 11,
                    color: badge.unlocked ? COLORS.textOnDark : COLORS.textSecondary,
                  }}
                >
                  {isDe ? badge.descDe : badge.descEn}
                </Text>
              </View>
            ))}
          </View>
        </Card>

        {/* Friend Referral Program (+75 pts each) */}
        <Card style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>
              {isDe ? 'Freunde einladen (+75 Pkt)' : 'Invite Friends (+75 pts each)'}
            </Text>
            <LimeBadge
              label={isDe ? `${referralsCount} eingeladen` : `${referralsCount} invited`}
              variant="dark"
            />
          </View>
          <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>
            {isDe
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
              <Text selectable style={{ fontSize: 16, fontWeight: '900', letterSpacing: 1.2, color: COLORS.dark }}>
                {referralCode}
              </Text>
              <Pressable
                onPress={handleShareOrCopyReferralCode}
                style={{ backgroundColor: COLORS.dark, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 }}
              >
                <Text style={{ color: COLORS.lime, fontWeight: '800', fontSize: 11 }}>
                  {Platform.OS === 'web'
                    ? isDe
                      ? 'Kopieren'
                      : 'Copy'
                    : isDe
                      ? 'Teilen'
                      : 'Share'}
                </Text>
              </Pressable>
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
                title={isDe ? 'Einlösen' : 'Claim'}
                onPress={handleApplyReferralCode}
                loading={busyAction === 'referral'}
                disabled={isBusy}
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
              <LimeBadge label={`+${totalEarned} ${isDe ? 'Pkt' : 'pts'}`} variant="lime" />
              <LimeBadge label={`-${totalSpent} ${isDe ? 'Pkt' : 'pts'}`} variant="muted" />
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
                    {isDe ? opt.de : opt.en}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {filteredLedger.length === 0 ? (
            <Text style={{ fontSize: 12, color: COLORS.textSecondary, paddingVertical: 6 }}>
              {isDe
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
                    {formatLedgerType(entry.type, isDe)} •{' '}
                    {new Date(entry.createdAt).toLocaleDateString(isDe ? 'de-DE' : 'en-GB')}
                  </Text>
                </View>
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: '900',
                    color: entry.delta >= 0 ? COLORS.success : COLORS.dark,
                  }}
                >
                  {entry.delta >= 0 ? `+${entry.delta}` : entry.delta} {isDe ? 'Pkt' : 'pts'}
                </Text>
              </View>
            ))
          )}
        </Card>

        {/* Habit Pillars & Daily Goals Editor */}
        <Card style={{ gap: 12 }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>
            {isDe ? 'Bereiche & Tagesziele anpassen' : 'Habit Pillars & Daily Goals'}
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
              {isDe
                ? `Bewegungsziel (Schritte/Tag): ${editTargets.movement}`
                : `Movement target (steps/day): ${editTargets.movement}`}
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
              {isDe
                ? `Schlafziel (Std./Nacht): ${editTargets.sleep}`
                : `Sleep target (hrs/night): ${editTargets.sleep}`}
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
              {isDe
                ? `Bildschirmzeit-Limit (Min./Tag): ${editTargets.screen_time}`
                : `Screen Time limit (min/day): ${editTargets.screen_time}`}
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
            title={isDe ? 'Ziele speichern' : 'Save Goals'}
            onPress={handleSaveHabitPreferences}
            loading={busyAction === 'prefs'}
            disabled={isBusy || editPillars.length < MIN_SELECTED_PILLARS}
            variant="lime"
          />
        </Card>

        {/* Daily Habit Reminders */}
        <Card style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="notifications-outline" size={20} color={COLORS.dark} />
              <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>
                {isDe ? 'Tägliche Erinnerungen' : 'Daily Habit Reminders'}
              </Text>
            </View>
            <Switch
              value={Boolean(user.dailyReminderEnabled)}
              disabled={isBusy}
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
                  disabled={isBusy}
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
            {isDe
              ? 'Das Deaktivieren eines Bereichs widerruft deine Einwilligung nach Art. 9 Abs. 2 lit. a & Art. 7 Abs. 3 DSGVO mit sofortiger Wirkung.'
              : 'Switching any pillar off immediately withdraws your Art. 9(2)(a) & Art. 7(3) GDPR health-data consent going forward.'}
          </Text>
          {/* Art. 16 Rectification: Display Name */}
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.textSecondary }}>
              {isDe ? 'Anzeigename berichtigen (Art. 16 DSGVO)' : 'Rectify Display Name (GDPR Art. 16)'}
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
                title={isDe ? 'Speichern' : 'Save'}
                onPress={handleSaveDisplayName}
                loading={busyAction === 'name'}
                disabled={isBusy}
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
                disabled={isBusy}
                onValueChange={(v) => handleTogglePermission(p, v)}
                trackColor={{ false: '#D1D5DB', true: COLORS.lime }}
                thumbColor={COLORS.dark}
              />
            </View>
          ))}
          <Button
            title={
              isDe
                ? 'Alle Gesundheits-Einwilligungen widerrufen (Art. 7 Abs. 3)'
                : 'Revoke All Health Permissions (GDPR Art. 7(3))'
            }
            onPress={handleRevokeAllHealth}
            loading={busyAction === 'revoke_all'}
            disabled={isBusy}
            variant="outline"
          />
          <Button
            title={t('exportData')}
            onPress={handleExport}
            loading={busyAction === 'export'}
            disabled={isBusy}
            variant="outline"
          />
          <Button
            title={isDe ? 'Impressum & Datenschutz (DSGVO)' : 'Privacy Policy & Impressum'}
            onPress={() => router.push('/legal')}
            variant="outline"
          />
          {exportFullJson && (
            <View style={{ backgroundColor: '#F6F7F4', padding: 12, borderRadius: 12, gap: 8 }}>
              <Text
                selectable
                style={{
                  fontSize: 11,
                  fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
                  color: COLORS.dark,
                }}
              >
                {exportFullJson.slice(0, 1200)}
                {exportFullJson.length > 1200
                  ? `\n... (${exportFullJson.length.toLocaleString(isDe ? 'de-DE' : 'en-US')} ${isDe ? 'Zeichen gesamt' : 'chars total'})`
                  : ''}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {Platform.OS === 'web' ? (
                  <>
                    <Button
                      title={isDe ? 'JSON herunterladen' : 'Download JSON'}
                      onPress={handleDownloadExportJson}
                      variant="lime"
                    />
                    <Button
                      title={isDe ? 'Vollständiges JSON kopieren' : 'Copy Full JSON'}
                      onPress={handleCopyExportJson}
                      variant="outline"
                    />
                  </>
                ) : (
                  <Button
                    title={isDe ? 'Vollständiges JSON teilen / sichern' : 'Share / Save Full JSON'}
                    onPress={handleShareExportJson}
                    variant="lime"
                  />
                )}
              </View>
            </View>
          )}
          {!confirmDelete ? (
            <Button title={t('deleteAccount')} onPress={() => setConfirmDelete(true)} variant="danger" />
          ) : (
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 12, color: COLORS.danger, fontWeight: '700' }}>
                {isDe
                  ? 'Art. 17 DSGVO: Profil, Gewohnheitsdaten, Punkteverlauf und Gutscheine unwiderruflich löschen?'
                  : 'GDPR Art. 17: Permanently erase your profile, habit logs, ledger, and vouchers?'}
              </Text>
              <Button
                title={isDe ? 'Endgültige Löschung bestätigen' : 'Confirm Permanent Deletion'}
                onPress={handleDelete}
                loading={busyAction === 'delete'}
                disabled={isBusy}
                variant="danger"
              />
              <Button
                title={isDe ? 'Abbrechen' : 'Cancel'}
                onPress={() => setConfirmDelete(false)}
                disabled={isBusy}
                variant="outline"
              />
            </View>
          )}
        </Card>

        <Button
          title={t('logout')}
          onPress={handleLogout}
          loading={busyAction === 'logout'}
          disabled={isBusy}
          variant="dark"
        />
      </ScrollView>
    </SafeAreaView>
  );
}
