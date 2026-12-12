import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useRouter } from 'expo-router';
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
  const [exportPreview, setExportPreview] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [editPillars, setEditPillars] = useState<HabitPillar[]>(user?.selectedPillars ?? ['movement', 'nutrition']);
  const [editTargets, setEditTargets] = useState<PillarTargets>(
    user?.pillarTargets ?? { movement: 8000, nutrition: 3, sleep: 7.5, screen_time: 180 }
  );

  useEffect(() => {
    if (user) {
      setEditPillars(user.selectedPillars);
      setEditTargets(user.pillarTargets);
    }
  }, [user]);

  const loadLedger = useCallback(async () => {
    if (!user) return;
    const res = await api.getLedger(user.id);
    setLedger(res.entries);
  }, [user?.id]);

  useEffect(() => {
    loadLedger().catch(() => {});
  }, [loadLedger, user?.pointsBalance]);

  if (!user || !token) {
    return <Redirect href="/(auth)/welcome" />;
  }

  const handleUseFreeze = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await api.useStreakFreeze();
      setUser(res.user);
      setStatusMsg('Streak freeze activated for today!');
    } catch (e: unknown) {
      setStatusMsg(e instanceof Error ? e.message : 'Unable to use streak freeze');
    } finally {
      setBusy(false);
    }
  };

  const handleSubscriptionChange = async (tier: SubscriptionTier) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const updatedUser = await subscriptionService.purchaseTier(tier);
      setUser(updatedUser);
      setStatusMsg(`Plan switched to ${TIER_CONFIG[tier].label} (${subscriptionService.providerName})`);
    } finally {
      setBusy(false);
    }
  };

  const handleReminderUpdate = async (enabled: boolean, timeHHMM: string) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await api.updateReminderSettings(user.id, enabled, timeHHMM);
      setUser(res.user);
      const notif = await scheduleDailyHabitReminder(enabled, timeHHMM, lang);
      setStatusMsg(notif.message);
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
      setStatusMsg(`Select at least ${MIN_SELECTED_PILLARS} habit pillars.`);
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await api.updateHabitPreferences(editPillars, editTargets);
      setUser(res.user);
      setStatusMsg(lang === 'de' ? 'Tagesziele gespeichert!' : 'Habit pillars & daily targets updated!');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePermission = async (pillar: keyof typeof user.healthPermissions, value: boolean) => {
    const next = { ...user.healthPermissions, [pillar]: value };
    const res = await api.updateGdprPermissions(user.id, next);
    setUser(res.user);
  };

  const handleExport = async () => {
    const data = await api.exportGdprData();
    setExportPreview(JSON.stringify(data, null, 2).slice(0, 1200));
  };

  const handleDelete = async () => {
    setBusy(true);
    try {
      await api.deleteAccount();
      await logout();
      router.replace('/(auth)/welcome');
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

        {/* Streak & Freezes */}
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
            title="Use Streak Freeze Today"
            onPress={handleUseFreeze}
            disabled={busy || user.streakFreezesRemaining <= 0}
            variant="lime"
          />
        </Card>

        {/* Freemium vs Premium */}
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>{t('subscriptionTitle')}</Text>
            <LimeBadge label={TIER_CONFIG[user.tier].label} variant={user.adFree ? 'lime' : 'muted'} />
          </View>
          <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>
            Core habits & rewards stay free forever. Monthly (€2.99/mo) & Annual (€24.99/yr) include identical ad-free experience + 3 monthly streak freezes.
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
                    {cfg.priceEur === 0 ? '€0' : `€${cfg.priceEur}/${cfg.interval === 'month' ? 'mo' : 'yr'}`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Card>

        {/* Points Ledger */}
        <Card style={{ gap: 10 }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>{t('pointsLedger')}</Text>
          {ledger.slice(0, 12).map((entry) => (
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
          ))}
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
          {ALL_PILLARS.map((p) => (
            <View key={p} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: COLORS.dark }}>
                {PILLAR_LABELS[lang][p].title}
              </Text>
              <Switch
                value={user.healthPermissions[p]}
                onValueChange={(v) => handleTogglePermission(p, v)}
                trackColor={{ false: '#D1D5DB', true: COLORS.lime }}
                thumbColor={COLORS.dark}
              />
            </View>
          ))}
          <Button title={t('exportData')} onPress={handleExport} variant="outline" />
          <Button
            title={lang === 'de' ? 'Impressum & Datenschutz (DSGVO)' : 'Privacy Policy & Impressum'}
            onPress={() => router.push('/legal')}
            variant="outline"
          />
          {exportPreview && (
            <View style={{ backgroundColor: '#F6F7F4', padding: 10, borderRadius: 12 }}>
              <Text style={{ fontSize: 11, fontFamily: 'monospace', color: COLORS.dark }}>
                {exportPreview}
              </Text>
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
