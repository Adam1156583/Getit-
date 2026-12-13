import React, { useEffect, useState } from 'react';
import { LEGAL_POLICY_VERSION, getErrorMessage, isAtLeast16 } from '@getit/shared';
import { ShieldCheck, Store } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { LegalModal, PartnerLegalTab } from './LegalModal';

interface AuthGateProps {
  lang: 'en' | 'de';
  onToggleLang: () => void;
  initialError?: string | null;
}

export function AuthGate({ lang, onToggleLang, initialError }: AuthGateProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [dob, setDob] = useState('');
  const [gdprConsent, setGdprConsent] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [legalTab, setLegalTab] = useState<PartnerLegalTab>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (initialError) {
      setError(initialError);
    }
  }, [initialError]);

  const switchMode = (next: 'login' | 'register' | 'forgot') => {
    setError(null);
    setInfo(null);
    setMode(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);

    const redirectUrl = new URL(import.meta.env.BASE_URL || '/', window.location.origin).toString();

    try {
      if (mode === 'forgot') {
        const recoveryUrl = new URL(import.meta.env.BASE_URL || '/', window.location.origin);
        recoveryUrl.searchParams.set('type', 'recovery');
        const { error: err } = await supabase.auth.resetPasswordForEmail(
          email.trim().toLowerCase(),
          {
            redirectTo: recoveryUrl.toString(),
          }
        );
        if (err) throw err;
        setInfo(
          lang === 'de'
            ? 'Link zum Zurücksetzen gesendet! Bitte prüfe dein Postfach.'
            : 'Password reset link sent! Please check your inbox.'
        );
      } else if (mode === 'register') {
        if (!dob.trim() || !isAtLeast16(dob)) {
          throw new Error(
            lang === 'de'
              ? 'Mindestalter 16 Jahre erforderlich (DSGVO Art. 8).'
              : 'Minimum age 16 required (EU GDPR Art. 8).'
          );
        }
        if (!gdprConsent) {
          throw new Error(
            lang === 'de'
              ? 'Ausdrückliche EU-DSGVO-Einwilligung erforderlich (Opt-in).'
              : 'Explicit EU GDPR data-processing consent is required (opt-in).'
          );
        }
        if (!termsAccepted) {
          throw new Error(
            lang === 'de'
              ? 'Bitte akzeptiere die Partner-/B2B-Bedingungen und Hinweise zur Auftragsverarbeitung (AVV).'
              : 'Please accept the Partner/B2B Terms and Art. 28 GDPR Data Processing notice.'
          );
        }
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: {
            emailRedirectTo: redirectUrl,
            data: {
              display_name: displayName.trim() || 'Partner Staff',
              date_of_birth: dob.trim(),
              gdpr_consent_accepted: true,
              terms_accepted: true,
              consent_version: LEGAL_POLICY_VERSION,
            },
          },
        });
        if (err) throw err;
        if (!data.session) {
          setInfo(
            lang === 'de'
              ? 'Bestätigungs-E-Mail gesendet! Bitte klicke den Link in deinem Postfach.'
              : 'Confirmation email sent! Please click the link in your inbox before signing in.'
          );
          setMode('login');
        }
      } else {
        const { error: err } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        if (err) throw err;
      }
    } catch (err) {
      setError(
        getErrorMessage(err, lang === 'de' ? 'Anmeldung fehlgeschlagen.' : 'Authentication failed')
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black tracking-tight text-dark">
              getit<span className="text-sage">!</span>
            </span>
            <span className="rounded-full bg-dark px-3 py-1 text-xs font-bold text-lime">
              Partner & B2B
            </span>
          </div>
          <button
            onClick={onToggleLang}
            className="rounded-full bg-dark px-3 py-1.5 text-xs font-bold text-lime"
          >
            {lang.toUpperCase()}
          </button>
        </div>

        <div className="rounded-3xl bg-dark p-6 text-canvas space-y-2">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-lime px-3 py-1 text-xs font-extrabold text-dark">
            <Store className="h-3.5 w-3.5" />
            {lang === 'de' ? 'Händler & Sponsoren Portal' : 'Retail & B2B Sponsor Portal'}
          </div>
          <h1 className="text-2xl font-black pt-1">
            {lang === 'de'
              ? 'Gutscheine scannen, Angebote steuern.'
              : 'Validate QR vouchers, launch live offers.'}
          </h1>
          <p className="text-sm text-sage">
            {lang === 'de'
              ? 'Verbunden mit der Live EU-Supabase-Datenbank (DSGVO-konform).'
              : 'Connected directly to the live EU Supabase platform (GDPR-compliant).'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="rounded-3xl bg-surface border border-border p-6 space-y-4 shadow-sm">
          <div className="flex gap-2 rounded-full bg-canvas p-1">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`flex-1 rounded-full py-2 text-xs font-bold ${
                mode === 'login' ? 'bg-dark text-lime' : 'text-muted'
              }`}
            >
              {lang === 'de' ? 'Anmelden' : 'Sign In'}
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`flex-1 rounded-full py-2 text-xs font-bold ${
                mode === 'register' ? 'bg-dark text-lime' : 'text-muted'
              }`}
            >
              {lang === 'de' ? 'Partner-Konto' : 'Create Account'}
            </button>
          </div>

          {mode === 'register' && (
            <>
              <div>
                <label className="block text-xs font-bold text-muted mb-1">
                  {lang === 'de' ? 'Name / Mitarbeiter' : 'Your Name'}
                </label>
                <input
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Laura M."
                  className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm outline-none focus:border-dark"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-muted mb-1">
                  {lang === 'de' ? 'Geburtsdatum (16+)' : 'Date of Birth (16+)'}
                </label>
                <input
                  required
                  type="date"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm outline-none focus:border-dark"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-bold text-muted mb-1">Email</label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="partner@frischemarkt.de"
              className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm outline-none focus:border-dark"
            />
          </div>

          {mode !== 'forgot' && (
            <div>
              <label className="block text-xs font-bold text-muted mb-1">
                {lang === 'de' ? 'Passwort' : 'Password'}
              </label>
              <input
                required
                type="password"
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm outline-none focus:border-dark"
              />
            </div>
          )}

          {mode === 'register' && (
            <div className="space-y-2.5">
              <label className="flex items-start gap-2.5 rounded-xl bg-canvas p-3 text-xs text-dark cursor-pointer">
                <input
                  type="checkbox"
                  checked={gdprConsent}
                  onChange={(e) => setGdprConsent(e.target.checked)}
                  className="mt-0.5 accent-dark"
                />
                <span>
                  {lang === 'de'
                    ? 'Ich willige ausdrücklich in die EU-DSGVO-Datenverarbeitung auf EU-Servern (eu-west-1) ein (jederzeit widerrufbar).'
                    : 'I explicitly consent to EU-GDPR data processing on EU servers (eu-west-1), revocable anytime.'}
                </span>
              </label>

              <label className="flex items-start gap-2.5 rounded-xl bg-canvas p-3 text-xs text-dark cursor-pointer">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="mt-0.5 accent-dark"
                />
                <span>
                  {lang === 'de'
                    ? 'Ich akzeptiere die Partner-/B2B-Bedingungen sowie den Hinweis zum AVV (Art. 28 DSGVO).'
                    : 'I accept the Partner & B2B Terms and the Art. 28 GDPR Data Processing (DPA/AVV) notice.'}
                </span>
              </label>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-bold text-red-700">
              {error}
            </div>
          )}
          {info && (
            <div className="rounded-xl bg-lime/25 border border-lime p-3 text-xs font-bold text-dark">
              {info}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-full bg-lime py-3 text-sm font-extrabold text-dark hover:brightness-95 disabled:opacity-50"
          >
            {busy
              ? '...'
              : mode === 'forgot'
                ? lang === 'de'
                  ? 'Reset-Link senden'
                  : 'Send Reset Link'
                : mode === 'register'
                  ? lang === 'de'
                    ? 'Partner-Konto erstellen'
                    : 'Create Partner Account'
                  : lang === 'de'
                    ? 'Anmelden'
                    : 'Sign In'}
          </button>

          {mode === 'login' && (
            <button
              type="button"
              onClick={() => switchMode('forgot')}
              className="w-full text-center text-xs font-bold text-muted hover:text-dark"
            >
              {lang === 'de' ? 'Passwort vergessen?' : 'Forgot password?'}
            </button>
          )}

          {mode === 'forgot' && (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="w-full text-center text-xs font-bold text-muted hover:text-dark"
            >
              {lang === 'de' ? 'Zurück zur Anmeldung' : 'Back to Sign In'}
            </button>
          )}
        </form>

        <div className="flex items-center justify-center gap-2 text-xs text-muted">
          <ShieldCheck className="h-4 w-4 text-sage" />
          <span>
            {lang === 'de'
              ? 'Geschützt durch Supabase Auth & PostgreSQL RLS • Keine Tracking-Cookies (§ 25 TDDDG)'
              : 'Protected by Supabase Auth & PostgreSQL RLS • No Tracking Cookies (§ 25 TDDDG)'}
          </span>
        </div>

        <footer className="flex flex-wrap items-center justify-center gap-4 text-xs font-bold text-muted">
          <button type="button" onClick={() => setLegalTab('impressum')} className="hover:text-dark underline">
            Impressum
          </button>
          <button type="button" onClick={() => setLegalTab('privacy')} className="hover:text-dark underline">
            {lang === 'de' ? 'Datenschutz (DSGVO)' : 'Privacy (EU GDPR)'}
          </button>
          <button type="button" onClick={() => setLegalTab('b2b')} className="hover:text-dark underline">
            {lang === 'de' ? 'AGB & B2B / AVV' : 'Terms & B2B DPA'}
          </button>
        </footer>
      </div>

      <LegalModal tab={legalTab} lang={lang} onClose={() => setLegalTab(null)} />
    </div>
  );
}
