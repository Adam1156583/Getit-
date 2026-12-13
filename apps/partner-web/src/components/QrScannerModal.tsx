import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, X } from 'lucide-react';

interface QrScannerModalProps {
  open: boolean;
  lang?: 'en' | 'de';
  onClose: () => void;
  onScan: (decodedText: string) => void;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

async function safeStopAndClear(scanner: Html5Qrcode | null): Promise<void> {
  if (!scanner) return;
  try {
    if (scanner.isScanning) {
      await scanner.stop();
    }
  } catch {
    // Ignore stop errors when camera was not running
  }
  try {
    scanner.clear();
  } catch {
    // Ignore DOM cleanup errors
  }
}

export function QrScannerModal({ open, lang = 'en', onClose, onScan }: QrScannerModalProps) {
  const isDe = lang === 'de';
  const titleId = useId();
  const [cameraError, setCameraError] = useState<string | null>(null);
  const isDeRef = useRef(isDe);
  const onCloseRef = useRef(onClose);
  const onScanRef = useRef(onScan);
  const activeRef = useRef(false);
  const lifecycleRef = useRef<Promise<void>>(Promise.resolve());
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  isDeRef.current = isDe;
  onCloseRef.current = onClose;
  onScanRef.current = onScan;

  useEffect(() => {
    if (!open) return;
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
  }, [open]);

  useEffect(() => {
    if (!open) {
      activeRef.current = false;
      return;
    }

    activeRef.current = true;
    setCameraError(null);
    let cancelled = false;
    let scanner: Html5Qrcode | null = null;

    lifecycleRef.current = lifecycleRef.current
      .then(async () => {
        if (cancelled || !activeRef.current) return;
        let instance: Html5Qrcode | null = null;
        try {
          instance = new Html5Qrcode('getit-qr-reader');
          scanner = instance;
          await instance.start(
            { facingMode: 'environment' },
            { fps: 10, qrbox: { width: 240, height: 240 } },
            (decodedText) => {
              if (cancelled || !activeRef.current) return;
              cancelled = true;
              activeRef.current = false;
              lifecycleRef.current = lifecycleRef.current
                .then(() => safeStopAndClear(instance))
                .catch(() => {})
                .finally(() => {
                  try {
                    onScanRef.current(decodedText);
                  } catch {
                    // ignore callback error
                  }
                  try {
                    onCloseRef.current();
                  } catch {
                    // ignore close callback error
                  }
                });
            },
            () => {}
          );
          if (cancelled || !activeRef.current) {
            await safeStopAndClear(instance);
          }
        } catch (err) {
          await safeStopAndClear(instance);
          if (cancelled || !activeRef.current) return;
          setCameraError(
            err instanceof Error
              ? err.message
              : isDeRef.current
                ? 'Kamerazugriff nicht verfügbar. Bitte Gutscheincode manuell eingeben.'
                : 'Camera access unavailable. Enter the voucher code manually.'
          );
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      activeRef.current = false;
      lifecycleRef.current = lifecycleRef.current
        .then(() => safeStopAndClear(scanner))
        .catch(() => {});
    };
  }, [open]);

  if (!open) return null;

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
        className="w-full max-w-md rounded-3xl bg-surface p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-extrabold text-dark">
            <Camera className="h-5 w-5" />
            <span id={titleId}>{isDe ? 'Kunden-QR-Code scannen' : 'Scan Customer QR Code'}</span>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            aria-label={isDe ? 'Schließen' : 'Close'}
            onClick={onClose}
            className="rounded-full bg-canvas p-2 text-dark"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div id="getit-qr-reader" className="w-full overflow-hidden rounded-2xl bg-black min-h-[260px]" />

        {cameraError && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs font-semibold text-amber-900">
            {cameraError}
          </div>
        )}
      </div>
    </div>
  );
}
