import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import {
  HabitPillar,
  LEGAL_POLICY_VERSION,
  PILLAR_LABELS,
  REWARD_CATEGORY_LABELS,
  Reward,
  RewardCategory,
  SponsoredChallenge,
  Voucher,
  extractVoucherCode,
  formatLocalDateKey,
  getErrorMessage,
} from '@getit/shared';
import { BarChart3, Building2, Camera, CheckCircle2, Download, LogOut, Pencil, Plus, QrCode, RefreshCw, Search, Sparkles, Store, X } from 'lucide-react';
import { supabase } from './lib/supabase';
import {
  RedemptionHistoryItem,
  buildLast7DaysSeries,
  buildRedemptionsCsv,
  calculateB2bEstimate,
  filterRedemptionHistory,
} from './lib/analytics';
import { AuthGate } from './components/AuthGate';
import { LegalModal, PartnerLegalTab } from './components/LegalModal';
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

interface AdminOverviewPayload {
  isAdmin: boolean;
  counts?: {
    users: number;
    partners: number;
    waitlistTotal: number;
    waitlistConfirmed: number;
    b2bInquiriesCount: number;
  };
  recentB2bInquiries?: Array<{
    id: string;
    organizationName: string;
    organizationType: string;
    contactEmail: string;
    estimatedSeats: number;
    notes: string;
    source: string;
    createdAt: string;
  }>;
  activeBattles?: Array<{
    id: string;
    weekLabel: string;
    clubAName: string;
    clubBName: string;
    clubAScore: number;
    clubBScore: number;
    endsAt: string;
    status: string;
  }>;
}

