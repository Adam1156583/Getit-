import React, { useEffect, useState } from 'react';
import { PartnerCategory, getErrorMessage } from '@getit/shared';
import { Building2, Sparkles } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { LegalModal, PartnerLegalTab } from './LegalModal';

interface PartnerRow {
  id: string;
  name: string;
  category: string;
  commission_eur_per_redemption: number;
}

interface PartnerOnboardingProps {
  lang: 'en' | 'de';
  onToggleLang: () => void;
  isAdmin?: boolean;
  onLinked: () => Promise<void> | void;
  onSignOut: () => void;
}

const PARTNER_CATEGORY_LABELS: Record<'en' | 'de', Record<string, string>> = {
  en: {
    supermarket: 'Supermarket / Fresh Food',
    drugstore: 'Drugstore',
    sports_wellness: 'Sports & Wellness',
    b2b_sponsor: 'B2B Sponsor (School / Employer)',
    charity: 'Charity',
  },
  de: {
    supermarket: 'Supermarkt / Frische Lebensmittel',
    drugstore: 'Drogerie',
    sports_wellness: 'Sport & Wellness',
    b2b_sponsor: 'B2B Sponsor (Schule / Arbeitgeber)',
    charity: 'Wohltätigkeit / Spenden',
  },
};

export function PartnerOnboarding({
  lang,
  onToggleLang,
  isAdmin = false,
  onLinked,
  onSignOut,
}: PartnerOnboardingProps) {
  const isDe = lang === 'de';
  const [partners, setPartners] = useState<PartnerRow[]>([]);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PartnerCategory>('supermarket');
  const [commission, setCommission] = useState('1.50');
  const [inviteCode, setInviteCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [legalTab, setLegalTab] = useState<PartnerLegalTab>(null);

  useEffect(() => {
    if (!isAdmin) return;
    supabase
      .from('partners')
      .select('id, name, category, commission_eur_per_redemption')
      .eq('is_demo', true)
      .order('name')
      .then(({ data }) => {
        if (data) setPartners(data);
      });
  }, [isAdmin]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setError(
        isDe
          ? 'Der Unternehmensname muss zwischen 2 und 120 Zeichen lang sein.'
          : 'Business name must be between 2 and 120 characters.'
      );
      return;
    }
    const parsedCommission = commission.trim() === '' ? Number.NaN : Number(commission);
    if (!Number.isFinite(parsedCommission) || parsedCommission < 0 || parsedCommission > 500) {
      setError(
        isDe
          ? 'Provision muss zwischen 0 und 500 € liegen.'
          : 'Commission must be between €0 and €500.'
      );
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const { error: err } = await supabase.rpc('partner_register_business', {
        p_name: trimmedName,
        p_category: category,
        p_commission: Math.round(parsedCommission * 100) / 100,
      });
      if (err) throw err;
      await onLinked();
    } catch (err) {
      setError(
        getErrorMessage(
          err,
          isDe ? 'Partner konnte nicht registriert werden.' : 'Unable to register partner'
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const handleClaimDemo = async (partnerId: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { error: err } = await supabase.rpc('partner_claim_demo_partner', {
        p_partner_id: partnerId,
      });
      if (err) throw err;
      await onLinked();
    } catch (err) {
      setError(
        getErrorMessage(err, isDe ? 'Demo-Partner konnte nicht verknüpft werden.' : 'Unable to link partner')
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const cleaned = inviteCode.trim().toUpperCase();
    if (!cleaned) {
      setError(isDe ? 'Bitte Einladungscode eingeben.' : 'Please enter an invite code.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { error: err } = await supabase.rpc('partner_accept_invite', {
        p_invite_code: cleaned,
      });
      if (err) throw err;
      await onLinked();
    } catch (err) {
      setError(
        getErrorMessage(
          err,
          isDe ? 'Ungültiger oder abgelaufener Einladungscode.' : 'Invalid or expired invite code'
        )
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas p-6 flex items-center justify-center">
      <div className="w-full max-w-2xl space-y-6">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-black text-dark">
            {isDe ? 'Unternehmen verknüpfen' : 'Connect Your Business'}
          </h1>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleLang}
              className="rounded-full bg-dark px-3 py-1.5 text-xs font-bold text-lime"
            >
              {lang.toUpperCase()}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="rounded-full border border-dark px-4 py-1.5 text-xs font-bold text-dark"
            >
              {isDe ? 'Abmelden' : 'Sign Out'}
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-bold text-red-700">
            {error}
          </div>
        )}

        <div className="grid gap-6 md:grid-cols-2">
          <form onSubmit={handleCreate} className="rounded-3xl bg-surface border border-border p-6 space-y-4">
            <div className="flex items-center gap-2 text-dark font-extrabold">
              <Building2 className="h-5 w-5" />
              <span>{isDe ? 'Neuen Partner anlegen' : 'Register New Business'}</span>
            </div>
            <input
              required
              minLength={2}
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isDe ? 'z. B. BioMarkt München' : 'e.g. BioMarkt München'}
              className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as PartnerCategory)}
              className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm"
            >
              <option value="supermarket">
                {isDe ? 'Supermarkt / Frische Lebensmittel' : 'Supermarket / Fresh Food'}
              </option>
              <option value="drugstore">{isDe ? 'Drogerie' : 'Drugstore'}</option>
              <option value="sports_wellness">{isDe ? 'Sport & Wellness' : 'Sports & Wellness'}</option>
              <option value="b2b_sponsor">
                {isDe ? 'B2B Sponsor (Schule / Arbeitgeber)' : 'B2B Sponsor (School / Employer)'}
              </option>
              <option value="charity">{isDe ? 'Wohltätigkeit / Spenden' : 'Charity'}</option>
            </select>
            <div>
              <label className="block text-xs font-bold text-muted mb-1">
                {isDe ? 'Provision pro eingelöstem Gutschein (€)' : 'Commission per redeemed voucher (€)'}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                max="500"
                value={commission}
                onChange={(e) => setCommission(e.target.value)}
                className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-full bg-lime py-2.5 text-sm font-extrabold text-dark disabled:opacity-50"
            >
              {isDe ? 'Partner erstellen' : 'Create Organization'}
            </button>
          </form>

          <div className="space-y-4">
            <form onSubmit={handleAcceptInvite} className="rounded-3xl bg-surface border border-border p-5 space-y-3">
              <p className="text-sm font-extrabold text-dark">
                {isDe ? 'Mit Team-Einladungscode beitreten' : 'Join Existing Partner via Invite Code'}
              </p>
              <div className="flex gap-2">
                <input
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="PARTNER-XXXXXXXX"
                  className="flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-xs font-mono uppercase"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-full bg-dark px-4 py-2 text-xs font-extrabold text-lime disabled:opacity-50"
                >
                  {isDe ? 'Beitreten' : 'Join'}
                </button>
              </div>
            </form>

            {isAdmin && partners.length > 0 && (
              <div className="rounded-3xl bg-dark text-canvas p-6 space-y-4">
                <div className="flex items-center gap-2 text-lime font-extrabold">
                  <Sparkles className="h-5 w-5" />
                  <span>{isDe ? 'Demo-Partner übernehmen' : 'Claim Seeded Partner (Demo)'}</span>
                </div>
                <p className="text-xs text-sage">
                  {isDe
                    ? 'Für Admin-Tests: verknüpfe einen der deutschen Pilot-Partner mit deinem Admin-Konto.'
                    : 'Admin testing: link a seeded German pilot partner to your admin account.'}
                </p>
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {partners.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      disabled={busy}
                      onClick={() => handleClaimDemo(p.id)}
                      className="w-full flex items-center justify-between rounded-2xl bg-[#1D2E23] px-4 py-3 text-left hover:bg-[#273E2F] disabled:opacity-50"
                    >
                      <div>
                        <div className="text-sm font-bold text-canvas">{p.name}</div>
                        <div className="text-[11px] text-sage">
                          {PARTNER_CATEGORY_LABELS[lang][p.category] ?? p.category} • €
                          {Number(p.commission_eur_per_redemption).toFixed(2)}/
                          {isDe ? 'Einlösung' : 'redemption'}
                        </div>
                      </div>
                      <span className="rounded-full bg-lime px-3 py-1 text-[11px] font-extrabold text-dark">
                        {isDe ? 'Auswählen' : 'Select'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-center gap-4 pt-2 text-xs font-bold text-muted">
          <button type="button" onClick={() => setLegalTab('impressum')} className="hover:text-dark underline">
            Impressum
          </button>
          <button type="button" onClick={() => setLegalTab('privacy')} className="hover:text-dark underline">
            {isDe ? 'Datenschutz (DSGVO)' : 'Privacy (EU GDPR)'}
          </button>
          <button type="button" onClick={() => setLegalTab('b2b')} className="hover:text-dark underline">
            {isDe ? 'AGB & B2B / AVV' : 'Terms & B2B DPA'}
          </button>
        </footer>
      </div>

      <LegalModal tab={legalTab} lang={lang} onClose={() => setLegalTab(null)} />
    </div>
  );
}
