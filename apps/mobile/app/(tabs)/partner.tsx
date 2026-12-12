import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect } from 'expo-router';
import { HabitPillar, RewardCategory, SponsoredChallenge, Voucher } from '@getit/shared';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { LimeBadge } from '../../src/components/LimeBadge';
import { useAuth } from '../../src/context/AuthContext';
import { useLanguage } from '../../src/context/LanguageContext';
import { api } from '../../src/services/api';
import { COLORS } from '../../src/theme/tokens';

export default function PartnerPortalScreen() {
  const { token, user } = useAuth();
  const { t } = useLanguage();

  const [kpis, setKpis] = useState<{
    totalRedemptions: number;
    commissionRevenueEur: number;
    activeOffersCount: number;
    sponsoredChallengesCount: number;
    donatedPointsTotal: number;
    b2bSchoolMonthlyEur: number;
    b2bEmployerMonthlyEur: number;
  } | null>(null);
  const [partners, setPartners] = useState<Array<{ id: string; name: string; category: string; commissionEurPerRedemption: number }>>([]);
  const [challenges, setChallenges] = useState<SponsoredChallenge[]>([]);
  const [samples, setSamples] = useState<Array<{ code: string; title: string; partnerName: string }>>([]);

  // Validator state
  const [codeInput, setCodeInput] = useState('');
  const [validatedVoucher, setValidatedVoucher] = useState<Voucher | null>(null);
  const [validatorMsg, setValidatorMsg] = useState<string | null>(null);

  // Create Offer state
  const [offerPartnerId, setOfferPartnerId] = useState('ptr-supermarket');
  const [offerCategory, setOfferCategory] = useState<RewardCategory>('fresh_food');
  const [offerTitle, setOfferTitle] = useState('');
  const [offerDesc, setOfferDesc] = useState('');
  const [offerDiscount, setOfferDiscount] = useState('25% OFF');
  const [offerCost, setOfferCost] = useState('250');

  // Sponsor Challenge state
  const [chalTitle, setChalTitle] = useState('');
  const [chalPillar, setChalPillar] = useState<HabitPillar>('movement');
  const [chalGoal, setChalGoal] = useState('');
  const [chalPoints, setChalPoints] = useState('100');
  const [chalBudget, setChalBudget] = useState('2000');

  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const loadDashboard = useCallback(async () => {
    if (!token) return;
    const res = await api.getPartnerDashboard(token);
    setKpis(res.kpis);
    setPartners(res.partners);
    setChallenges(res.challenges);
    setSamples(res.activeSampleVouchers);
    if (res.partners.length > 0 && !res.partners.some((p) => p.id === offerPartnerId)) {
      setOfferPartnerId(res.partners[0].id);
    }
  }, [token, offerPartnerId]);

  useEffect(() => {
    loadDashboard().catch(() => {});
  }, [loadDashboard]);

  if (!user || !token) {
    return <Redirect href="/(auth)/welcome" />;
  }

  const handleValidate = async (explicitCode?: string) => {
    const code = (explicitCode ?? codeInput).trim();
    if (!code) return;
    setCodeInput(code);
    setBusy(true);
    setValidatorMsg(null);
    try {
      const res = await api.validateVoucherCode(token, code);
      setValidatedVoucher(res.voucher);
      setValidatorMsg(res.valid ? 'Valid active voucher — ready to redeem at till.' : res.reason ?? 'Invalid');
    } catch (e: unknown) {
      setValidatedVoucher(null);
      setValidatorMsg(e instanceof Error ? e.message : 'Voucher not found');
    } finally {
      setBusy(false);
    }
  };

  const handleMarkRedeemed = async () => {
    if (!validatedVoucher) return;
    setBusy(true);
    try {
      const res = await api.markVoucherRedeemed(token, validatedVoucher.code);
      setValidatedVoucher(res.voucher);
      setValidatorMsg(`Marked as Redeemed! Commission recorded: €${res.commissionEarnedEur.toFixed(2)}`);
      await loadDashboard();
    } catch (e: unknown) {
      setValidatorMsg(e instanceof Error ? e.message : 'Redemption failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateOffer = async () => {
    if (!offerTitle.trim() || !offerDesc.trim()) return;
    setBusy(true);
    try {
      await api.createPartnerOffer(token, {
        partnerId: offerPartnerId,
        title: offerTitle.trim(),
        description: offerDesc.trim(),
        category: offerCategory,
        pointsCost: Number(offerCost) || 250,
        discountLabel: offerDiscount.trim() || '20% OFF',
        expiryHours: 48,
      });
      setOfferTitle('');
      setOfferDesc('');
      setValidatorMsg('New coupon offer published live to the Rewards Marketplace!');
      await loadDashboard();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateChallenge = async () => {
    if (!chalTitle.trim() || !chalGoal.trim()) return;
    setBusy(true);
    try {
      await api.createSponsoredChallenge(token, {
        partnerId: offerPartnerId,
        title: chalTitle.trim(),
        pillar: chalPillar,
        goalDescription: chalGoal.trim(),
        bonusPoints: Number(chalPoints) || 100,
        budgetEur: Number(chalBudget) || 2000,
      });
      setChalTitle('');
      setChalGoal('');
      setValidatorMsg('Sponsored challenge launched!');
      await loadDashboard();
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 640, alignSelf: 'center', width: '100%' }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await loadDashboard().finally(() => setRefreshing(false));
            }}
          />
        }
      >
        <View>
          <LimeBadge label="B2B & RETAIL SIMULATOR" />
          <Text style={{ fontSize: 24, fontWeight: '900', color: COLORS.dark, marginTop: 6 }}>
            {t('partnerPortal')}
          </Text>
        </View>

        {/* KPI Dashboard */}
        {kpis && (
          <Card variant="dark" style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <View>
                <Text style={{ color: COLORS.sage, fontSize: 11, fontWeight: '700' }}>REDEEMED VOUCHERS</Text>
                <Text style={{ color: COLORS.lime, fontSize: 28, fontWeight: '900' }}>{kpis.totalRedemptions}</Text>
              </View>
              <View>
                <Text style={{ color: COLORS.sage, fontSize: 11, fontWeight: '700' }}>COMMISSION REVENUE</Text>
                <Text style={{ color: COLORS.lime, fontSize: 28, fontWeight: '900' }}>
                  €{kpis.commissionRevenueEur.toFixed(2)}
                </Text>
              </View>
              <View>
                <Text style={{ color: COLORS.sage, fontSize: 11, fontWeight: '700' }}>ACTIVE OFFERS</Text>
                <Text style={{ color: COLORS.textOnDark, fontSize: 28, fontWeight: '900' }}>
                  {kpis.activeOffersCount}
                </Text>
              </View>
            </View>
            <Text style={{ color: COLORS.sage, fontSize: 12 }}>
              B2B Licenses: Schools €{kpis.b2bSchoolMonthlyEur.toFixed(2)}/user/mo • Employers €{kpis.b2bEmployerMonthlyEur.toFixed(2)}/user/mo • Donated points: {kpis.donatedPointsTotal}
            </Text>
          </Card>
        )}

        {/* Voucher Validator */}
        <Card style={{ gap: 12 }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>{t('voucherValidator')}</Text>
          <TextInput
            value={codeInput}
            onChangeText={setCodeInput}
            placeholder="Enter voucher code (e.g. GETIT-FRSH-2026)"
            autoCapitalize="characters"
            style={inputStyle}
          />
          {samples.length > 0 && (
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.textSecondary }}>
                Quick-fill active voucher (simulates QR scan):
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {samples.map((s) => (
                  <Pressable
                    key={s.code}
                    onPress={() => handleValidate(s.code)}
                    style={{ backgroundColor: '#EDF1E9', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.dark }}>{s.code}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
          <Button title="Validate Code" onPress={() => handleValidate()} loading={busy} variant="dark" />

          {validatorMsg && (
            <View style={{ backgroundColor: '#EEF8DC', padding: 12, borderRadius: 12 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.dark }}>{validatorMsg}</Text>
            </View>
          )}

          {validatedVoucher && (
            <View style={{ borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 10, gap: 8 }}>
              <Text style={{ fontSize: 15, fontWeight: '800', color: COLORS.dark }}>
                {validatedVoucher.rewardTitle} ({validatedVoucher.partnerName})
              </Text>
              <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>
                Status: {validatedVoucher.status.toUpperCase()} • Code: {validatedVoucher.code}
              </Text>
              {validatedVoucher.status === 'active' && (
                <Button title={t('markAsRedeemed')} onPress={handleMarkRedeemed} loading={busy} variant="lime" />
              )}
            </View>
          )}
        </Card>

        {/* Create Coupon Offer */}
        <Card style={{ gap: 10 }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>{t('createOffer')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {partners.map((p) => (
              <Pressable
                key={p.id}
                onPress={() => setOfferPartnerId(p.id)}
                style={{
                  backgroundColor: offerPartnerId === p.id ? COLORS.dark : '#F0F3EC',
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 999,
                }}
              >
                <Text style={{ color: offerPartnerId === p.id ? COLORS.lime : COLORS.dark, fontSize: 11, fontWeight: '700' }}>
                  {p.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {(['fresh_food', 'drugstore', 'sports_wellness'] as RewardCategory[]).map((cat) => (
              <Pressable
                key={cat}
                onPress={() => setOfferCategory(cat)}
                style={{
                  backgroundColor: offerCategory === cat ? COLORS.lime : '#F0F3EC',
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 999,
                }}
              >
                <Text style={{ color: COLORS.dark, fontSize: 11, fontWeight: '700' }}>{cat}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <TextInput value={offerTitle} onChangeText={setOfferTitle} placeholder="Offer title (e.g. 25% off Organic Berries)" style={inputStyle} />
          <TextInput value={offerDesc} onChangeText={setOfferDesc} placeholder="Short offer terms" style={inputStyle} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput value={offerDiscount} onChangeText={setOfferDiscount} placeholder="Badge (25% OFF)" style={[inputStyle, { flex: 1 }]} />
            <TextInput value={offerCost} onChangeText={setOfferCost} placeholder="Points cost" keyboardType="numeric" style={[inputStyle, { flex: 1 }]} />
          </View>
          <Button title={t('createOffer')} onPress={handleCreateOffer} loading={busy} variant="lime" />
        </Card>

        {/* Sponsor Challenge */}
        <Card style={{ gap: 10 }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>{t('sponsorChallenge')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {(['movement', 'nutrition', 'sleep', 'screen_time'] as HabitPillar[]).map((pil) => (
              <Pressable
                key={pil}
                onPress={() => setChalPillar(pil)}
                style={{
                  backgroundColor: chalPillar === pil ? COLORS.lime : '#F0F3EC',
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 999,
                }}
              >
                <Text style={{ color: COLORS.dark, fontSize: 11, fontWeight: '700' }}>{pil}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <TextInput value={chalTitle} onChangeText={setChalTitle} placeholder="Challenge title" style={inputStyle} />
          <TextInput value={chalGoal} onChangeText={setChalGoal} placeholder="Goal description" style={inputStyle} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput value={chalPoints} onChangeText={setChalPoints} placeholder="Bonus pts" keyboardType="numeric" style={[inputStyle, { flex: 1 }]} />
            <TextInput value={chalBudget} onChangeText={setChalBudget} placeholder="Budget (€)" keyboardType="numeric" style={[inputStyle, { flex: 1 }]} />
          </View>
          <Button title={t('sponsorChallenge')} onPress={handleCreateChallenge} loading={busy} variant="dark" />

          {challenges.map((c) => (
            <View key={c.id} style={{ borderTopWidth: 1, borderTopColor: '#EEF1EC', paddingTop: 8 }}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: COLORS.dark }}>
                {c.title} (+{c.bonusPoints} pts)
              </Text>
              <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>
                {c.partnerName} • €{c.budgetEur} budget • {c.participantsCount} participants
              </Text>
            </View>
          ))}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const inputStyle = {
  backgroundColor: '#F6F7F4',
  borderWidth: 1,
  borderColor: '#E5E9E2',
  borderRadius: 12,
  paddingHorizontal: 14,
  paddingVertical: 10,
  fontSize: 14,
  color: '#111C15',
};
