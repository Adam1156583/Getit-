import React, { useCallback, useEffect, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { HabitPillar, Reward, RewardCategory, SponsoredChallenge, Voucher } from '@getit/shared';
import { Camera, CheckCircle2, LogOut, Plus, QrCode, RefreshCw, Sparkles, Store } from 'lucide-react';
import { supabase } from './lib/supabase';
import { AuthGate } from './components/AuthGate';
import { PartnerOnboarding } from './components/PartnerOnboarding';
import { QrScannerModal } from './components/QrScannerModal';

interface PartnerSummary {
  id: string;
  name: string;
  category: string;
  commissionEurPerRedemption: number;
}

interface DashboardPayload {
  kpis: {
    totalRedemptions: number;
    commissionRevenueEur: number;
    activeOffersCount: number;
    sponsoredChallengesCount: number;
    donatedPointsTotal: number;
    b2bSchoolMonthlyEur: number;
    b2bEmployerMonthlyEur: number;
  };
  partners: PartnerSummary[];
  offers: Reward[];
  challenges: SponsoredChallenge[];
  activeSampleVouchers: Array<{ code: string; title: string; partnerName: string; expiresAt: string }>;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [lang, setLang] = useState<'en' | 'de'>('en');

  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [loadingDash, setLoadingDash] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Validator state
  const [codeInput, setCodeInput] = useState('');
  const [validatedVoucher, setValidatedVoucher] = useState<Voucher | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Create Offer state
  const [selectedPartnerId, setSelectedPartnerId] = useState('');
  const [offerCategory, setOfferCategory] = useState<RewardCategory>('fresh_food');
  const [offerTitle, setOfferTitle] = useState('');
  const [offerDesc, setOfferDesc] = useState('');
  const [offerDiscount, setOfferDiscount] = useState('25% OFF');
  const [offerCost, setOfferCost] = useState('200');

  // Sponsor Challenge state
  const [chalTitle, setChalTitle] = useState('');
  const [chalPillar, setChalPillar] = useState<HabitPillar>('movement');
  const [chalGoal, setChalGoal] = useState('');
  const [chalPoints, setChalPoints] = useState('100');
  const [chalBudget, setChalBudget] = useState('2000');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_evt, nextSession) => {
      setSession(nextSession);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!session) return;
    setLoadingDash(true);
    try {
      const { data, error } = await supabase.rpc('partner_get_dashboard');
      if (error) throw error;
      const payload = data as unknown as DashboardPayload;
      setDashboard(payload);
      if (payload.partners.length > 0 && !payload.partners.some((p) => p.id === selectedPartnerId)) {
        setSelectedPartnerId(payload.partners[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load dashboard');
    } finally {
      setLoadingDash(false);
    }
  }, [session, selectedPartnerId]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas text-dark font-bold">
        Loading getit! Partner Portal...
      </div>
    );
  }

  if (!session) {
    return <AuthGate lang={lang} onToggleLang={() => setLang((l) => (l === 'en' ? 'de' : 'en'))} />;
  }

  if (dashboard && dashboard.partners.length === 0) {
    return (
      <PartnerOnboarding
        lang={lang}
        onLinked={loadDashboard}
        onSignOut={() => supabase.auth.signOut()}
      />
    );
  }

  const handleValidate = async (rawCode?: string) => {
    const input = (rawCode ?? codeInput).trim();
    if (!input) return;
    setCodeInput(input);
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const { data, error } = await supabase.rpc('partner_validate_voucher', { p_code: input });
      if (error) throw error;
      const res = data as unknown as { valid: boolean; voucher: Voucher; reason?: string };
      setValidatedVoucher(res.voucher);
      setStatusMsg(res.valid ? 'Valid active voucher — ready for checkout.' : res.reason ?? 'Invalid');
    } catch (err) {
      setValidatedVoucher(null);
      setErrorMsg(err instanceof Error ? err.message : 'Validation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleMarkRedeemed = async () => {
    if (!validatedVoucher) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase.rpc('partner_redeem_voucher', {
        p_code: validatedVoucher.code,
      });
      if (error) throw error;
      const res = data as unknown as { voucher: Voucher; commissionEarnedEur: number };
      setValidatedVoucher(res.voucher);
      setStatusMsg(`Redeemed! Commission recorded: €${Number(res.commissionEarnedEur).toFixed(2)}`);
      await loadDashboard();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Redemption failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPartnerId || !offerTitle.trim() || !offerDesc.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const { error } = await supabase.rpc('partner_create_offer', {
        p_partner_id: selectedPartnerId,
        p_title: offerTitle.trim(),
        p_description: offerDesc.trim(),
        p_category: offerCategory,
        p_points_cost: Number(offerCost) || 200,
        p_discount_label: offerDiscount.trim() || '20% OFF',
        p_expiry_hours: 48,
      });
      if (error) throw error;
      setOfferTitle('');
      setOfferDesc('');
      setStatusMsg('New offer published live to the mobile app Rewards Marketplace!');
      await loadDashboard();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create offer');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleOffer = async (offer: Reward) => {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('partner_toggle_offer', {
        p_reward_id: offer.id,
        p_active: !offer.active,
      });
      if (error) throw error;
      await loadDashboard();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPartnerId || !chalTitle.trim() || !chalGoal.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const { error } = await supabase.rpc('partner_create_challenge', {
        p_partner_id: selectedPartnerId,
        p_title: chalTitle.trim(),
        p_pillar: chalPillar,
        p_goal_description: chalGoal.trim(),
        p_bonus_points: Number(chalPoints) || 100,
        p_budget_eur: Number(chalBudget) || 2000,
      });
      if (error) throw error;
      setChalTitle('');
      setChalGoal('');
      setStatusMsg('Sponsored challenge launched!');
      await loadDashboard();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create challenge');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-dark">
      {/* Top Bar */}
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="text-2xl font-black tracking-tight">
              getit<span className="text-sage">!</span>
            </span>
            <span className="rounded-full bg-dark px-3 py-1 text-xs font-bold text-lime">
              Partner & B2B Portal
            </span>
            {dashboard?.partners[0] && (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-bold text-muted">
                <Store className="h-3.5 w-3.5" />
                {dashboard.partners.map((p) => p.name).join(', ')}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={loadDashboard}
              disabled={loadingDash}
              className="rounded-full bg-canvas p-2 text-dark hover:bg-border"
              title="Refresh"
            >
              <RefreshCw className={`h-4 w-4 ${loadingDash ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => setLang((l) => (l === 'en' ? 'de' : 'en'))}
              className="rounded-full bg-dark px-3 py-1.5 text-xs font-bold text-lime"
            >
              {lang.toUpperCase()}
            </button>
            <button
              onClick={() => supabase.auth.signOut()}
              className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-bold text-dark hover:bg-canvas"
            >
              <LogOut className="h-3.5 w-3.5" />
              {lang === 'de' ? 'Abmelden' : 'Sign Out'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 p-6">
        {/* KPI Row */}
        {dashboard && (
          <section className="rounded-3xl bg-dark p-6 text-canvas grid gap-6 sm:grid-cols-4">
            <div>
              <p className="text-[11px] font-bold uppercase text-sage">Redeemed Vouchers</p>
              <p className="text-3xl font-black text-lime mt-1">{dashboard.kpis.totalRedemptions}</p>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase text-sage">Commission Revenue</p>
              <p className="text-3xl font-black text-lime mt-1">
                €{Number(dashboard.kpis.commissionRevenueEur).toFixed(2)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase text-sage">Active Offers</p>
              <p className="text-3xl font-black mt-1">{dashboard.kpis.activeOffersCount}</p>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase text-sage">B2B Licensing</p>
              <p className="text-sm font-bold mt-2">
                Schools €{dashboard.kpis.b2bSchoolMonthlyEur.toFixed(2)}/mo • Employers €
                {dashboard.kpis.b2bEmployerMonthlyEur.toFixed(2)}/mo
              </p>
              <p className="text-xs text-sage mt-1">
                Community donated: {dashboard.kpis.donatedPointsTotal.toLocaleString()} pts
              </p>
            </div>
          </section>
        )}

        {statusMsg && (
          <div className="rounded-2xl bg-lime px-4 py-3 text-sm font-extrabold text-dark">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm font-bold text-red-700">
            {errorMsg}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Voucher Redemption Desk */}
          <section className="rounded-3xl bg-surface border border-border p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-black text-lg">
                <QrCode className="h-5 w-5" />
                <span>{lang === 'de' ? 'Gutschein-Kasse (Validator)' : 'Checkout Voucher Validator'}</span>
              </div>
              <button
                onClick={() => setScannerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-dark px-3.5 py-2 text-xs font-bold text-lime"
              >
                <Camera className="h-3.5 w-3.5" />
                Scan QR
              </button>
            </div>

            <div className="flex gap-2">
              <input
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="GETIT-FRSH-XXXXXX"
                className="flex-1 rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm font-mono uppercase outline-none focus:border-dark"
              />
              <button
                disabled={busy}
                onClick={() => handleValidate()}
                className="rounded-full bg-dark px-5 py-2.5 text-xs font-extrabold text-lime"
              >
                Validate
              </button>
            </div>

            {dashboard && dashboard.activeSampleVouchers.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold text-muted">
                  Active customer vouchers for your store:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {dashboard.activeSampleVouchers.map((v) => (
                    <button
                      key={v.code}
                      onClick={() => handleValidate(v.code)}
                      className="rounded-full bg-canvas border border-border px-3 py-1 text-xs font-bold hover:border-dark"
                    >
                      {v.code}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {validatedVoucher && (
              <div className="rounded-2xl border border-border bg-canvas p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-dark px-2.5 py-0.5 text-[11px] font-bold text-lime">
                    {validatedVoucher.discountLabel}
                  </span>
                  <span className="text-xs font-extrabold uppercase">{validatedVoucher.status}</span>
                </div>
                <div>
                  <p className="font-extrabold text-dark">{validatedVoucher.rewardTitle}</p>
                  <p className="text-xs text-muted">
                    {validatedVoucher.partnerName} • Code: {validatedVoucher.code}
                  </p>
                </div>
                {validatedVoucher.status === 'active' && (
                  <button
                    disabled={busy}
                    onClick={handleMarkRedeemed}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-lime py-2.5 text-sm font-extrabold text-dark"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Mark as Redeemed
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Create Coupon Offer */}
          <section className="rounded-3xl bg-surface border border-border p-6 space-y-4">
            <div className="flex items-center gap-2 font-black text-lg">
              <Plus className="h-5 w-5" />
              <span>{lang === 'de' ? 'Neues Angebot veröffentlichen' : 'Publish Coupon Offer'}</span>
            </div>

            <form onSubmit={handleCreateOffer} className="space-y-3">
              {dashboard && dashboard.partners.length > 1 && (
                <select
                  value={selectedPartnerId}
                  onChange={(e) => setSelectedPartnerId(e.target.value)}
                  className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
                >
                  {dashboard.partners.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={offerCategory}
                onChange={(e) => setOfferCategory(e.target.value as RewardCategory)}
                className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
              >
                <option value="fresh_food">Fresh Food & Supermarkets</option>
                <option value="drugstore">Drugstores</option>
                <option value="sports_wellness">Sports & Wellness</option>
              </select>

              <input
                required
                value={offerTitle}
                onChange={(e) => setOfferTitle(e.target.value)}
                placeholder="Offer title (e.g. 25% off Organic Berries)"
                className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
              />

              <input
                required
                value={offerDesc}
                onChange={(e) => setOfferDesc(e.target.value)}
                placeholder="Conditions / description"
                className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
              />

              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  value={offerDiscount}
                  onChange={(e) => setOfferDiscount(e.target.value)}
                  placeholder="25% OFF"
                  className="rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
                />
                <input
                  required
                  type="number"
                  min={50}
                  value={offerCost}
                  onChange={(e) => setOfferCost(e.target.value)}
                  placeholder="Points cost"
                  className="rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-full bg-lime py-2.5 text-sm font-extrabold text-dark"
              >
                Publish Live to Marketplace
              </button>
            </form>
          </section>
        </div>

        {/* Offers Table & Sponsored Challenges */}
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-3xl bg-surface border border-border p-6 space-y-3">
            <h2 className="font-black text-lg">Your Active & Paused Offers</h2>
            <div className="space-y-2.5">
              {dashboard?.offers.map((offer) => (
                <div
                  key={offer.id}
                  className="flex items-center justify-between rounded-2xl border border-border bg-canvas p-3.5"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-sm">{offer.title}</span>
                      <span className="rounded-full bg-dark px-2 py-0.5 text-[10px] font-bold text-lime">
                        {offer.discountLabel}
                      </span>
                    </div>
                    <p className="text-xs text-muted">
                      {offer.pointsCost} pts • Stock: {offer.stockRemaining}
                    </p>
                  </div>
                  <button
                    disabled={busy}
                    onClick={() => handleToggleOffer(offer)}
                    className={`rounded-full px-3 py-1 text-xs font-bold ${
                      offer.active ? 'bg-lime text-dark' : 'bg-border text-muted'
                    }`}
                  >
                    {offer.active ? 'Active' : 'Paused'}
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-3xl bg-surface border border-border p-6 space-y-4">
            <div className="flex items-center gap-2 font-black text-lg">
              <Sparkles className="h-5 w-5" />
              <span>Sponsor a Community Challenge</span>
            </div>

            <form onSubmit={handleCreateChallenge} className="space-y-3">
              <select
                value={chalPillar}
                onChange={(e) => setChalPillar(e.target.value as HabitPillar)}
                className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
              >
                <option value="movement">Movement</option>
                <option value="nutrition">Nutrition</option>
                <option value="sleep">Sleep</option>
                <option value="screen_time">Screen Time</option>
              </select>
              <input
                required
                value={chalTitle}
                onChange={(e) => setChalTitle(e.target.value)}
                placeholder="Challenge title"
                className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
              />
              <input
                required
                value={chalGoal}
                onChange={(e) => setChalGoal(e.target.value)}
                placeholder="Goal description"
                className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  min={10}
                  value={chalPoints}
                  onChange={(e) => setChalPoints(e.target.value)}
                  placeholder="Bonus points"
                  className="rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
                />
                <input
                  type="number"
                  min={100}
                  value={chalBudget}
                  onChange={(e) => setChalBudget(e.target.value)}
                  placeholder="Budget (€)"
                  className="rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-full bg-dark py-2.5 text-sm font-extrabold text-lime"
              >
                Launch Sponsored Challenge
              </button>
            </form>

            <div className="space-y-2 pt-2 border-t border-border">
              {dashboard?.challenges.map((c) => (
                <div key={c.id} className="text-xs">
                  <span className="font-extrabold text-dark">{c.title}</span> (+{c.bonusPoints} pts) —{' '}
                  <span className="text-muted">€{c.budgetEur} budget</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={(decoded) => handleValidate(decoded)}
      />
    </div>
  );
}
