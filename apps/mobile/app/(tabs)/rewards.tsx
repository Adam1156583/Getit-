import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import {
  CommunityImpact,
  REWARD_CATEGORY_LABELS,
  Reward,
  RewardCategory,
  Voucher,
  VoucherStatus,
  getErrorMessage,
} from '@getit/shared';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { LimeBadge } from '../../src/components/LimeBadge';
import { useAuth } from '../../src/context/AuthContext';
import { useLanguage } from '../../src/context/LanguageContext';
import { api } from '../../src/services/api';
import { COLORS } from '../../src/theme/tokens';

const CATEGORIES: Array<RewardCategory | 'all'> = [
  'all',
  'fresh_food',
  'drugstore',
  'sports_wellness',
  'donation',
];

export default function RewardsScreen() {
  const router = useRouter();
  const { loading: authLoading, token, user, setUser } = useAuth();
  const { lang, t } = useLanguage();
  const isDe = lang === 'de';

  const [subTab, setSubTab] = useState<'marketplace' | 'vouchers'>('marketplace');
  const [category, setCategory] = useState<RewardCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [affordableOnly, setAffordableOnly] = useState(false);
  const [voucherFilter, setVoucherFilter] = useState<VoucherStatus | 'all'>('all');
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [impact, setImpact] = useState<CommunityImpact | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const reqSeqRef = useRef(0);
  const activeUserIdRef = useRef<string | null>(user?.id ?? null);
  activeUserIdRef.current = user?.id ?? null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    reqSeqRef.current++;
    setRewards([]);
    setVouchers([]);
    setImpact(null);
    setFeedback(null);
    setErrorMsg(null);
  }, [user?.id]);

  const loadAll = useCallback(async () => {
    if (!user?.id || !user.onboardingCompleted) return;
    const reqUid = user.id;
    const seq = ++reqSeqRef.current;
    const [rewRes, vchRes, impRes, profileRes] = await Promise.all([
      api.getRewards(category),
      api.getMyVouchers(reqUid),
      api.getCommunityImpact(),
      api.getProfile(reqUid).catch(() => null),
    ]);
    if (!mountedRef.current || seq !== reqSeqRef.current || activeUserIdRef.current !== reqUid) return;
    setRewards(rewRes.rewards);
    setVouchers(vchRes.vouchers);
    setImpact(impRes.impact);
    if (profileRes) {
      setUser(profileRes);
    }
    setErrorMsg(null);
  }, [user?.id, user?.onboardingCompleted, category, setUser]);

  useFocusEffect(
    useCallback(() => {
      if (!user?.id || !user.onboardingCompleted) return;
      loadAll().catch((err: unknown) => {
        if (mountedRef.current) {
          setErrorMsg(
            getErrorMessage(err, isDe ? 'Prämien konnten nicht geladen werden.' : 'Unable to load rewards')
          );
        }
      });
    }, [loadAll, user?.id, user?.onboardingCompleted, isDe])
  );

  const filteredRewards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rewards.filter((r) => {
      if (affordableOnly && (!user || user.pointsBalance < r.pointsCost)) return false;
      if (!q) return true;
      return [r.title, r.partnerName, r.description, r.discountLabel].some((s) =>
        s.toLowerCase().includes(q)
      );
    });
  }, [rewards, searchQuery, affordableOnly, user]);

  const filteredVouchers = useMemo(() => {
    if (voucherFilter === 'all') return vouchers;
    return vouchers.filter((v) => v.status === voucherFilter);
  }, [vouchers, voucherFilter]);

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

  const handleRefresh = async () => {
    setRefreshing(true);
    setErrorMsg(null);
    try {
      await loadAll();
    } catch (err: unknown) {
      if (mountedRef.current) {
        setErrorMsg(
          getErrorMessage(err, isDe ? 'Aktualisierung fehlgeschlagen.' : 'Unable to refresh rewards')
        );
      }
    } finally {
      if (mountedRef.current) setRefreshing(false);
    }
  };

  const handleRedeem = async (reward: Reward) => {
    if (busyId !== null || !user?.id) return;
    const reqUid = user.id;
    setBusyId(reward.id);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await api.redeemReward(reward.id);
      if (!mountedRef.current || activeUserIdRef.current !== reqUid) return;
      setUser(res.user);
      if (res.donated) {
        setFeedback(
          isDe
            ? `Danke! ${reward.pointsCost} Pkt an ${reward.partnerName} gespendet.`
            : `Thank you! Donated ${reward.pointsCost} pts to ${reward.partnerName}.`
        );
      } else if (res.voucher) {
        router.push(`/voucher/${res.voucher.id}`);
      }
      loadAll().catch(() => {});
    } catch (e: unknown) {
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setErrorMsg(
          getErrorMessage(e, isDe ? 'Prämie konnte nicht eingelöst werden.' : 'Unable to redeem reward')
        );
      }
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  };

  const formatVoucherStatus = (status: VoucherStatus) => {
    if (status === 'active') return isDe ? 'AKTIV' : 'ACTIVE';
    if (status === 'redeemed') return isDe ? 'EINGELÖST' : 'REDEEMED';
    return isDe ? 'ABGELAUFEN' : 'EXPIRED';
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 640, alignSelf: 'center', width: '100%' }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 24, fontWeight: '900', color: COLORS.dark }}>{t('tabRewards')}</Text>
          <LimeBadge
            label={`${user.pointsBalance.toLocaleString(isDe ? 'de-DE' : 'en-US')} ${isDe ? 'Pkt' : 'pts'}`}
            variant="dark"
          />
        </View>

        {/* Sub-tab switch */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            onPress={() => setSubTab('marketplace')}
            style={{
              flex: 1,
              backgroundColor: subTab === 'marketplace' ? COLORS.dark : '#EDF1E9',
              paddingVertical: 10,
              borderRadius: 999,
              alignItems: 'center',
            }}
          >
            <Text style={{ color: subTab === 'marketplace' ? COLORS.lime : COLORS.dark, fontWeight: '800', fontSize: 13 }}>
              {t('rewardsMarketplace')}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setSubTab('vouchers')}
            style={{
              flex: 1,
              backgroundColor: subTab === 'vouchers' ? COLORS.dark : '#EDF1E9',
              paddingVertical: 10,
              borderRadius: 999,
              alignItems: 'center',
            }}
          >
            <Text style={{ color: subTab === 'vouchers' ? COLORS.lime : COLORS.dark, fontWeight: '800', fontSize: 13 }}>
              {t('myVouchers')} ({vouchers.length})
            </Text>
          </Pressable>
        </View>

        {feedback && (
          <View style={{ backgroundColor: COLORS.lime, padding: 12, borderRadius: 14 }}>
            <Text style={{ color: COLORS.dark, fontWeight: '800', fontSize: 13 }}>{feedback}</Text>
          </View>
        )}

        {errorMsg && (
          <View style={{ backgroundColor: '#FEE2E2', padding: 12, borderRadius: 14 }}>
            <Text style={{ color: '#B91C1C', fontWeight: '700', fontSize: 13 }}>{errorMsg}</Text>
          </View>
        )}

        {subTab === 'marketplace' ? (
          <>
            {impact && (
              <Card variant="dark" style={{ gap: 8 }}>
                <LimeBadge label={t('communityImpact')} />
                <Text style={{ color: COLORS.textOnDark, fontSize: 15, fontWeight: '800' }}>
                  {isDe
                    ? `${impact.freshFoodVouchersRedeemed} Fresh-Food-Gutscheine • ${impact.totalPointsDonated.toLocaleString('de-DE')} Pkt gespendet (€${impact.estimatedCharityEur.toFixed(2)})`
                    : `${impact.freshFoodVouchersRedeemed} fresh-food vouchers • ${impact.totalPointsDonated.toLocaleString('en-US')} pts donated (€${impact.estimatedCharityEur.toFixed(2)})`}
                </Text>
              </Card>
            )}

            {/* Search & Affordable Filter */}
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder={isDe ? 'Partner oder Rabatt suchen...' : 'Search partner or deal...'}
                style={{
                  flex: 1,
                  backgroundColor: COLORS.surface,
                  borderWidth: 1,
                  borderColor: COLORS.border,
                  borderRadius: 999,
                  paddingHorizontal: 14,
                  paddingVertical: 9,
                  fontSize: 13,
                  color: COLORS.dark,
                }}
              />
              <Pressable
                onPress={() => setAffordableOnly((v) => !v)}
                style={{
                  backgroundColor: affordableOnly ? COLORS.dark : COLORS.surface,
                  borderWidth: 1,
                  borderColor: affordableOnly ? COLORS.dark : COLORS.border,
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  borderRadius: 999,
                }}
              >
                <Text
                  style={{
                    color: affordableOnly ? COLORS.lime : COLORS.dark,
                    fontWeight: '800',
                    fontSize: 12,
                  }}
                >
                  {isDe ? 'Einlösbar' : 'Affordable'}
                </Text>
              </Pressable>
            </View>

            {/* Category filter chips */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {CATEGORIES.map((cat) => {
                const active = category === cat;
                return (
                  <Pressable
                    key={cat}
                    onPress={() => setCategory(cat)}
                    style={{
                      backgroundColor: active ? COLORS.lime : COLORS.surface,
                      borderWidth: 1,
                      borderColor: active ? COLORS.lime : COLORS.border,
                      paddingHorizontal: 14,
                      paddingVertical: 8,
                      borderRadius: 999,
                    }}
                  >
                    <Text style={{ color: COLORS.dark, fontWeight: '800', fontSize: 12 }}>
                      {REWARD_CATEGORY_LABELS[lang][cat]}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {filteredRewards.length === 0 ? (
              <Card>
                <Text style={{ fontSize: 13, color: COLORS.textSecondary }}>
                  {isDe
                    ? 'Keine Prämien entsprechen deiner aktuellen Suche oder deinem Punktestand.'
                    : 'No rewards match your current filter or points balance.'}
                </Text>
              </Card>
            ) : (
              filteredRewards.map((reward) => {
                const affordable = user.pointsBalance >= reward.pointsCost;
                const isDonation = reward.category === 'donation';
                return (
                  <Card key={reward.id} style={{ gap: 10 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <LimeBadge label={reward.discountLabel} variant={isDonation ? 'dark' : 'lime'} />
                      <Text style={{ fontSize: 14, fontWeight: '900', color: COLORS.dark }}>
                        {reward.pointsCost} {isDe ? 'Pkt' : 'pts'}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>{reward.title}</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.sage }}>{reward.partnerName}</Text>
                    <Text style={{ fontSize: 13, color: COLORS.textSecondary }}>{reward.description}</Text>

                    <Button
                      title={
                        !affordable
                          ? isDe
                            ? `Noch ${reward.pointsCost - user.pointsBalance} Pkt nötig`
                            : `Need ${reward.pointsCost - user.pointsBalance} more pts`
                          : isDonation
                            ? t('donatePoints')
                            : t('redeemNow')
                      }
                      onPress={() => handleRedeem(reward)}
                      disabled={!affordable || busyId !== null}
                      loading={busyId === reward.id}
                      variant={isDonation ? 'dark' : 'lime'}
                    />
                  </Card>
                );
              })
            )}
          </>
        ) : (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {(
                [
                  { id: 'all', en: 'All', de: 'Alle' },
                  { id: 'active', en: 'Active', de: 'Aktiv' },
                  { id: 'redeemed', en: 'Redeemed', de: 'Eingelöst' },
                  { id: 'expired', en: 'Expired', de: 'Abgelaufen' },
                ] as const
              ).map((opt) => {
                const active = voucherFilter === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => setVoucherFilter(opt.id)}
                    style={{
                      backgroundColor: active ? COLORS.dark : COLORS.surface,
                      borderWidth: 1,
                      borderColor: active ? COLORS.dark : COLORS.border,
                      paddingHorizontal: 14,
                      paddingVertical: 7,
                      borderRadius: 999,
                    }}
                  >
                    <Text
                      style={{
                        color: active ? COLORS.lime : COLORS.dark,
                        fontWeight: '800',
                        fontSize: 12,
                      }}
                    >
                      {isDe ? opt.de : opt.en}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {filteredVouchers.length === 0 ? (
              <Card>
                <Text style={{ fontSize: 14, color: COLORS.textSecondary }}>
                  {vouchers.length === 0
                    ? isDe
                      ? 'Noch keine Gutscheine. Löse Punkte im Marktplatz ein, um deinen ersten QR-Code zu erstellen!'
                      : 'No vouchers yet. Redeem points in the Marketplace to generate your first QR code!'
                    : isDe
                      ? 'Keine Gutscheine mit diesem Status.'
                      : 'No vouchers with this status.'}
                </Text>
              </Card>
            ) : (
              filteredVouchers.map((v) => (
                <Pressable key={v.id} onPress={() => router.push(`/voucher/${v.id}`)}>
                  <Card style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <LimeBadge label={v.discountLabel} variant="dark" />
                      <LimeBadge
                        label={formatVoucherStatus(v.status)}
                        variant={v.status === 'active' ? 'lime' : 'muted'}
                      />
                    </View>
                    <Text style={{ fontSize: 16, fontWeight: '800', color: COLORS.dark }}>{v.rewardTitle}</Text>
                    <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>
                      {v.partnerName} • Code: {v.code}
                    </Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.dark, marginTop: 4 }}>
                      {isDe
                        ? 'Tippen, um QR-Code & Countdown zu öffnen →'
                        : 'Tap to open QR code & countdown timer →'}
                    </Text>
                  </Card>
                </Pressable>
              ))
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
