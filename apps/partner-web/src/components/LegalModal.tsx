import React, { useEffect, useId, useRef } from 'react';
import { LEGAL_DOCUMENTS, LEGAL_POLICY_VERSION } from '@getit/shared';
import { X } from 'lucide-react';

export type PartnerLegalTab = 'impressum' | 'privacy' | 'terms' | 'b2b' | null;

interface LegalModalProps {
  tab: PartnerLegalTab;
  lang: 'en' | 'de';
  onClose: () => void;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function LegalModal({ tab, lang, onClose }: LegalModalProps) {
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!tab) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!dialogRef.current.contains(document.activeElement)) {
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
  }, [tab]);

  if (!tab) return null;

  const isDe = lang === 'de';
  const docs = LEGAL_DOCUMENTS[lang];
  const sections =
    tab === 'impressum'
      ? docs.impressum
      : tab === 'privacy'
        ? docs.privacy
        : tab === 'b2b'
          ? [...docs.b2b, ...docs.terms]
          : [...docs.terms, ...docs.withdrawal];

  const heading =
    tab === 'impressum'
      ? 'Impressum (§ 5 DDG)'
      : tab === 'privacy'
        ? isDe
          ? 'Datenschutzerklärung (DSGVO & TDDDG)'
          : 'Privacy Policy (EU GDPR & TDDDG)'
        : tab === 'b2b'
          ? isDe
            ? 'Partner- & B2B-Bedingungen (AVV / Art. 28 DSGVO)'
            : 'Partner & B2B Terms (DPA / Art. 28 GDPR)'
          : isDe
            ? 'Nutzungsbedingungen & Widerrufsbelehrung'
            : 'Terms of Use & Withdrawal Notice';

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-3xl bg-surface p-6 space-y-4 shadow-xl"
      >
        <div className="flex items-center justify-between gap-4 sticky top-0 bg-surface pb-2 border-b border-border">
          <div>
            <h3 id={titleId} className="text-lg font-black text-dark">
              {heading}
            </h3>
            <p className="text-[11px] font-bold text-muted">Policy {LEGAL_POLICY_VERSION}</p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            aria-label={isDe ? 'Schließen' : 'Close'}
            onClick={onClose}
            className="rounded-full bg-canvas p-2 text-dark hover:bg-border"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4">
          {sections.map((sec) => (
            <div key={sec.title} className="space-y-1">
              <h4 className="text-xs font-extrabold text-dark">{sec.title}</h4>
              <p className="text-xs text-muted leading-relaxed whitespace-pre-line">{sec.body}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