function captureInitialPartnerAuthState(): { recoveryIntent: boolean; authError: string | null } {
  if (typeof window === 'undefined') {
    return { recoveryIntent: false, authError: null };
  }
  const searchParams = new URLSearchParams(window.location.search);
  const hashRaw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(hashRaw);

  const errDesc =
    hashParams.get('error_description') ??
    searchParams.get('error_description') ??
    hashParams.get('error') ??
    searchParams.get('error');
  const hasError = Boolean(errDesc);
  const recoveryIntent =
    !hasError &&
    (hashParams.get('type') === 'recovery' || searchParams.get('type') === 'recovery');

  if (hasError || searchParams.has('type')) {
    searchParams.delete('type');
    searchParams.delete('error');
    searchParams.delete('error_code');
    searchParams.delete('error_description');
    const nextQs = searchParams.toString();
    const nextHash = hasError ? '' : window.location.hash;
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}${nextHash}`
    );
  }
  return {
    recoveryIntent,
    authError: errDesc ? errDesc.replace(/\+/g, ' ') : null,
  };
}

const INITIAL_AUTH_STATE = captureInitialPartnerAuthState();

function localizeVoucherReason(reason: string | undefined, isDe: boolean): string {
  if (!isDe) {
    return reason ?? 'Voucher is invalid or expired.';
  }
  if (!reason) return 'Gutschein ist ungültig oder abgelaufen.';
  if (/redeemed/i.test(reason)) return 'Gutschein wurde bereits eingelöst.';
  if (/expired/i.test(reason)) return 'Gutschein ist abgelaufen.';
  return reason;
}

function localizeVoucherStatus(status: string, isDe: boolean): string {
  if (!isDe) return status;
  if (status === 'active') return 'AKTIV';
  if (status === 'redeemed') return 'EINGELÖST';
  if (status === 'expired') return 'ABGELAUFEN';
  return status;
}

async function copyPartnerText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [lang, setLang] = useState<'en' | 'de'>('en');

  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [history, setHistory] = useState<RedemptionHistoryItem[]>([]);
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

  // Password recovery state
  const initialRecoveryRef = useRef(INITIAL_AUTH_STATE.recoveryIntent);
  const [recoveryMode, setRecoveryMode] = useState(INITIAL_AUTH_STATE.recoveryIntent);
  const [initialAuthError, setInitialAuthError] = useState<string | null>(INITIAL_AUTH_STATE.authError);
  const [newPassword, setNewPassword] = useState('');
  const [recoveryMsg, setRecoveryMsg] = useState<string | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  // B2B License ROI Estimator & Ledger filter state
  const [b2bPlan, setB2bPlan] = useState<'school' | 'employer'>('school');
  const [b2bSeats, setB2bSeats] = useState(250);
  const [showB2bQuote, setShowB2bQuote] = useState(false);
  const [b2bQuoteOrg, setB2bQuoteOrg] = useState('');
  const [b2bQuoteEmail, setB2bQuoteEmail] = useState('');
  const [b2bQuoteNotes, setB2bQuoteNotes] = useState('');
  const [b2bQuoteConsent, setB2bQuoteConsent] = useState(false);
  const [b2bQuoteBusy, setB2bQuoteBusy] = useState(false);
  const [b2bQuoteStatus, setB2bQuoteStatus] = useState<string | null>(null);
  const [b2bQuoteError, setB2bQuoteError] = useState<string | null>(null);
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [editingOfferId, setEditingOfferId] = useState<string | null>(null);
  const [editOfferCost, setEditOfferCost] = useState('200');
  const [editOfferDiscount, setEditOfferDiscount] = useState('');
  const [legalTab, setLegalTab] = useState<PartnerLegalTab>(null);
  const [generatedInvite, setGeneratedInvite] = useState<{ code: string; expiresAt: string } | null>(null);
  const [adminOverview, setAdminOverview] = useState<AdminOverviewPayload | null>(null);

  const isDe = lang === 'de';
  const userId = session?.user?.id ?? null;
  const dashReqSeqRef = useRef(0);
  const validateReqSeqRef = useRef(0);
  const actionBusyRef = useRef(false);
  const activeUserIdRef = useRef<string | null>(null);
  const isDeRef = useRef(isDe);
  activeUserIdRef.current = userId;
  isDeRef.current = isDe;

  const last7Days = useMemo(() => buildLast7DaysSeries(history), [history]);
  const filteredHistory = useMemo(
    () => filterRedemptionHistory(history, ledgerSearch),
    [history, ledgerSearch]
  );
  const filteredCommissionTotal = useMemo(
    () =>
      filteredHistory.reduce(
        (sum, item) => sum + Number(item.commissionRecordedEur ?? 0),
        0
      ),
    [filteredHistory]
  );
  const b2bEstimate = useMemo(() => calculateB2bEstimate(b2bPlan, b2bSeats), [b2bPlan, b2bSeats]);

  const maxDailyCount = Math.max(1, ...last7Days.map((d) => d.count));

  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (data.session && initialRecoveryRef.current) {
          setRecoveryMode(true);
        } else if (!data.session) {
          setRecoveryMode(false);
        }
        setSession(data.session);
        setAuthReady(true);
      })
      .catch(() => {
        setAuthReady(true);
      });
    const { data: sub } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'INITIAL_SESSION') {
        return;
      }
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryMode(true);
      }
      if (!nextSession || event === 'SIGNED_OUT') {
        dashReqSeqRef.current++;
        validateReqSeqRef.current++;
        actionBusyRef.current = false;
        setBusy(false);
        setLoadingDash(false);
        setDashboard(null);
        setHistory([]);
        setAdminOverview(null);
        setValidatedVoucher(null);
        setGeneratedInvite(null);
        setStatusMsg(null);
        setErrorMsg(null);
        setSelectedPartnerId('');
        setCodeInput('');
        setOfferTitle('');
        setOfferDesc('');
        setChalTitle('');
        setChalGoal('');
        setEditingOfferId(null);
        setEditOfferCost('200');
        setEditOfferDiscount('');
        setLedgerSearch('');
        setScannerOpen(false);
        setNewPassword('');
        setRecoveryMsg(null);
        setRecoveryError(null);
        setShowB2bQuote(false);
        setB2bQuoteOrg('');
        setB2bQuoteEmail('');
        setB2bQuoteNotes('');
        setB2bQuoteConsent(false);
        setB2bQuoteStatus(null);
        setB2bQuoteError(null);
        if (event === 'SIGNED_OUT') {
          setRecoveryMode(false);
          setInitialAuthError(null);
        }
      }
      setSession(nextSession);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    setGeneratedInvite(null);
  }, [selectedPartnerId]);

  const loadDashboard = useCallback(async () => {
    if (!userId || recoveryMode) return;
    const reqSeq = ++dashReqSeqRef.current;
    const reqUserId = userId;
    setLoadingDash(true);
    try {
      const [dashRes, histRes, adminRes] = await Promise.all([
        supabase.rpc('partner_get_dashboard'),
        supabase.rpc('partner_get_redemption_history'),
        supabase.rpc('admin_get_overview'),
      ]);
      if (reqSeq !== dashReqSeqRef.current || activeUserIdRef.current !== reqUserId) {
        return;
      }
      if (dashRes.error) throw dashRes.error;
      const payload = dashRes.data as unknown as DashboardPayload;
      setDashboard(payload);
      if (!histRes.error && Array.isArray(histRes.data)) {
        setHistory(histRes.data as unknown as RedemptionHistoryItem[]);
      }
      if (!adminRes.error && adminRes.data) {
        const ov = adminRes.data as unknown as AdminOverviewPayload;
        setAdminOverview(ov.isAdmin ? ov : null);
      } else {
        setAdminOverview(null);
      }
      if (payload.partners.length > 0) {
        setSelectedPartnerId((prev) =>
          payload.partners.some((p) => p.id === prev) ? prev : payload.partners[0].id
        );
      } else {
        setSelectedPartnerId('');
      }
    } catch (err) {
      if (reqSeq !== dashReqSeqRef.current || activeUserIdRef.current !== reqUserId) {
        return;
      }
      setErrorMsg(
        getErrorMessage(
          err,
          isDeRef.current ? 'Dashboard konnte nicht geladen werden.' : 'Unable to load dashboard'
        )
      );
    } finally {
      if (reqSeq === dashReqSeqRef.current) {
        setLoadingDash(false);
      }
    }
  }, [userId, recoveryMode]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (!userId || recoveryMode) return;
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') {
        void loadDashboard();
      }
    };
    const intervalId = window.setInterval(refreshIfVisible, 30000);
    document.addEventListener('visibilitychange', refreshIfVisible);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [userId, recoveryMode, loadDashboard]);

  const handleSignOut = async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        await supabase.auth.signOut({ scope: 'local' });
      }
    } catch {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas text-dark font-bold">
        {isDe ? 'getit! Partner-Portal wird geladen...' : 'Loading getit! Partner Portal...'}
      </div>
    );
  }

  if (!session) {
    return (
      <AuthGate
        lang={lang}
        onToggleLang={() => setLang((l) => (l === 'en' ? 'de' : 'en'))}
        initialError={initialAuthError}
      />
    );
  }

  if (recoveryMode) {
    const handleRecoverySubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setRecoveryError(null);
      setRecoveryMsg(null);
      setBusy(true);
      try {
        if (newPassword.length < 6) {
          throw new Error(
            isDe ? 'Passwort muss mindestens 6 Zeichen haben.' : 'Password must be at least 6 characters.'
          );
        }
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        if (error) throw error;
        setNewPassword('');
        setRecoveryMsg(null);
        setRecoveryError(null);
        setStatusMsg(isDe ? 'Neues Passwort gespeichert!' : 'New password saved!');
        setRecoveryMode(false);
      } catch (err) {
        setRecoveryError(
          getErrorMessage(
            err,
            isDe ? 'Passwort konnte nicht aktualisiert werden.' : 'Failed to update password'
          )
        );
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
        <form
          onSubmit={handleRecoverySubmit}
          className="w-full max-w-md rounded-3xl bg-surface border border-border p-6 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h1 className="text-xl font-black text-dark">
              {isDe ? 'Neues Passwort festlegen' : 'Set New Password'}
            </h1>
            <button
              type="button"
              onClick={() => setLang((l) => (l === 'en' ? 'de' : 'en'))}
              className="rounded-full bg-dark px-3 py-1 text-xs font-bold text-lime"
            >
              {lang.toUpperCase()}
            </button>
          </div>
          <p className="text-xs text-muted">
            {isDe
              ? 'Vergib ein neues Passwort für dein getit! Partner-Konto.'
              : 'Enter a new password for your getit! Partner account.'}
          </p>
          <input
            required
            type="password"
            minLength={6}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="••••••••"
            className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm outline-none focus:border-dark"
          />
          {recoveryError && (
            <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-bold text-red-700">
              {recoveryError}
            </div>
          )}
          {recoveryMsg && (
            <div className="rounded-xl bg-lime/30 border border-lime p-3 text-xs font-bold text-dark">
              {recoveryMsg}
            </div>
          )}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="flex-1 rounded-full bg-lime py-2.5 text-sm font-extrabold text-dark"
            >
              {busy ? '...' : isDe ? 'Passwort speichern' : 'Save Password'}
            </button>
            <button
              type="button"
              onClick={() => {
                setNewPassword('');
                setRecoveryMsg(null);
                setRecoveryError(null);
                setRecoveryMode(false);
              }}
              className="rounded-full border border-border px-4 py-2.5 text-xs font-bold text-dark"
            >
              {isDe ? 'Abbrechen' : 'Cancel'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (!dashboard && loadingDash) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas text-dark font-bold">
        {isDe ? 'Partner-Dashboard wird geladen...' : 'Loading Partner Dashboard...'}
      </div>
    );
  }

  if (!dashboard && !loadingDash) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-md rounded-3xl bg-surface border border-border p-6 space-y-4 text-center shadow-sm">
          <h1 className="text-lg font-black text-dark">
            {isDe ? 'Dashboard konnte nicht geladen werden' : 'Unable to Load Dashboard'}
          </h1>
          {errorMsg && (
            <p className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-bold text-red-700">
              {errorMsg}
            </p>
          )}
          <div className="flex gap-2 justify-center">
            <button
              type="button"
              onClick={loadDashboard}
              className="rounded-full bg-dark px-5 py-2 text-xs font-extrabold text-lime"
            >
              {isDe ? 'Erneut versuchen' : 'Retry'}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-full border border-border px-5 py-2 text-xs font-bold text-dark"
            >
              {isDe ? 'Abmelden' : 'Sign Out'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (dashboard && dashboard.partners.length === 0 && !adminOverview?.isAdmin) {
    return (
      <PartnerOnboarding
        lang={lang}
        onToggleLang={() => setLang((l) => (l === 'en' ? 'de' : 'en'))}
        isAdmin={Boolean(adminOverview?.isAdmin)}
        onLinked={loadDashboard}
        onSignOut={handleSignOut}
      />
    );
  }

  const handleValidate = async (rawCode?: string) => {
    const normalized = extractVoucherCode(rawCode ?? codeInput);
    if (!normalized || actionBusyRef.current) return;
    const reqUserId = activeUserIdRef.current;
    const reqSeq = ++validateReqSeqRef.current;
    actionBusyRef.current = true;
    setCodeInput(normalized);
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const { data, error } = await supabase.rpc('partner_validate_voucher', { p_code: normalized });
      if (reqSeq !== validateReqSeqRef.current || activeUserIdRef.current !== reqUserId) return;
      if (error) throw error;
      const res = data as unknown as { valid: boolean; voucher: Voucher; reason?: string };
      setValidatedVoucher(res.voucher);
      if (res.valid) {
        setStatusMsg(
          isDe
            ? 'Gültiger aktiver Gutschein — bereit für die Kasse.'
            : 'Valid active voucher — ready for checkout.'
        );
      } else {
        setErrorMsg(localizeVoucherReason(res.reason, isDe));
      }
    } catch (err) {
      if (reqSeq !== validateReqSeqRef.current || activeUserIdRef.current !== reqUserId) return;
      setValidatedVoucher(null);
      setErrorMsg(getErrorMessage(err, isDe ? 'Prüfung fehlgeschlagen.' : 'Validation failed'));
    } finally {
      if (reqSeq === validateReqSeqRef.current) {
        actionBusyRef.current = false;
        setBusy(false);
      }
    }
  };

  const handleMarkRedeemed = async () => {
    if (!validatedVoucher || actionBusyRef.current) return;
    const reqUserId = activeUserIdRef.current;
    actionBusyRef.current = true;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const { data, error } = await supabase.rpc('partner_redeem_voucher', {
        p_code: validatedVoucher.code,
      });
      if (activeUserIdRef.current !== reqUserId) return;
      if (error) throw error;
      const res = data as unknown as { voucher: Voucher; commissionEarnedEur: number };
      setValidatedVoucher(res.voucher);
      setStatusMsg(
        isDe
          ? `Eingelöst! Provision verbucht: €${Number(res.commissionEarnedEur).toFixed(2)}`
          : `Redeemed! Commission recorded: €${Number(res.commissionEarnedEur).toFixed(2)}`
      );
      await loadDashboard();
    } catch (err) {
      if (activeUserIdRef.current === reqUserId) {
        setErrorMsg(getErrorMessage(err, isDe ? 'Einlösung fehlgeschlagen.' : 'Redemption failed'));
      }
    } finally {
      actionBusyRef.current = false;
      setBusy(false);
    }
  };

  const handleCreateOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (actionBusyRef.current) return;
    const reqUserId = activeUserIdRef.current;
    setErrorMsg(null);
    setStatusMsg(null);
    if (!selectedPartnerId) {
      setErrorMsg(
        isDe
          ? 'Kein verknüpftes Partner-Geschäft ausgewählt.'
          : 'No linked partner organization selected.'
      );
      return;
    }
    const title = offerTitle.trim();
    const desc = offerDesc.trim();
    const discount = offerDiscount.trim();
    const parsedCost = Number(offerCost);
    if (title.length < 2 || title.length > 120) {
      setErrorMsg(
        isDe
          ? 'Angebotstitel muss zwischen 2 und 120 Zeichen lang sein.'
          : 'Offer title must be between 2 and 120 characters.'
      );
      return;
    }
    if (desc.length < 2 || desc.length > 500) {
      setErrorMsg(
        isDe
          ? 'Beschreibung muss zwischen 2 und 500 Zeichen lang sein.'
          : 'Description must be between 2 and 500 characters.'
      );
      return;
    }
    if (discount.length < 2 || discount.length > 60) {
      setErrorMsg(
        isDe
          ? 'Rabatt-Label muss zwischen 2 und 60 Zeichen lang sein.'
          : 'Discount label must be between 2 and 60 characters.'
      );
      return;
    }
    if (!Number.isFinite(parsedCost) || parsedCost < 50 || parsedCost > 100000) {
      setErrorMsg(
        isDe
          ? 'Punktepreis muss zwischen 50 und 100.000 liegen.'
          : 'Points cost must be between 50 and 100,000.'
      );
      return;
    }
    actionBusyRef.current = true;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('partner_create_offer', {
        p_partner_id: selectedPartnerId,
        p_title: title,
        p_description: desc,
        p_category: offerCategory,
        p_points_cost: Math.round(parsedCost),
        p_discount_label: discount,
        p_expiry_hours: 48,
      });
      if (activeUserIdRef.current !== reqUserId) return;
      if (error) throw error;
      setOfferTitle('');
      setOfferDesc('');
      setStatusMsg(
        isDe
          ? 'Neues Angebot gespeichert!'
          : 'New offer saved!'
      );
      await loadDashboard();
    } catch (err) {
      if (activeUserIdRef.current === reqUserId) {
        setErrorMsg(getErrorMessage(err, isDe ? 'Angebot konnte nicht erstellt werden.' : 'Failed to create offer'));
      }
    } finally {
      actionBusyRef.current = false;
      setBusy(false);
    }
  };

  const handleToggleOffer = async (offer: Reward) => {
    if (actionBusyRef.current) return;
    const reqUserId = activeUserIdRef.current;
    actionBusyRef.current = true;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const { error } = await supabase.rpc('partner_toggle_offer', {
        p_reward_id: offer.id,
        p_active: !offer.active,
      });
      if (activeUserIdRef.current !== reqUserId) return;
      if (error) throw error;
      await loadDashboard();
    } catch (err) {
      if (activeUserIdRef.current === reqUserId) {
        setErrorMsg(
          getErrorMessage(err, isDe ? 'Angebotsstatus konnte nicht aktualisiert werden.' : 'Failed to update offer status')
        );
      }
    } finally {
      actionBusyRef.current = false;
      setBusy(false);
    }
  };

  const handleRestockOffer = async (offer: Reward, delta: number) => {
    if (actionBusyRef.current) return;
    const reqUserId = activeUserIdRef.current;
    actionBusyRef.current = true;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const { error } = await supabase.rpc('partner_update_offer', {
        p_reward_id: offer.id,
        p_stock_delta: delta,
      });
      if (activeUserIdRef.current !== reqUserId) return;
      if (error) throw error;
      setStatusMsg(
        isDe
          ? `+${delta} Bestand für "${offer.title}" hinzugefügt!`
          : `Added +${delta} stock to "${offer.title}"!`
      );
      await loadDashboard();
    } catch (err) {
      if (activeUserIdRef.current === reqUserId) {
        setErrorMsg(getErrorMessage(err, isDe ? 'Bestand konnte nicht erhöht werden.' : 'Failed to restock offer'));
      }
    } finally {
      actionBusyRef.current = false;
      setBusy(false);
    }
  };

  const handleStartEditOffer = (offer: Reward) => {
    setEditingOfferId(offer.id);
    setEditOfferCost(String(offer.pointsCost));
    setEditOfferDiscount(offer.discountLabel);
  };

  const handleSaveEditOffer = async (offerId: string) => {
    if (actionBusyRef.current) return;
    const reqUserId = activeUserIdRef.current;
    setErrorMsg(null);
    setStatusMsg(null);
    const parsedCost = Number(editOfferCost);
    const trimmedDiscount = editOfferDiscount.trim();
    if (!Number.isFinite(parsedCost) || parsedCost < 50 || parsedCost > 100000) {
      setErrorMsg(
        isDe
          ? 'Punktepreis muss zwischen 50 und 100.000 liegen.'
          : 'Points cost must be between 50 and 100,000.'
      );
      return;
    }
    if (trimmedDiscount.length < 2 || trimmedDiscount.length > 60) {
      setErrorMsg(
        isDe
          ? 'Rabatt-Label muss zwischen 2 und 60 Zeichen lang sein.'
          : 'Discount label must be between 2 and 60 characters.'
      );
      return;
    }
    actionBusyRef.current = true;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('partner_update_offer', {
        p_reward_id: offerId,
        p_stock_delta: 0,
        p_points_cost: Math.round(parsedCost),
        p_discount_label: trimmedDiscount,
      });
      if (activeUserIdRef.current !== reqUserId) return;
      if (error) throw error;
      setEditingOfferId(null);
      setStatusMsg(isDe ? 'Angebot aktualisiert!' : 'Offer updated!');
      await loadDashboard();
    } catch (err) {
      if (activeUserIdRef.current === reqUserId) {
        setErrorMsg(getErrorMessage(err, isDe ? 'Angebot konnte nicht aktualisiert werden.' : 'Failed to update offer'));
      }
    } finally {
      actionBusyRef.current = false;
      setBusy(false);
    }
  };

  const handleCreateChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (actionBusyRef.current) return;
    const reqUserId = activeUserIdRef.current;
    setErrorMsg(null);
    setStatusMsg(null);
    if (!selectedPartnerId) {
      setErrorMsg(
        isDe
          ? 'Kein verknüpftes Partner-Geschäft ausgewählt.'
          : 'No linked partner organization selected.'
      );
      return;
    }
    const title = chalTitle.trim();
    const goal = chalGoal.trim();
    const parsedPoints = Number(chalPoints);
    const parsedBudget = Number(chalBudget);
    if (title.length < 2 || title.length > 120) {
      setErrorMsg(
        isDe
          ? 'Challenge-Titel muss zwischen 2 und 120 Zeichen lang sein.'
          : 'Challenge title must be between 2 and 120 characters.'
      );
      return;
    }
    if (goal.length < 2 || goal.length > 500) {
      setErrorMsg(
        isDe
          ? 'Zielbeschreibung muss zwischen 2 und 500 Zeichen lang sein.'
          : 'Goal description must be between 2 and 500 characters.'
      );
      return;
    }
    if (!Number.isFinite(parsedPoints) || parsedPoints < 10 || parsedPoints > 1000) {
      setErrorMsg(
        isDe
          ? 'Bonuspunkte müssen zwischen 10 und 1.000 liegen.'
          : 'Bonus points must be between 10 and 1,000.'
      );
      return;
    }
    if (!Number.isFinite(parsedBudget) || parsedBudget < 100 || parsedBudget > 1000000) {
      setErrorMsg(
        isDe
          ? 'Budget muss zwischen €100 und €1.000.000 liegen.'
          : 'Budget must be between €100 and €1,000,000.'
      );
      return;
    }
    actionBusyRef.current = true;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('partner_create_challenge', {
        p_partner_id: selectedPartnerId,
        p_title: title,
        p_pillar: chalPillar,
        p_goal_description: goal,
        p_bonus_points: Math.round(parsedPoints),
        p_budget_eur: Math.round(parsedBudget),
      });
      if (activeUserIdRef.current !== reqUserId) return;
      if (error) throw error;
      setChalTitle('');
      setChalGoal('');
      setStatusMsg(isDe ? 'Gesponserte Challenge gestartet!' : 'Sponsored challenge launched!');
      await loadDashboard();
    } catch (err) {
      if (activeUserIdRef.current === reqUserId) {
        setErrorMsg(getErrorMessage(err, isDe ? 'Challenge konnte nicht gestartet werden.' : 'Failed to create challenge'));
      }
    } finally {
      actionBusyRef.current = false;
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildRedemptionsCsv(filteredHistory);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `getit-partner-redemptions-${formatLocalDateKey()}.csv`;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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
              title={isDe ? 'Aktualisieren' : 'Refresh'}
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
              onClick={handleSignOut}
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
              <p className="text-[11px] font-bold uppercase text-sage">
                {isDe ? 'Eingelöste Gutscheine' : 'Redeemed Vouchers'}
              </p>
              <p className="text-3xl font-black text-lime mt-1">{dashboard.kpis.totalRedemptions}</p>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase text-sage">
                {isDe ? 'Provisionserlös' : 'Commission Revenue'}
              </p>
              <p className="text-3xl font-black text-lime mt-1">
                €{Number(dashboard.kpis.commissionRevenueEur).toFixed(2)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase text-sage">
                {isDe ? 'Aktive Angebote' : 'Active Offers'}
              </p>
              <p className="text-3xl font-black mt-1">{dashboard.kpis.activeOffersCount}</p>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase text-sage">
                {isDe ? 'B2B-Lizenzen' : 'B2B Licensing'}
              </p>
              <p className="text-sm font-bold mt-2">
                {isDe ? 'Schulen' : 'Schools'} €{dashboard.kpis.b2bSchoolMonthlyEur.toFixed(2)}
                {isDe ? '/Mon.' : '/mo'} •{' '}
                {isDe ? 'Firmen' : 'Employers'} €{dashboard.kpis.b2bEmployerMonthlyEur.toFixed(2)}
                {isDe ? '/Mon.' : '/mo'}
              </p>
              <p className="text-xs text-sage mt-1">
                {isDe ? 'Community-Spenden' : 'Community donated'}:{' '}
                {dashboard.kpis.donatedPointsTotal.toLocaleString(isDe ? 'de-DE' : 'en-US')} pts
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
                type="button"
                disabled={busy}
                onClick={() => setScannerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-dark px-3.5 py-2 text-xs font-bold text-lime disabled:opacity-50"
              >
                <Camera className="h-3.5 w-3.5" />
                {isDe ? 'QR scannen' : 'Scan QR'}
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleValidate();
              }}
              className="flex gap-2"
            >
              <input
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="GETIT-FRSH-XXXXXX"
                className="flex-1 rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm font-mono uppercase outline-none focus:border-dark"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-full bg-dark px-5 py-2.5 text-xs font-extrabold text-lime"
              >
                {isDe ? 'Prüfen' : 'Validate'}
              </button>
            </form>

            {dashboard && dashboard.activeSampleVouchers.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold text-muted">
                  {isDe
                    ? 'Aktive Kunden-Gutscheine für dein Geschäft (Vorschau):'
                    : 'Active customer vouchers for your store (preview):'}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {dashboard.activeSampleVouchers.map((v, idx) => (
                    <span
                      key={`${v.code}-${idx}`}
                      className="rounded-full bg-canvas border border-border px-3 py-1 text-xs font-mono font-bold text-muted"
                    >
                      {v.code}
                    </span>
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
                  <span className="text-xs font-extrabold uppercase">
                    {localizeVoucherStatus(validatedVoucher.status, isDe)}
                  </span>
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
                    {isDe ? 'Als eingelöst markieren' : 'Mark as Redeemed'}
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
              {!selectedPartnerId && (
                <p className="rounded-xl border border-border bg-canvas px-3.5 py-2 text-xs text-muted">
                  {isDe
                    ? 'Für Angebote ist ein verknüpftes Partner-Geschäft erforderlich.'
                    : 'A linked partner organization is required to publish offers.'}
                </p>
              )}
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
                <option value="fresh_food">{REWARD_CATEGORY_LABELS[lang].fresh_food}</option>
                <option value="drugstore">{REWARD_CATEGORY_LABELS[lang].drugstore}</option>
                <option value="sports_wellness">{REWARD_CATEGORY_LABELS[lang].sports_wellness}</option>
              </select>

              <input
                required
                minLength={2}
                maxLength={120}
                value={offerTitle}
                onChange={(e) => setOfferTitle(e.target.value)}
                placeholder={
                  isDe
                    ? 'Angebotstitel (z. B. 25% auf Bio-Beeren)'
                    : 'Offer title (e.g. 25% off Organic Berries)'
                }
                className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
              />

              <input
                required
                minLength={2}
                maxLength={500}
                value={offerDesc}
                onChange={(e) => setOfferDesc(e.target.value)}
                placeholder={isDe ? 'Bedingungen / Beschreibung' : 'Conditions / description'}
                className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
              />

              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  minLength={2}
                  maxLength={60}
                  value={offerDiscount}
                  onChange={(e) => setOfferDiscount(e.target.value)}
                  placeholder={isDe ? '25% RABATT' : '25% OFF'}
                  className="rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
                />
                <input
                  required
                  type="number"
                  min={50}
                  max={100000}
                  value={offerCost}
                  onChange={(e) => setOfferCost(e.target.value)}
                  placeholder={isDe ? 'Punktepreis' : 'Points cost'}
                  className="rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={busy || !selectedPartnerId}
                className="w-full rounded-full bg-lime py-2.5 text-sm font-extrabold text-dark disabled:opacity-50"
              >
                {isDe ? 'Live im Marktplatz veröffentlichen' : 'Publish Live to Marketplace'}
              </button>
            </form>
          </section>
        </div>

        {/* Offers Table & Sponsored Challenges */}
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-3xl bg-surface border border-border p-6 space-y-3">
            <h2 className="font-black text-lg">
              {isDe ? 'Deine aktiven & pausierten Angebote' : 'Your Active & Paused Offers'}
            </h2>
            <div className="space-y-2.5">
              {dashboard?.offers.map((offer) => (
                <div
                  key={offer.id}
                  className="rounded-2xl border border-border bg-canvas p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-sm">{offer.title}</span>
                        <span className="rounded-full bg-dark px-2 py-0.5 text-[10px] font-bold text-lime">
                          {offer.discountLabel}
                        </span>
                      </div>
                      <p className="text-xs text-muted flex items-center gap-2 flex-wrap">
                        <span>
                          {offer.pointsCost} pts • {isDe ? 'Bestand' : 'Stock'}: {offer.stockRemaining}
                        </span>
                        {offer.stockRemaining < 15 && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-800">
                            {isDe ? 'Niedriger Bestand' : 'Low Stock'}
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStartEditOffer(offer)}
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-1 text-xs font-bold text-dark hover:border-dark"
                      >
                        <Pencil className="h-3 w-3" />
                        {isDe ? 'Bearbeiten' : 'Edit'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRestockOffer(offer, 50)}
                        className="rounded-full border border-border bg-surface px-2.5 py-1 text-xs font-bold text-dark hover:border-dark"
                      >
                        +50 {isDe ? 'Bestand' : 'Stock'}
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => handleToggleOffer(offer)}
                        className={`rounded-full px-3 py-1 text-xs font-bold ${
                          offer.active ? 'bg-lime text-dark' : 'bg-border text-muted'
                        }`}
                      >
                        {offer.active ? (isDe ? 'Aktiv' : 'Active') : isDe ? 'Pausiert' : 'Paused'}
                      </button>
                    </div>
                  </div>
                  {editingOfferId === offer.id && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
                      <input
                        type="number"
                        min={50}
                        max={100000}
                        value={editOfferCost}
                        onChange={(e) => setEditOfferCost(e.target.value)}
                        aria-label={isDe ? 'Punktepreis' : 'Points cost'}
                        className="w-24 rounded-xl border border-border bg-surface px-2.5 py-1 text-xs font-bold"
                      />
                      <input
                        minLength={2}
                        maxLength={60}
                        value={editOfferDiscount}
                        onChange={(e) => setEditOfferDiscount(e.target.value)}
                        aria-label={isDe ? 'Rabatt-Label' : 'Discount label'}
                        className="flex-1 min-w-[110px] rounded-xl border border-border bg-surface px-2.5 py-1 text-xs font-bold"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleSaveEditOffer(offer.id)}
                        className="rounded-full bg-dark px-3 py-1 text-xs font-bold text-lime"
                      >
                        {isDe ? 'Speichern' : 'Save'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingOfferId(null)}
                        className="rounded-full border border-border px-2.5 py-1 text-xs font-bold text-muted"
                      >
                        {isDe ? 'Abbrechen' : 'Cancel'}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-3xl bg-surface border border-border p-6 space-y-4">
            <div className="flex items-center gap-2 font-black text-lg">
              <Sparkles className="h-5 w-5" />
              <span>{isDe ? 'Community-Challenge sponsern' : 'Sponsor a Community Challenge'}</span>
            </div>

            <form onSubmit={handleCreateChallenge} className="space-y-3">
              {!selectedPartnerId && (
                <p className="rounded-xl border border-border bg-canvas px-3.5 py-2 text-xs text-muted">
                  {isDe
                    ? 'Für gesponserte Challenges ist ein verknüpftes Partner-Geschäft erforderlich.'
                    : 'A linked partner organization is required to launch sponsored challenges.'}
                </p>
              )}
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
                value={chalPillar}
                onChange={(e) => setChalPillar(e.target.value as HabitPillar)}
                className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
              >
                <option value="movement">{PILLAR_LABELS[lang].movement.title}</option>
                <option value="nutrition">{PILLAR_LABELS[lang].nutrition.title}</option>
                <option value="sleep">{PILLAR_LABELS[lang].sleep.title}</option>
                <option value="screen_time">{PILLAR_LABELS[lang].screen_time.title}</option>
              </select>
              <input
                required
                minLength={2}
                maxLength={120}
                value={chalTitle}
                onChange={(e) => setChalTitle(e.target.value)}
                placeholder={isDe ? 'Challenge-Titel' : 'Challenge title'}
                className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
              />
              <input
                required
                minLength={2}
                maxLength={500}
                value={chalGoal}
                onChange={(e) => setChalGoal(e.target.value)}
                placeholder={isDe ? 'Zielbeschreibung' : 'Goal description'}
                className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  type="number"
                  min={10}
                  max={1000}
                  value={chalPoints}
                  onChange={(e) => setChalPoints(e.target.value)}
                  placeholder={isDe ? 'Bonuspunkte' : 'Bonus points'}
                  className="rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
                />
                <input
                  required
                  type="number"
                  min={100}
                  max={1000000}
                  value={chalBudget}
                  onChange={(e) => setChalBudget(e.target.value)}
                  placeholder={isDe ? 'Budget (€)' : 'Budget (€)'}
                  className="rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy || !selectedPartnerId}
                className="w-full rounded-full bg-dark py-2.5 text-sm font-extrabold text-lime disabled:opacity-50"
              >
                {isDe ? 'Gesponserte Challenge starten' : 'Launch Sponsored Challenge'}
              </button>
            </form>

            <div className="space-y-2 pt-2 border-t border-border">
              {dashboard?.challenges.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-extrabold text-dark">{c.title}</span> (+{c.bonusPoints} pts) —{' '}
                    <span className="text-muted">
                      €{c.budgetEur} {isDe ? 'Budget' : 'budget'}
                    </span>
                  </div>
                  <span className="rounded-full bg-canvas border border-border px-2.5 py-0.5 font-bold text-dark">
                    {c.participantsCount} {isDe ? 'Teilnehmer' : 'joined'}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* 7-Day Redemption Analytics & B2B License Estimator */}
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-3xl bg-surface border border-border p-6 space-y-4">
            <div className="flex items-center gap-2 font-black text-lg">
              <BarChart3 className="h-5 w-5" />
              <span>{lang === 'de' ? '7-Tage Einlösungen & Provision' : '7-Day Redemptions & Commission'}</span>
            </div>
            <div className="grid grid-cols-7 gap-2 items-end h-40 pt-4">
              {last7Days.map((d) => {
                const heightPct = Math.max(8, Math.round((d.count / maxDailyCount) * 100));
                return (
                  <div key={d.iso} className="flex flex-col items-center justify-end h-full gap-1.5">
                    <span className="text-[10px] font-extrabold text-dark">
                      {d.count > 0 ? `${d.count}` : ''}
                    </span>
                    <div className="w-full flex-1 flex items-end">
                      <div
                        style={{ height: `${heightPct}%` }}
                        className={`w-full rounded-t-xl transition-all ${
                          d.count > 0 ? 'bg-lime border border-dark/20' : 'bg-canvas'
                        }`}
                        title={
                          isDe
                            ? `${d.iso}: ${d.count} Einlösungen (€${d.eur.toFixed(2)})`
                            : `${d.iso}: ${d.count} redemptions (€${d.eur.toFixed(2)})`
                        }
                      />
                    </div>
                    <span className="text-[10px] font-bold text-muted">{d.label}</span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="rounded-3xl bg-dark text-canvas p-6 space-y-4">
            <div className="flex items-center gap-2 font-black text-lg text-lime">
              <Building2 className="h-5 w-5" />
              <span>{lang === 'de' ? 'B2B Lizenz-Rechner (Schulen & Firmen)' : 'B2B School & Employer Estimator'}</span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setB2bPlan('school')}
                className={`flex-1 rounded-full py-2 text-xs font-extrabold ${
                  b2bPlan === 'school' ? 'bg-lime text-dark' : 'bg-[#1D2E23] text-canvas'
                }`}
              >
                {isDe ? 'Schulen (€1,00 / Nutzer / Mon.)' : 'Schools (€1.00 / user / mo)'}
              </button>
              <button
                type="button"
                onClick={() => setB2bPlan('employer')}
                className={`flex-1 rounded-full py-2 text-xs font-extrabold ${
                  b2bPlan === 'employer' ? 'bg-lime text-dark' : 'bg-[#1D2E23] text-canvas'
                }`}
              >
                {isDe ? 'Firmen (€2,00 / Nutzer / Mon.)' : 'Employers (€2.00 / user / mo)'}
              </button>
            </div>
            <div>
              <div className="flex justify-between text-xs font-bold mb-1">
                <span className="text-sage">{isDe ? 'Aktive Plätze' : 'Active seats'}</span>
                <span className="text-lime">
                  {b2bSeats.toLocaleString(isDe ? 'de-DE' : 'en-US')} {isDe ? 'Nutzer' : 'users'}
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={2000}
                step={50}
                value={b2bSeats}
                onChange={(e) => setB2bSeats(Number(e.target.value))}
                className="w-full accent-lime"
              />
            </div>
            <div className="grid grid-cols-3 gap-3 rounded-2xl bg-[#1D2E23] p-4 text-center">
              <div>
                <p className="text-[10px] uppercase text-sage font-bold">
                  {isDe ? 'Monatlich' : 'Monthly'}
                </p>
                <p className="text-lg font-black text-lime">
                  €{b2bEstimate.monthlyEur.toLocaleString(isDe ? 'de-DE' : 'en-US')}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-sage font-bold">
                  {isDe ? 'Jährlich' : 'Annual'}
                </p>
                <p className="text-lg font-black text-canvas">
                  €{b2bEstimate.annualEur.toLocaleString(isDe ? 'de-DE' : 'en-US')}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-sage font-bold">
                  {isDe ? 'Gewohnheiten/Mon.' : 'Est. Habits/mo'}
                </p>
                <p className="text-lg font-black text-lime">
                  {b2bEstimate.estimatedHabitsPerMonth.toLocaleString(isDe ? 'de-DE' : 'en-US')}
                </p>
              </div>
            </div>

            <div className="pt-2 border-t border-[#2B4032] space-y-3">
              <button
                type="button"
                onClick={() => {
                  const next = !showB2bQuote;
                  setShowB2bQuote(next);
                  if (next) {
                    if (!b2bQuoteOrg && dashboard?.partners[0]?.name) {
                      setB2bQuoteOrg(dashboard.partners[0].name);
                    }
                    if (!b2bQuoteEmail && session?.user?.email) {
                      setB2bQuoteEmail(session.user.email);
                    }
                    setB2bQuoteStatus(null);
                    setB2bQuoteError(null);
                  }
                }}
                className="w-full rounded-full border border-lime py-2 text-xs font-extrabold text-lime hover:bg-lime hover:text-dark transition"
              >
                {showB2bQuote
                  ? isDe
                    ? 'Angebotsformular schließen'
                    : 'Hide License Quote Form'
                  : isDe
                    ? 'Offizielles B2B-Angebot anfordern'
                    : 'Request Official B2B License Quote'}
              </button>

              {showB2bQuote && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setB2bQuoteError(null);
                    setB2bQuoteStatus(null);
                    const trimmedOrg = b2bQuoteOrg.trim();
                    const trimmedEmail = b2bQuoteEmail.trim().toLowerCase();
                    const trimmedNotes = b2bQuoteNotes.trim();
                    if (trimmedOrg.length < 2 || trimmedOrg.length > 120) {
                      setB2bQuoteError(
                        isDe
                          ? 'Bitte Organisationsnamen (2–120 Zeichen) angeben.'
                          : 'Please enter an organization name (2–120 characters).'
                      );
                      return;
                    }
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
                      setB2bQuoteError(
                        isDe
                          ? 'Bitte eine gültige dienstliche E-Mail-Adresse angeben.'
                          : 'Please enter a valid work email address.'
                      );
                      return;
                    }
                    if (trimmedNotes.length > 1000) {
                      setB2bQuoteError(
                        isDe
                          ? 'Notizen dürfen maximal 1.000 Zeichen lang sein.'
                          : 'Notes must be 1,000 characters or fewer.'
                      );
                      return;
                    }
                    if (!b2bQuoteConsent) {
                      setB2bQuoteError(
                        isDe
                          ? 'Bitte bestätigen Sie die DSGVO-Einwilligung zur Kontaktaufnahme.'
                          : 'Please accept the EU GDPR contact consent checkbox.'
                      );
                      return;
                    }
                    setB2bQuoteBusy(true);
                    try {
                      const { error: insertErr } = await supabase.from('b2b_inquiries').insert({
                        organization_name: trimmedOrg,
                        organization_type: b2bPlan,
                        contact_email: trimmedEmail,
                        estimated_seats: b2bSeats,
                        notes: trimmedNotes,
                        gdpr_consent_accepted: true,
                        consent_version: LEGAL_POLICY_VERSION,
                        source: 'partner_portal',
                      });
                      if (insertErr) throw insertErr;
                      setB2bQuoteStatus(
                        isDe
                          ? 'B2B-Anfrage gespeichert! Unser Enterprise-Team sendet das Angebot inkl. Art. 28 AVV.'
                          : 'B2B quote inquiry saved! Our enterprise team will follow up with an Art. 28 DPA.'
                      );
                      setB2bQuoteNotes('');
                      setB2bQuoteConsent(false);
                      if (adminOverview?.isAdmin) {
                        await loadDashboard();
                      }
                    } catch (err) {
                      setB2bQuoteError(
                        getErrorMessage(
                          err,
                          isDe
                            ? 'B2B-Anfrage konnte nicht gesendet werden.'
                            : 'Unable to submit B2B quote request'
                        )
                      );
                    } finally {
                      setB2bQuoteBusy(false);
                    }
                  }}
                  className="space-y-2.5 pt-1"
                >
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    value={b2bQuoteOrg}
                    onChange={(e) => setB2bQuoteOrg(e.target.value)}
                    placeholder={isDe ? 'Schule / Unternehmen' : 'School / Company Name'}
                    className="w-full rounded-xl bg-[#1D2E23] border border-[#2B4032] px-3 py-2 text-xs text-canvas placeholder:text-sage outline-none focus:border-lime"
                  />
                  <input
                    required
                    type="email"
                    maxLength={254}
                    value={b2bQuoteEmail}
                    onChange={(e) => setB2bQuoteEmail(e.target.value)}
                    placeholder={isDe ? 'Dienstliche E-Mail' : 'Work email address'}
                    className="w-full rounded-xl bg-[#1D2E23] border border-[#2B4032] px-3 py-2 text-xs text-canvas placeholder:text-sage outline-none focus:border-lime"
                  />
                  <input
                    maxLength={1000}
                    value={b2bQuoteNotes}
                    onChange={(e) => setB2bQuoteNotes(e.target.value)}
                    placeholder={isDe ? 'Optional: Starttermin oder Fragen' : 'Optional: target launch date or notes'}
                    className="w-full rounded-xl bg-[#1D2E23] border border-[#2B4032] px-3 py-2 text-xs text-canvas placeholder:text-sage outline-none focus:border-lime"
                  />
                  <label className="flex items-start gap-2 text-[11px] text-sage cursor-pointer">
                    <input
                      type="checkbox"
                      checked={b2bQuoteConsent}
                      onChange={(e) => setB2bQuoteConsent(e.target.checked)}
                      className="mt-0.5 accent-lime"
                    />
                    <span>
                      {isDe
                        ? 'Einwilligung zur EU-DSGVO-Verarbeitung (Art. 6 Abs. 1 lit. a/b DSGVO) für dieses Lizenzangebot.'
                        : 'I consent to EU GDPR processing (Art. 6(1)(a)/(b)) for this license quote request.'}
                    </span>
                  </label>
                  {b2bQuoteError && (
                    <p className="text-[11px] font-bold text-red-300">{b2bQuoteError}</p>
                  )}
                  {b2bQuoteStatus && (
                    <p className="text-[11px] font-bold text-lime">{b2bQuoteStatus}</p>
                  )}
                  <button
                    type="submit"
                    disabled={b2bQuoteBusy}
                    className="w-full rounded-full bg-lime py-2 text-xs font-extrabold text-dark disabled:opacity-50"
                  >
                    {b2bQuoteBusy
                      ? '...'
                      : isDe
                        ? `Angebot für ${b2bSeats} Plätze anfordern`
                        : `Submit Quote Request (${b2bSeats} seats)`}
                  </button>
                </form>
              )}
            </div>
          </section>
        </div>

        {/* Redemption & Commission Ledger */}
        <section className="rounded-3xl bg-surface border border-border p-6 space-y-4">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <h2 className="font-black text-lg">
                {isDe ? 'Einlösungen & Provisions-Verlauf' : 'Redemption & Commission Ledger'}
              </h2>
              <p className="text-xs text-muted">
                {isDe
                  ? 'Automatisch alle 30s synchronisiert • Bereit für den Buchhaltungsexport'
                  : 'Auto-synced every 30s • Ready for accounting export'}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {filteredHistory.length > 0 && (
                <span className="rounded-full bg-canvas border border-border px-3 py-1.5 text-xs font-extrabold text-dark">
                  {isDe ? 'Summe' : 'Shown'}: €{filteredCommissionTotal.toFixed(2)}
                </span>
              )}
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder={isDe ? 'Code, Angebot, Partner...' : 'Search code, offer, partner...'}
                  className="rounded-full border border-border bg-canvas pl-8 pr-8 py-1.5 text-xs outline-none focus:border-dark"
                />
                {ledgerSearch && (
                  <button
                    type="button"
                    aria-label={isDe ? 'Suche leeren' : 'Clear search'}
                    onClick={() => setLedgerSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-dark"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                onClick={handleExportCsv}
                disabled={filteredHistory.length === 0}
                className="inline-flex items-center gap-2 rounded-full bg-dark px-4 py-2 text-xs font-extrabold text-lime disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                {isDe ? 'CSV exportieren' : 'Export CSV'} ({filteredHistory.length})
              </button>
            </div>
          </div>

          {filteredHistory.length === 0 ? (
            <p className="text-xs text-muted">
              {history.length === 0
                ? isDe
                  ? 'Noch keine eingelösten Gutscheine für dein Unternehmen erfasst. Prüfe oben einen Code, um deine erste Provision zu verbuchen.'
                  : 'No redeemed vouchers recorded yet for your organization. Validate a code above to record your first commission.'
                : isDe
                  ? 'Keine Einlösungen entsprechen deiner Suche.'
                  : 'No redemptions match your current search filter.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted uppercase">
                    <th className="py-2 pr-4">Code</th>
                    <th className="py-2 pr-4">{isDe ? 'Angebot' : 'Offer'}</th>
                    <th className="py-2 pr-4">Partner</th>
                    <th className="py-2 pr-4">{isDe ? 'Eingelöst' : 'Redeemed'}</th>
                    <th className="py-2 text-right">{isDe ? 'Provision' : 'Commission'}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHistory.map((h) => (
                    <tr key={h.id} className="border-b border-border/60">
                      <td className="py-2.5 pr-4 font-mono font-bold text-dark">{h.code}</td>
                      <td className="py-2.5 pr-4 font-semibold">{h.rewardTitle}</td>
                      <td className="py-2.5 pr-4 text-muted">{h.partnerName}</td>
                      <td className="py-2.5 pr-4 text-muted">
                        {h.redeemedAt ? new Date(h.redeemedAt).toLocaleString(isDe ? 'de-DE' : 'en-US') : '-'}
                      </td>
                      <td className="py-2.5 text-right font-extrabold text-dark">
                        €{Number(h.commissionRecordedEur).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Team Staff Invite Code Generator */}
        {selectedPartnerId && (
          <section className="rounded-3xl bg-surface border border-border p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-black text-base">
                {isDe ? 'Mitarbeiter-Zugangscode erstellen' : 'Team Staff Invite Code'}
              </h2>
              <p className="text-xs text-muted">
                {isDe
                  ? 'Erstelle einen 7 Tage gültigen Einmal-Code, um weitere Kassen-Mitarbeiter einzuladen.'
                  : 'Generate a single-use 7-day invite code to onboard store staff onto your organization.'}
                {dashboard && dashboard.partners.length > 1 && (
                  <>
                    {' '}
                    ({dashboard.partners.find((p) => p.id === selectedPartnerId)?.name})
                  </>
                )}
              </p>
              {generatedInvite && (
                <div className="pt-1 flex items-center gap-2 flex-wrap">
                  <span className="rounded-xl bg-dark px-3 py-1.5 font-mono text-xs font-extrabold text-lime">
                    {generatedInvite.code}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyPartnerText(generatedInvite.code);
                      if (ok) {
                        setStatusMsg(isDe ? 'Einladungscode kopiert!' : 'Invite code copied!');
                      } else {
                        setErrorMsg(isDe ? 'Kopieren fehlgeschlagen.' : 'Clipboard copy failed.');
                      }
                    }}
                    className="rounded-full border border-border px-3 py-1 text-xs font-bold text-dark hover:border-dark"
                  >
                    {isDe ? 'Kopieren' : 'Copy'}
                  </button>
                  <span className="text-[11px] text-muted">
                    {isDe ? 'Gültig bis' : 'Expires'}:{' '}
                    {new Date(generatedInvite.expiresAt).toLocaleDateString(isDe ? 'de-DE' : 'en-US')}
                  </span>
                </div>
              )}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (actionBusyRef.current) return;
                const reqUserId = activeUserIdRef.current;
                actionBusyRef.current = true;
                setBusy(true);
                setErrorMsg(null);
                setStatusMsg(null);
                try {
                  const { data, error } = await supabase.rpc('partner_create_invite', {
                    p_partner_id: selectedPartnerId,
                  });
                  if (activeUserIdRef.current !== reqUserId) return;
                  if (error) throw error;
                  const payload = data as { inviteCode: string; expiresAt: string };
                  setGeneratedInvite({ code: payload.inviteCode, expiresAt: payload.expiresAt });
                } catch (err) {
                  if (activeUserIdRef.current === reqUserId) {
                    setErrorMsg(
                      getErrorMessage(
                        err,
                        isDe ? 'Einladungscode konnte nicht erstellt werden.' : 'Unable to generate invite code'
                      )
                    );
                  }
                } finally {
                  actionBusyRef.current = false;
                  setBusy(false);
                }
              }}
              className="rounded-full bg-dark px-4 py-2 text-xs font-extrabold text-lime disabled:opacity-50"
            >
              + {isDe ? 'Team-Code erstellen' : 'Generate Invite Code'}
            </button>
          </section>
        )}

        {/* Admin Operations Panel (visible strictly when profiles.role = 'admin') */}
        {adminOverview?.isAdmin && adminOverview.counts && (
          <section className="rounded-3xl bg-dark text-canvas p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-black text-lg text-lime">
                  {isDe ? 'Admin-Konsole (Plattform-Übersicht)' : 'Admin Operations Panel'}
                </h2>
                <p className="text-xs text-sage">
                  {isDe
                    ? 'Nur für Operatoren mit role = admin sichtbar • B2B-Leads & Battle-Auswertung'
                    : 'Restricted to operators with role = admin • B2B Leads & Weekly Battle Settlement'}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (actionBusyRef.current) return;
                  const reqUserId = activeUserIdRef.current;
                  actionBusyRef.current = true;
                  setBusy(true);
                  setErrorMsg(null);
                  setStatusMsg(null);
                  try {
                    const { data, error } = await supabase.rpc('admin_trigger_battle_settlement');
                    if (activeUserIdRef.current !== reqUserId) return;
                    if (error) throw error;
                    const res = data as { settledCount: number };
                    setStatusMsg(
                      isDe
                        ? `${res.settledCount} abgelaufene Battles ausgewertet.`
                        : `Settled ${res.settledCount} expired weekly battle(s).`
                    );
                    await loadDashboard();
                  } catch (err) {
                    if (activeUserIdRef.current === reqUserId) {
                      setErrorMsg(
                        getErrorMessage(err, isDe ? 'Battle-Auswertung fehlgeschlagen.' : 'Battle settlement failed')
                      );
                    }
                  } finally {
                    actionBusyRef.current = false;
                    setBusy(false);
                  }
                }}
                className="rounded-full bg-lime px-4 py-2 text-xs font-extrabold text-dark disabled:opacity-50"
              >
                {isDe ? 'Abgelaufene Battles auswerten' : 'Settle Expired Battles'}
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-5">
              {[
                { label: isDe ? 'Nutzer' : 'Users', val: adminOverview.counts.users },
                { label: isDe ? 'Partner' : 'Partners', val: adminOverview.counts.partners },
                { label: isDe ? 'Waitlist Gesamt' : 'Waitlist Total', val: adminOverview.counts.waitlistTotal },
                { label: isDe ? 'Waitlist DOI ✓' : 'Waitlist DOI ✓', val: adminOverview.counts.waitlistConfirmed },
                { label: isDe ? 'B2B-Leads' : 'B2B Leads', val: adminOverview.counts.b2bInquiriesCount },
              ].map((stat) => (
                <div key={stat.label} className="rounded-2xl bg-[#1D2E23] p-3">
                  <p className="text-[10px] font-bold uppercase text-sage">{stat.label}</p>
                  <p className="text-xl font-black text-lime mt-0.5">{stat.val}</p>
                </div>
              ))}
            </div>

            {adminOverview.recentB2bInquiries && adminOverview.recentB2bInquiries.length > 0 && (
              <div className="overflow-x-auto pt-2">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#2B4032] text-sage uppercase">
                      <th className="py-2 pr-4">{isDe ? 'Organisation' : 'Organization'}</th>
                      <th className="py-2 pr-4">{isDe ? 'Typ' : 'Type'}</th>
                      <th className="py-2 pr-4">{isDe ? 'Kontakt-E-Mail' : 'Contact Email'}</th>
                      <th className="py-2 pr-4">{isDe ? 'Plätze' : 'Seats'}</th>
                      <th className="py-2">{isDe ? 'Quelle' : 'Source'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adminOverview.recentB2bInquiries.map((inq) => (
                      <tr key={inq.id} className="border-b border-[#223528]">
                        <td className="py-2 pr-4 font-bold text-canvas">{inq.organizationName}</td>
                        <td className="py-2 pr-4 text-sage">{inq.organizationType}</td>
                        <td className="py-2 pr-4 font-mono text-lime">{inq.contactEmail}</td>
                        <td className="py-2 pr-4">{inq.estimatedSeats}</td>
                        <td className="py-2 text-sage">{inq.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="border-t border-border bg-surface mt-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-5 text-xs text-muted">
          <span>
            getit! Partner & B2B Portal • {isDe ? 'Keine Tracking-Cookies (§ 25 TDDDG)' : 'No Tracking Cookies (§ 25 TDDDG)'}
          </span>
          <div className="flex flex-wrap gap-4 font-bold">
            <button type="button" onClick={() => setLegalTab('impressum')} className="hover:text-dark underline">
              Impressum
            </button>
            <button type="button" onClick={() => setLegalTab('privacy')} className="hover:text-dark underline">
              {isDe ? 'Datenschutz (DSGVO)' : 'Privacy (EU GDPR)'}
            </button>
            <button type="button" onClick={() => setLegalTab('b2b')} className="hover:text-dark underline">
              {isDe ? 'AGB & B2B / AVV' : 'Terms & B2B DPA'}
            </button>
          </div>
        </div>
      </footer>

      <QrScannerModal
        open={scannerOpen}
        lang={lang}
        onClose={() => setScannerOpen(false)}
        onScan={(decoded) => handleValidate(decoded)}
      />

      <LegalModal tab={legalTab} lang={lang} onClose={() => setLegalTab(null)} />
    </div>
  );
}
