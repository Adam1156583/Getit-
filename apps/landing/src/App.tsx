import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ALL_PILLARS,
  HabitPillar,
  LEGAL_DOCUMENTS,
  LEGAL_POLICY_VERSION,
  PILLAR_LABELS,
  PILLAR_POINTS,
  estimateMonthlyHabitRewards,
  getErrorMessage,
} from '@getit/shared';
import {
  Apple,
  ArrowRight,
  CheckCircle2,
  Footprints,
  Gift,
  HeartHandshake,
  Moon,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { supabase } from './lib/supabase';

type LegalModal = 'impressum' | 'privacy' | 'terms' | null;

const CITIES = [
  { value: 'Munich', en: 'Munich', de: 'München' },
  { value: 'Berlin', en: 'Berlin', de: 'Berlin' },
  { value: 'Hamburg', en: 'Hamburg', de: 'Hamburg' },
  { value: 'Cologne', en: 'Cologne', de: 'Köln' },
  { value: 'Frankfurt', en: 'Frankfurt', de: 'Frankfurt' },
  { value: 'Heidelberg', en: 'Heidelberg', de: 'Heidelberg' },
  { value: 'Other (DE / EU)', en: 'Other (DE / EU)', de: 'Andere (DE / EU)' },
] as const;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function App() {
  const [lang, setLang] = useState<'en' | 'de'>('en');
  const [waitlistCount, setWaitlistCount] = useState<number | null>(null);

  const [email, setEmail] = useState('');
  const [city, setCity] = useState('Munich');
  const [age16Plus, setAge16Plus] = useState(false);
  const [gdprConsent, setGdprConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState<'new' | 'already' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showUnsub, setShowUnsub] = useState(false);
  const [unsubEmail, setUnsubEmail] = useState('');
  const [unsubBusy, setUnsubBusy] = useState(false);
  const [unsubDone, setUnsubDone] = useState(false);
  const [unsubError, setUnsubError] = useState<string | null>(null);
  const [legalModal, setLegalModal] = useState<LegalModal>(null);
  const legalTitleId = useId();
  const legalDialogRef = useRef<HTMLDivElement | null>(null);
  const legalCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const doiProcessedRef = useRef(false);
  const [calcPillars, setCalcPillars] = useState<HabitPillar[]>(['movement', 'nutrition']);
  const [calcDays, setCalcDays] = useState(5);

  const [b2bOrgName, setB2bOrgName] = useState('');
  const [b2bOrgType, setB2bOrgType] = useState<'retail_partner' | 'school' | 'university' | 'employer'>(
    'retail_partner'
  );
  const [b2bEmail, setB2bEmail] = useState('');
  const [b2bSeats, setB2bSeats] = useState('150');
  const [b2bGdprConsent, setB2bGdprConsent] = useState(false);
  const [b2bBusy, setB2bBusy] = useState(false);
  const [b2bSubmitted, setB2bSubmitted] = useState(false);
  const [b2bError, setB2bError] = useState<string | null>(null);
  const [doiStatus, setDoiStatus] = useState<{ confirmed: boolean; city?: string; error?: boolean } | null>(null);

  const isDe = lang === 'de';
  const rewardEstimate = useMemo(
    () => estimateMonthlyHabitRewards(calcPillars, calcDays),
    [calcPillars, calcDays]
  );

  const handleToggleCalcPillar = (pillar: HabitPillar) => {
    setCalcPillars((prev) => {
      if (prev.includes(pillar)) {
        return prev.length <= 2 ? prev : prev.filter((p) => p !== pillar);
      }
      return [...prev, pillar];
    });
  };

  const refreshCount = async () => {
    const { data, error: err } = await supabase.rpc('get_waitlist_count');
    if (!err && typeof data === 'number') {
      setWaitlistCount(data);
    }
  };

  useEffect(() => {
    refreshCount();
    if (typeof window !== 'undefined' && !doiProcessedRef.current) {
      const params = new URLSearchParams(window.location.search);
      if (params.has('confirm_waitlist')) {
        doiProcessedRef.current = true;
        const token = params.get('confirm_waitlist')?.trim() ?? '';
        const cleanUrl = () => {
          const cleaned = new URLSearchParams(window.location.search);
          cleaned.delete('confirm_waitlist');
          const qs = cleaned.toString();
          window.history.replaceState(
            {},
            '',
            `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`
          );
        };
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) {
          supabase
            .rpc('confirm_waitlist_doi', { p_token: token })
            .then(
              ({ data, error: doiErr }) => {
                if (doiErr) {
                  setDoiStatus({ confirmed: false, error: true });
                  return;
                }
                const res = data as { confirmed?: boolean; city?: string } | null;
                setDoiStatus({ confirmed: Boolean(res?.confirmed), city: res?.city });
                cleanUrl();
              },
              () => {
                setDoiStatus({ confirmed: false, error: true });
              }
            );
        } else {
          setDoiStatus({ confirmed: false });
          cleanUrl();
        }
      }
    }
  }, []);

  useEffect(() => {
    if (!legalModal) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    legalCloseBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLegalModal(null);
        return;
      }
      if (e.key === 'Tab' && legalDialogRef.current) {
        const focusables = Array.from(
          legalDialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!legalDialogRef.current.contains(document.activeElement)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
          return;
        }
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      prevFocused?.focus?.();
    };
  }, [legalModal]);

  const handleJoinWaitlist = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitted(null);
    setUnsubDone(false);
    setUnsubError(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      setError(
        isDe
          ? 'Bitte gib eine gültige E-Mail-Adresse ein.'
          : 'Please enter a valid email address.'
      );
      return;
    }

    if (!age16Plus) {
      setError(
        isDe
          ? 'Bitte bestätige, dass du mindestens 16 Jahre alt bist (DSGVO Art. 8).'
          : 'Please confirm you are at least 16 years old (EU GDPR Art. 8).'
      );
      return;
    }
    if (!gdprConsent) {
      setError(
        isDe
          ? 'Bitte stimme der EU-DSGVO-Datenverarbeitung zu.'
          : 'Please accept the EU-GDPR privacy consent.'
      );
      return;
    }

    setBusy(true);
    try {
      const { error: insertErr } = await supabase.from('waitlist_signups').insert({
        email: normalizedEmail,
        city,
        age_16_plus_confirmed: true,
        gdpr_consent_accepted: true,
        consent_version: LEGAL_POLICY_VERSION,
        double_opt_in_required: true,
        referral_source: 'landing_web',
      });

      if (insertErr) {
        if (insertErr.code === '23505') {
          setSubmitted('already');
          void supabase.functions
            .invoke('waitlist-send-doi', {
              body: { email: normalizedEmail, lang },
            })
            .catch(() => {});
          return;
        }
        throw insertErr;
      }

      setSubmitted('new');
      setEmail('');
      setAge16Plus(false);
      setGdprConsent(false);
      void supabase.functions.invoke('waitlist-send-doi', {
        body: { email: normalizedEmail, lang },
      }).catch(() => {});
      await refreshCount();
    } catch (err) {
      setError(
        getErrorMessage(
          err,
          isDe ? 'Eintragung auf die Warteliste fehlgeschlagen.' : 'Unable to join waitlist'
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const handleUnsubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = unsubEmail.trim().toLowerCase();
    if (!EMAIL_REGEX.test(cleaned)) {
      setUnsubError(
        isDe
          ? 'Bitte gib eine gültige E-Mail-Adresse ein.'
          : 'Please enter a valid email address.'
      );
      return;
    }
    setUnsubBusy(true);
    setUnsubDone(false);
    setUnsubError(null);
    setError(null);
    setSubmitted(null);
    try {
      const { error: unsubErr } = await supabase.rpc('unsubscribe_waitlist', {
        p_email: cleaned,
      });
      if (unsubErr) throw unsubErr;
      setUnsubDone(true);
      setUnsubEmail('');
      await refreshCount();
    } catch (err) {
      setUnsubError(
        getErrorMessage(
          err,
          isDe ? 'Abmeldung konnte nicht verarbeitet werden.' : 'Unable to process withdrawal request'
        )
      );
    } finally {
      setUnsubBusy(false);
    }
  };

  const handleSubmitB2bInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    setB2bError(null);
    setB2bSubmitted(false);

    if (b2bOrgName.trim().length < 2 || b2bOrgName.trim().length > 120) {
      setB2bError(
        isDe
          ? 'Bitte einen gültigen Organisationsnamen (2–120 Zeichen) angeben.'
          : 'Please enter a valid organization name (2–120 characters).'
      );
      return;
    }

    const cleanedEmail = b2bEmail.trim().toLowerCase();
    if (!EMAIL_REGEX.test(cleanedEmail)) {
      setB2bError(
        isDe
          ? 'Bitte eine gültige geschäftliche E-Mail-Adresse eingeben.'
          : 'Please enter a valid business email address.'
      );
      return;
    }

    const rawSeats = b2bSeats.trim() === '' ? Number.NaN : Number(b2bSeats);
    if (!Number.isFinite(rawSeats) || rawSeats < 1 || rawSeats > 100000) {
      setB2bError(
        isDe
          ? 'Geschätzte Plätze müssen zwischen 1 und 100.000 liegen.'
          : 'Estimated seats must be between 1 and 100,000.'
      );
      return;
    }
    const parsedSeats = Math.round(rawSeats);

    if (!b2bGdprConsent) {
      setB2bError(
        isDe
          ? 'Bitte bestätigen Sie die DSGVO-Einwilligung für Ihre Pilot-Anfrage.'
          : 'Please accept the EU GDPR inquiry consent before submitting.'
      );
      return;
    }

    setB2bBusy(true);
    try {
      const { error: b2bErr } = await supabase.from('b2b_inquiries').insert({
        organization_name: b2bOrgName.trim(),
        organization_type: b2bOrgType,
        contact_email: cleanedEmail,
        estimated_seats: parsedSeats,
        gdpr_consent_accepted: true,
        consent_version: LEGAL_POLICY_VERSION,
        source: 'landing_web',
      });
      if (b2bErr) throw b2bErr;
      setB2bSubmitted(true);
      setB2bOrgName('');
      setB2bEmail('');
      setB2bGdprConsent(false);
    } catch (err) {
      setB2bError(
        getErrorMessage(
          err,
          isDe ? 'Pilot-Anfrage konnte nicht gesendet werden.' : 'Unable to send pilot inquiry'
        )
      );
    } finally {
      setB2bBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-dark">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-border bg-canvas/90 backdrop-blur">
        {import.meta.env.VITE_GITHUB_PAGES === 'true' && (() => {
          const hubBase = (import.meta.env.BASE_URL || '/Getit-/').replace(/\/+$/, '') + '/';
          return (
            <div className="bg-dark text-canvas px-6 py-2 text-xs flex flex-wrap items-center justify-center gap-4 border-b border-[#2B4032]">
              <span className="font-extrabold text-lime uppercase tracking-wide">
                GitHub Pages Test Hub
              </span>
              <a href={hubBase} className="font-bold underline hover:text-lime">
                Landing
              </a>
              <a href={`${hubBase}app/`} className="font-bold underline hover:text-lime">
                Consumer Web App
              </a>
              <a href={`${hubBase}partner/`} className="font-bold underline hover:text-lime">
                Partner &amp; B2B Portal
              </a>
            </div>
          );
        })()}
        {doiStatus && (
          <div
            data-testid="doi-status-banner"
            className={`relative px-10 py-2.5 text-center text-xs font-extrabold ${
              doiStatus.confirmed ? 'bg-lime text-dark' : 'bg-dark text-lime'
            }`}
          >
            <span>
              {doiStatus.confirmed
                ? isDe
                  ? `Wartelisten-Platz (§ 7 UWG Double-Opt-In) für ${
                      CITIES.find((c) => c.value === doiStatus.city)?.de ?? doiStatus.city ?? 'EU'
                    } erfolgreich bestätigt!`
                  : `Waitlist registration (§ 7 UWG Double Opt-In) confirmed for ${doiStatus.city ?? 'EU'}!`
                : doiStatus.error
                  ? isDe
                    ? 'Bestätigung aktuell nicht möglich (Netzwerkfehler). Bitte lade die Seite erneut.'
                    : 'Could not verify waitlist link due to a network error. Please refresh to retry.'
                  : isDe
                    ? 'Dieser Bestätigungslink ist ungültig oder die E-Mail wurde bereits gelöscht.'
                    : 'This waitlist confirmation link is invalid or the signup has already been erased.'}
            </span>
            <button
              type="button"
              onClick={() => setDoiStatus(null)}
              aria-label={isDe ? 'Hinweis schließen' : 'Dismiss banner'}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 hover:opacity-75"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="text-2xl font-black tracking-tight">
              getit<span className="text-sage">!</span>
            </span>
            <span className="hidden sm:inline-block rounded-full bg-lime px-3 py-0.5 text-xs font-extrabold text-dark">
              {isDe ? 'Ab 16 • Kostenlos' : '16+ • Free'}
            </span>
          </div>

          <nav className="flex items-center gap-3">
            <a
              href="#pillars"
              className="hidden md:inline-block text-sm font-bold text-muted hover:text-dark"
            >
              {isDe ? '4 Bereiche' : '4 Pillars'}
            </a>
            <a
              href="#partners"
              className="hidden md:inline-block text-sm font-bold text-muted hover:text-dark"
            >
              {isDe ? 'Für Partner' : 'For Partners'}
            </a>
            <a
              href="#waitlist"
              className="rounded-full bg-dark px-4 py-2 text-xs font-extrabold text-lime hover:opacity-90"
            >
              {isDe ? 'Platz sichern' : 'Join Waitlist'}
            </a>
            <button
              onClick={() => setLang((l) => (l === 'en' ? 'de' : 'en'))}
              className="rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-extrabold text-dark"
            >
              {lang.toUpperCase()}
            </button>
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <section className="mx-auto max-w-6xl px-6 py-14 lg:py-20 grid gap-10 lg:grid-cols-12 items-center">
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full bg-surface border border-border px-4 py-1.5 text-xs font-extrabold text-dark shadow-sm">
            <Sparkles className="h-3.5 w-3.5 text-sage" />
            <span>
              {waitlistCount !== null && waitlistCount > 0
                ? `${waitlistCount.toLocaleString(isDe ? 'de-DE' : 'en-US')} ${
                    isDe ? 'junge Menschen auf der Warteliste' : 'students & young adults on the waitlist'
                  }`
                : isDe
                  ? 'EU-Beta-Warteliste jetzt offen • München & DE'
                  : 'EU Beta Waitlist Now Open • Munich & DE'}
            </span>
          </div>

          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black tracking-tight leading-[1.06]">
            Get your life together.{' '}
            <span className="inline-block rounded-2xl bg-lime px-3 py-1 text-dark">
              {isDe ? 'Und werd belohnt.' : 'And get rewarded.'}
            </span>
          </h1>

          <p className="text-base sm:text-lg text-muted max-w-xl leading-relaxed">
            {isDe
              ? 'Gesunde Ernährung ist oft teurer als Fast Food. getit! verwandelt Schritte, frisches Essen (ohne Kalorienzählen), Schlaf und weniger Handyzeit in echte Supermarkt-Rabatte, Drogerie-Gutscheine & Spenden.'
              : 'Healthy food often costs more than ultra-processed snacks. getit! turns daily steps, fresh-food habits (zero calorie counting), sleep, and digital detox into real supermarket discounts, drugstore vouchers & charitable donations.'}
          </p>

          <div className="flex flex-wrap gap-3">
            <a
              href="#waitlist"
              className="inline-flex items-center gap-2 rounded-full bg-dark px-6 py-3.5 text-sm font-extrabold text-lime hover:opacity-95"
            >
              <span>{isDe ? 'Jetzt +150 Startpunkte sichern' : 'Claim +150 Welcome Points'}</span>
              <ArrowRight className="h-4 w-4" />
            </a>
            <a
              href="#pillars"
              className="inline-flex items-center gap-2 rounded-full border-2 border-dark px-6 py-3.5 text-sm font-extrabold text-dark hover:bg-surface"
            >
              {isDe ? 'Wie es funktioniert' : 'How it works'}
            </a>
          </div>

          <div className="flex flex-wrap gap-5 pt-2 text-xs font-bold text-muted">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-dark" />
              {isDe ? 'Daten bleiben in der EU' : 'EU-only GDPR storage'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-dark" />
              {isDe ? 'Garantiert ohne Kalorienzählen' : 'Zero calorie counting'}
            </span>
          </div>
        </div>

        {/* App Preview Mockup Card (mirrors Figure 1 in Businessplan) */}
        <div className="lg:col-span-5">
          <div className="rounded-[32px] bg-dark p-6 text-canvas shadow-2xl space-y-5 border border-[#223528]">
            <div className="flex items-center justify-between">
              <span className="text-xl font-black">
                getit<span className="text-lime">!</span>
              </span>
              <span className="rounded-full bg-[#1D2E23] px-3 py-1 text-xs font-bold text-lime">
                🔥 7 {isDe ? 'Tage-Serie' : 'day streak'}
              </span>
            </div>

            <div className="rounded-2xl bg-[#1D2E23] p-5">
              <p className="text-xs font-bold uppercase text-sage">
                {isDe ? 'Dein Punktestand' : 'Points Balance'}
              </p>
              <p className="text-4xl font-black text-lime mt-1">
                {isDe ? '2.480 Pkt' : '2,480 pts'}
              </p>
              <div className="mt-4 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span>{isDe ? 'Bewegung • 8.200 Schritte' : 'Movement • 8,200 steps'}</span>
                  <span className="text-lime font-bold">
                    {isDe ? '+50 Pkt ✓' : '+50 pts ✓'}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-dark overflow-hidden">
                  <div className="h-full w-[92%] bg-lime rounded-full" />
                </div>
                <div className="flex justify-between pt-1">
                  <span>{isDe ? 'Ernährung • Frisches Obst' : 'Nutrition • Fresh produce'}</span>
                  <span className="text-lime font-bold">
                    {isDe ? '+40 Pkt ✓' : '+40 pts ✓'}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-dark overflow-hidden">
                  <div className="h-full w-full bg-lime rounded-full" />
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-lime p-4 text-dark flex items-center justify-between">
              <div>
                <p className="text-[11px] font-extrabold uppercase opacity-75">FrischeMarkt Regional</p>
                <p className="text-base font-black">
                  {isDe ? '20% auf Obst & Gemüse' : '20% off Fresh Fruit & Veggies'}
                </p>
              </div>
              <span className="rounded-full bg-dark px-3 py-1.5 text-xs font-extrabold text-lime">
                {isDe ? '120 Pkt' : '120 pts'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 4 Pillars Section */}
      <section id="pillars" className="bg-dark text-canvas py-16">
        <div className="mx-auto max-w-6xl px-6 space-y-10">
          <div className="max-w-2xl space-y-3">
            <span className="rounded-full bg-lime px-3 py-1 text-xs font-extrabold text-dark">
              {isDe ? 'Vier Bereiche. Du wählst zwei.' : 'Four Pillars. You Pick Two.'}
            </span>
            <h2 className="text-3xl sm:text-4xl font-black">
              {isDe
                ? 'Kleine tägliche Ziele statt strenger Diäten.'
                : 'Achievable daily habits instead of strict diets.'}
            </h2>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: Footprints,
                title: isDe ? '1. Bewegung' : '1. Movement',
                desc: isDe
                  ? 'Automatische Schritte über Apple Health & Google Health Connect + Laufclubs.'
                  : 'Automatic daily steps via Apple Health & Google Health Connect + running clubs.',
              },
              {
                icon: Apple,
                title: isDe ? '2. Ernährung' : '2. Nutrition',
                desc: isDe
                  ? 'Einfache Frische-Check-ins für Obst, Vollkorn & Wasser. Ohne Kalorienzählen.'
                  : 'Simple fresh-food check-ins for fruit, whole grains & hydration. No calorie counting.',
              },
              {
                icon: Moon,
                title: isDe ? '3. Schlaf' : '3. Sleep',
                desc: isDe
                  ? 'Regelmäßige Schlafenszeiten & Erholung im Blick behalten und belohnen.'
                  : 'Track nightly rest targets and build healthier sleep consistency.',
              },
              {
                icon: Smartphone,
                title: isDe ? '4. Handyzeit' : '4. Screen Time',
                desc: isDe
                  ? 'Digital Detox unter deinem Tageslimit (statt Ø 4 Std./Tag in Deutschland).'
                  : 'Daily digital-detox goals to beat Germany’s 4h/day smartphone average.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="rounded-3xl bg-[#1D2E23] p-6 space-y-3 border border-[#2B4032]">
                  <div className="h-10 w-10 rounded-2xl bg-lime text-dark flex items-center justify-center">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="text-lg font-extrabold text-lime">{item.title}</h3>
                  <p className="text-sm text-sage leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Interactive Monthly Rewards Calculator */}
      <section className="mx-auto max-w-6xl px-6 pt-16">
        <div className="rounded-[32px] bg-surface border border-border p-8 sm:p-10 grid gap-8 lg:grid-cols-12 items-center shadow-sm">
          <div className="lg:col-span-7 space-y-5">
            <span className="rounded-full bg-dark px-3 py-1 text-xs font-extrabold text-lime">
              {isDe ? 'Interaktiver Prämien-Rechner' : 'Interactive Rewards Calculator'}
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-dark">
              {isDe
                ? 'Wie viel sparst du pro Monat mit deinen Routinen?'
                : 'See what your daily habits earn every month.'}
            </h2>
            <div className="space-y-2">
              <p className="text-xs font-bold text-muted uppercase">
                {isDe ? 'Bereiche wählen (mind. 2 aktiv)' : 'Select active pillars (min. 2)'}
              </p>
              <div className="flex flex-wrap gap-2">
                {ALL_PILLARS.map((pillar) => {
                  const active = calcPillars.includes(pillar);
                  return (
                    <button
                      key={pillar}
                      type="button"
                      onClick={() => handleToggleCalcPillar(pillar)}
                      className={`rounded-full px-4 py-2 text-xs font-extrabold border transition ${
                        active
                          ? 'bg-dark text-lime border-dark'
                          : 'bg-canvas text-dark border-border hover:border-dark'
                      }`}
                    >
                      {PILLAR_LABELS[lang][pillar].title} (+{PILLAR_POINTS[pillar]} {isDe ? 'Pkt' : 'pts'})
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs font-bold">
                <span className="text-muted">
                  {isDe ? 'Aktive Tage pro Woche' : 'Active days per week'}
                </span>
                <span className="text-dark font-extrabold">
                  {calcDays} / 7 {isDe ? 'Tage' : 'days'}
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={7}
                step={1}
                value={calcDays}
                onChange={(e) => setCalcDays(Number(e.target.value))}
                className="w-full accent-dark"
              />
            </div>

            <p className="text-[11px] text-muted">
              {isDe
                ? 'Beispielrechnung auf Basis Ø 200 Punkte je Gutschein; tatsächliche Rabatte variieren je Partner.'
                : 'Illustrative example based on 200-pt average vouchers; actual discounts vary by partner.'}
            </p>
          </div>

          <div className="lg:col-span-5 rounded-3xl bg-dark text-canvas p-6 space-y-5 border border-[#223528]">
            <div>
              <p className="text-xs font-bold uppercase text-sage">
                {isDe ? 'Geschätzte Punkte / Monat' : 'Estimated Monthly Points'}
              </p>
              <p
                data-testid="calc-monthly-points"
                className="text-4xl font-black text-lime mt-1"
              >
                {rewardEstimate.monthlyPoints.toLocaleString(isDe ? 'de-DE' : 'en-US')}{' '}
                {isDe ? 'Pkt' : 'pts'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-2xl bg-[#1D2E23] p-4">
              <div>
                <p className="text-[11px] uppercase text-sage font-bold">
                  {isDe ? 'Gutscheine / Mon.' : 'Vouchers / mo'}
                </p>
                <p className="text-2xl font-black text-canvas">
                  {rewardEstimate.estimatedVouchersPerMonth}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase text-sage font-bold">
                  {isDe ? 'Ersparnis ca.' : 'Illustrative Value'}
                </p>
                <p className="text-2xl font-black text-lime">
                  ~€{isDe
                    ? rewardEstimate.estimatedMonthlySavingsEur.toFixed(2).replace('.', ',')
                    : rewardEstimate.estimatedMonthlySavingsEur.toFixed(2)}
                </p>
              </div>
            </div>
            <a
              href="#waitlist"
              className="block w-full text-center rounded-full bg-lime py-3 text-sm font-black text-dark hover:brightness-95"
            >
              {isDe ? 'Jetzt auf die Warteliste →' : 'Reserve Your Spot →'}
            </a>
          </div>
        </div>
      </section>

      {/* Rewards & Community */}
      <section className="mx-auto max-w-6xl px-6 py-16 grid gap-6 md:grid-cols-3">
        <div className="rounded-3xl bg-surface border border-border p-6 space-y-3">
          <Gift className="h-7 w-7 text-dark" />
          <h3 className="text-xl font-black">
            {isDe ? 'Rabatte auf Frisches' : 'Fresh Food & Drugstore Deals'}
          </h3>
          <p className="text-sm text-muted">
            {isDe
              ? 'Tausche Punkte per QR-Code an der Kasse gegen 15–20% Rabatt auf Obst, Gemüse & Drogerie.'
              : 'Redeem points for scannable QR vouchers at supermarkets, fresh delivery services, and drugstores.'}
          </p>
        </div>

        <div className="rounded-3xl bg-surface border border-border p-6 space-y-3">
          <Users className="h-7 w-7 text-dark" />
          <h3 className="text-xl font-black">
            {isDe ? 'Running Clubs & Battles' : 'Running Clubs & Battles'}
          </h3>
          <p className="text-sm text-muted">
            {isDe
              ? 'Gründe oder tritt einem Uni-/Schul-Laufclub bei und gewinne wöchentliche Stadt-Battles.'
              : 'Join local university or school running clubs, RSVP to joint runs, and win weekly club battles.'}
          </p>
        </div>

        <div className="rounded-3xl bg-surface border border-border p-6 space-y-3">
          <HeartHandshake className="h-7 w-7 text-dark" />
          <h3 className="text-xl font-black">
            {isDe ? 'Spenden für den guten Zweck' : 'Charitable Donations'}
          </h3>
          <p className="text-sm text-muted">
            {isDe
              ? 'Du entscheidest: eigene Gutscheine einlösen oder gesammelte Punkte direkt für soziale Projekte spenden.'
              : 'Your points, your choice: claim personal discounts or donate directly to youth food banks & urban trees.'}
          </p>
        </div>
      </section>

      {/* B2B Partners, Schools & Employers Pilot Section */}
      <section id="partners" className="mx-auto max-w-6xl px-6 pb-16">
        <div className="rounded-[32px] bg-surface border border-border p-8 sm:p-10 grid gap-8 lg:grid-cols-12 items-start shadow-sm">
          <div className="lg:col-span-6 space-y-4">
            <span className="rounded-full bg-dark px-3 py-1 text-xs font-extrabold text-lime">
              {isDe ? 'B2B • Handel, Schulen & Arbeitgeber' : 'B2B • Retail, Schools & Employers'}
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-dark">
              {isDe
                ? 'Für Einzelhandel, Hochschulen & Betriebliche Gesundheit'
                : 'Partner with getit! for Retail, Campuses & Employers'}
            </h2>
            <p className="text-sm text-muted leading-relaxed">
              {isDe
                ? 'Gewinnen Sie gesundheitsbewusste junge Zielgruppen ohne Vorabkosten im Handel (nur Provision bei QR-Einlösung) oder lizenzieren Sie getit! ab €1,00/Nutzer/Monat für Schulen & Teams.'
                : 'Drive qualified foot traffic with zero upfront retail risk (pay-per-redemption QR commission only) or deploy campus and workplace wellness licenses from €1.00/user/month.'}
            </p>
            <div className="grid gap-3 sm:grid-cols-3 pt-2">
              <div className="rounded-2xl bg-canvas border border-border p-3.5 space-y-1">
                <p className="text-xs font-black text-dark">
                  {isDe ? 'Einzelhandel' : 'Retail & Food'}
                </p>
                <p className="text-[11px] text-muted">
                  {isDe ? 'Nur Provision pro QR-Einlösung' : 'Commission per QR redemption only'}
                </p>
              </div>
              <div className="rounded-2xl bg-canvas border border-border p-3.5 space-y-1">
                <p className="text-xs font-black text-dark">
                  {isDe ? 'Schulen & Unis' : 'Schools & Unis'}
                </p>
                <p className="text-[11px] text-muted">
                  {isDe ? '€1,00 / Nutzer / Mon. inkl. Club-Battles' : '€1.00 / user / mo incl. club battles'}
                </p>
              </div>
              <div className="rounded-2xl bg-canvas border border-border p-3.5 space-y-1">
                <p className="text-xs font-black text-dark">
                  {isDe ? 'Arbeitgeber' : 'Employers'}
                </p>
                <p className="text-[11px] text-muted">
                  {isDe ? '€2,00 / Nutzer / Mon. • AVV (Art. 28)' : '€2.00 / user / mo • Art. 28 DPA'}
                </p>
              </div>
            </div>
          </div>

          <form
            id="b2b-inquiry-form"
            onSubmit={handleSubmitB2bInquiry}
            className="lg:col-span-6 rounded-3xl bg-canvas border border-border p-6 space-y-3"
          >
            <h3 className="text-lg font-black text-dark">
              {isDe ? 'Pilot- & Partner-Anfrage senden' : 'Request a Pilot or Partner Onboarding'}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                required
                minLength={2}
                maxLength={120}
                value={b2bOrgName}
                onChange={(e) => setB2bOrgName(e.target.value)}
                placeholder="REWE Regional / TU München / Acme GmbH"
                className="rounded-xl bg-surface border border-border px-3.5 py-2.5 text-sm text-dark outline-none focus:border-dark"
              />
              <select
                value={b2bOrgType}
                onChange={(e) =>
                  setB2bOrgType(
                    e.target.value as 'retail_partner' | 'school' | 'university' | 'employer'
                  )
                }
                aria-label={isDe ? 'Organisationstyp' : 'Organization type'}
                className="rounded-xl bg-surface border border-border px-3.5 py-2.5 text-sm text-dark outline-none focus:border-dark"
              >
                <option value="retail_partner">
                  {isDe ? 'Einzelhandel / Marke' : 'Retail / Fresh Food Partner'}
                </option>
                <option value="school">{isDe ? 'Schule' : 'School'}</option>
                <option value="university">{isDe ? 'Hochschule / Universität' : 'University'}</option>
                <option value="employer">{isDe ? 'Arbeitgeber / B2B' : 'Employer / Corporate'}</option>
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <input
                required
                type="email"
                value={b2bEmail}
                onChange={(e) => setB2bEmail(e.target.value)}
                placeholder={isDe ? 'kontakt@organisation.de' : 'partners@company.de'}
                className="sm:col-span-2 rounded-xl bg-surface border border-border px-3.5 py-2.5 text-sm text-dark outline-none focus:border-dark"
              />
              <input
                required
                type="number"
                min={1}
                max={100000}
                value={b2bSeats}
                onChange={(e) => setB2bSeats(e.target.value)}
                aria-label={isDe ? 'Geschätzte Plätze / Reichweite' : 'Estimated seats or reach'}
                className="rounded-xl bg-surface border border-border px-3.5 py-2.5 text-sm text-dark outline-none focus:border-dark"
              />
            </div>

            <label className="flex items-start gap-2.5 text-xs text-muted cursor-pointer">
              <input
                type="checkbox"
                checked={b2bGdprConsent}
                onChange={(e) => setB2bGdprConsent(e.target.checked)}
                className="mt-0.5 accent-dark"
              />
              <span>
                {isDe
                  ? 'Ich stimme der Speicherung meiner geschäftlichen Kontaktdaten in der EU (Art. 6 Abs. 1 lit. b/a DSGVO) zur Pilot-Bearbeitung zu; Art. 28 AVV auf Anfrage.'
                  : 'I consent to storing my business contact details in the EU (Art. 6(1)(b)/(a) GDPR) to process this pilot inquiry; Art. 28 DPA available.'}
              </span>
            </label>

            {b2bError && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-bold text-red-700">
                {b2bError}
              </div>
            )}
            {b2bSubmitted && (
              <div className="rounded-xl bg-lime border border-dark/20 p-3 text-xs font-extrabold text-dark">
                {isDe
                  ? 'Vielen Dank! Ihre B2B-Pilotanfrage wurde DSGVO-konform in der EU gespeichert.'
                  : 'Thank you! Your B2B pilot inquiry has been securely saved in our EU database.'}
              </div>
            )}

            <button
              type="submit"
              disabled={b2bBusy}
              className="w-full rounded-full bg-dark py-3 text-sm font-black text-lime hover:opacity-95 disabled:opacity-50"
            >
              {b2bBusy ? '...' : isDe ? 'B2B-Pilot anfragen' : 'Request B2B Pilot'}
            </button>
          </form>
        </div>
      </section>

      {/* Live EU-GDPR 16+ Waitlist Form */}
      <section id="waitlist" className="mx-auto max-w-3xl px-6 pb-20">
        <div className="rounded-[32px] bg-dark text-canvas p-8 sm:p-10 space-y-6">
          <div className="space-y-2">
            <span className="rounded-full bg-lime px-3 py-1 text-xs font-extrabold text-dark">
              {isDe ? 'Early Access +150 Punkte' : 'Early Access +150 Points'}
            </span>
            <h2 className="text-3xl font-black">
              {isDe
                ? 'Sei dabei, wenn getit! in deiner Stadt startet.'
                : 'Be first when getit! launches in your city.'}
            </h2>
            <p className="text-sm text-sage">
              {isDe
                ? 'Kostenlos ab 16 Jahren. Jederzeit abmeldbar. Alle Daten bleiben in der EU.'
                : 'Free for 16+. Unsubscribe anytime. All data stays strictly inside the EU.'}
            </p>
          </div>

          <form onSubmit={handleJoinWaitlist} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@uni-muenchen.de"
                className="sm:col-span-2 rounded-2xl bg-[#1D2E23] border border-[#2B4032] px-4 py-3 text-sm text-canvas placeholder:text-sage outline-none focus:border-lime"
              />
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="rounded-2xl bg-[#1D2E23] border border-[#2B4032] px-4 py-3 text-sm text-canvas outline-none focus:border-lime"
              >
                {CITIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {isDe ? c.de : c.en}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-start gap-3 text-xs text-canvas cursor-pointer">
              <input
                type="checkbox"
                checked={age16Plus}
                onChange={(e) => setAge16Plus(e.target.checked)}
                className="mt-0.5 accent-lime"
              />
              <span>
                {isDe
                  ? 'Ich bestätige, dass ich mindestens 16 Jahre alt bin (DSGVO Art. 8).'
                  : 'I confirm that I am at least 16 years old (EU GDPR Art. 8).'}
              </span>
            </label>

            <label className="flex items-start gap-3 text-xs text-sage cursor-pointer">
              <input
                type="checkbox"
                checked={gdprConsent}
                onChange={(e) => setGdprConsent(e.target.checked)}
                className="mt-0.5 accent-lime"
              />
              <span>
                {isDe
                  ? 'Ich willige in die Speicherung meiner E-Mail in der EU (Supabase eu-west-1) für Beta-Start-Updates im Double-Opt-In-Verfahren (§ 7 UWG) ein. Widerruf & Abmeldung jederzeit möglich.'
                  : 'I consent to storing my email in the EU (Supabase eu-west-1) for beta launch updates via Double Opt-In (§ 7 UWG). Revocable & one-click unsubscribe anytime.'}
              </span>
            </label>

            {error && (
              <div className="rounded-2xl bg-red-950/60 border border-red-400/40 p-3 text-xs font-bold text-red-200">
                {error}
              </div>
            )}

            {submitted === 'new' && (
              <div className="rounded-2xl bg-lime p-4 text-sm font-extrabold text-dark">
                {isDe
                  ? 'Du stehst auf der Warteliste! Bitte prüfe dein Postfach für den Bestätigungslink (§ 7 UWG Double-Opt-In) — deine +150 Startpunkte warten.'
                  : 'You’re on the waitlist! Check your email for the § 7 UWG Double Opt-In confirmation link — your +150 welcome points are reserved.'}
              </div>
            )}

            {submitted === 'already' && (
              <div className="rounded-2xl bg-[#1D2E23] border border-lime p-4 text-sm font-bold text-lime">
                {isDe
                  ? 'Diese E-Mail steht bereits auf unserer Warteliste — falls noch nicht bestätigt, senden wir den Bestätigungslink erneut!'
                  : 'You’re already registered on our waitlist — if unconfirmed, we’ve triggered a fresh confirmation link!'}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-full bg-lime py-3.5 text-sm font-black text-dark hover:brightness-95 disabled:opacity-50"
            >
              {busy ? '...' : isDe ? 'Auf die Warteliste' : 'Join the Waitlist'}
            </button>
          </form>

          <div className="pt-2 border-t border-[#2B4032]">
            <button
              type="button"
              onClick={() => {
                setShowUnsub((v) => !v);
                setUnsubDone(false);
                setUnsubError(null);
              }}
              className="text-xs font-bold text-sage hover:text-lime underline"
            >
              {isDe
                ? 'Bereits angemeldet? E-Mail abbestellen & löschen (DSGVO Art. 7 Abs. 3 & § 7 UWG)'
                : 'Already registered? Unsubscribe / Erase email (GDPR Art. 7(3) & § 7 UWG)'}
            </button>

            {showUnsub && (
              <form onSubmit={handleUnsubscribe} className="mt-3 space-y-2.5">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    required
                    type="email"
                    value={unsubEmail}
                    onChange={(e) => setUnsubEmail(e.target.value)}
                    placeholder={isDe ? 'E-Mail-Adresse zum Löschen eingeben' : 'Enter email to erase'}
                    className="flex-1 rounded-2xl bg-[#1D2E23] border border-[#2B4032] px-4 py-2.5 text-xs text-canvas placeholder:text-sage outline-none focus:border-lime"
                  />
                  <button
                    type="submit"
                    disabled={unsubBusy}
                    className="rounded-full border border-lime px-4 py-2.5 text-xs font-extrabold text-lime hover:bg-lime hover:text-dark disabled:opacity-50"
                  >
                    {unsubBusy ? '...' : isDe ? 'Widerrufen & Löschen' : 'Unsubscribe & Erase'}
                  </button>
                </div>
                {unsubError && (
                  <p className="text-xs font-bold text-red-300">{unsubError}</p>
                )}
                {unsubDone && (
                  <p className="text-xs font-bold text-lime">
                    {isDe
                      ? 'Falls diese Adresse eingetragen war, wurde sie unverzüglich aus unserer EU-Warteliste gelöscht.'
                      : 'If this address was registered, it has been immediately removed from our EU waitlist.'}
                  </p>
                )}
              </form>
            )}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-border bg-surface">
        <div className="mx-auto max-w-6xl px-6 py-8 space-y-3 text-xs text-muted">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <span className="font-black text-dark">getit!</span>
              <span>
                {isDe
                  ? '• Bring dein Leben in Form. Und werd belohnt.'
                  : '• Get your life together. And get rewarded.'}
              </span>
            </div>
            <div className="flex flex-wrap gap-5 font-bold">
              <button onClick={() => setLegalModal('impressum')} className="hover:text-dark underline">
                Impressum
              </button>
              <button onClick={() => setLegalModal('privacy')} className="hover:text-dark underline">
                {isDe ? 'Datenschutz (DSGVO)' : 'Privacy (EU GDPR)'}
              </button>
              <button onClick={() => setLegalModal('terms')} className="hover:text-dark underline">
                {isDe ? 'AGB & Widerruf' : 'Terms & Withdrawal'}
              </button>
            </div>
          </div>
          <p className="text-[11px] text-muted">
            {isDe
              ? 'Lifestyle- & Motivations-App — kein Medizinprodukt (EU MDR 2017/745). Keine Drittanbieter-Tracking-Cookies (§ 25 TDDDG).'
              : 'Lifestyle & habit app — not a medical device (EU MDR 2017/745). No third-party tracking cookies (§ 25 TDDDG).'}
          </p>
        </div>
      </footer>

      {/* Legal Modal */}
      {legalModal && (
        <div
          onClick={() => setLegalModal(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div
            ref={legalDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={legalTitleId}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-3xl bg-surface p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-4 sticky top-0 bg-surface pb-2 border-b border-border">
              <div>
                <h3 id={legalTitleId} className="text-lg font-black">
                  {legalModal === 'impressum'
                    ? 'Impressum (§ 5 DDG)'
                    : legalModal === 'privacy'
                      ? isDe
                        ? 'Datenschutzerklärung (DSGVO & TDDDG)'
                        : 'Privacy Policy (EU GDPR & TDDDG)'
                      : isDe
                        ? 'Nutzungsbedingungen & Widerrufsbelehrung'
                        : 'Terms of Use & Withdrawal Notice'}
                </h3>
                <p className="text-[11px] font-bold text-muted">Policy {LEGAL_POLICY_VERSION}</p>
              </div>
              <button
                ref={legalCloseBtnRef}
                type="button"
                aria-label={isDe ? 'Schließen' : 'Close'}
                onClick={() => setLegalModal(null)}
                className="rounded-full bg-canvas p-2 text-dark"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4">
              {(legalModal === 'impressum'
                ? LEGAL_DOCUMENTS[lang].impressum
                : legalModal === 'privacy'
                  ? LEGAL_DOCUMENTS[lang].privacy
                  : [...LEGAL_DOCUMENTS[lang].terms, ...LEGAL_DOCUMENTS[lang].withdrawal]
              ).map((sec) => (
                <div key={sec.title} className="space-y-1">
                  <h4 className="text-xs font-extrabold text-dark">{sec.title}</h4>
                  <p className="text-xs text-muted leading-relaxed whitespace-pre-line">{sec.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
