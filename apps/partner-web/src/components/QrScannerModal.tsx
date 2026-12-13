import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, X } from 'lucide-react';

interface QrScannerModalProps {
  open: boolean;
  lang?: 'en' | 'de';
  onClose: () => void;
  onScan: (decodedText: string) => void;
}

export function QrScannerModal({ open, lang = 'en', onClose, onScan }: QrScannerModalProps) {
  const isDe = lang === 'de';
  const [cameraError, setCameraError] = useState<string | null>(null);
  const onCloseRef = useRef(onClose);
  const onScanRef = useRef(onScan);

  useEffect(() => {
    onCloseRef.current = onClose;
    onScanRef.current = onScan;
  }, [onClose, onScan]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setCameraError(null);
    const scanner = new Html5Qrcode('getit-qr-reader');
    let cancelled = false;
    let started = false;

    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => {
          if (cancelled) return;
          cancelled = true;
          started = false;
          scanner
            .stop()
            .catch(() => {})
            .finally(() => {
              onScanRef.current(decodedText);
              onCloseRef.current();
            });
        },
        () => {}
      )
      .then(() => {
        if (cancelled) {
          scanner.stop().catch(() => {});
          return;
        }
        started = true;
      })
      .catch((err) => {
        if (cancelled) return;
        setCameraError(
          err instanceof Error
            ? err.message
            : isDe
              ? 'Kamerazugriff nicht verfügbar. Bitte Gutscheincode manuell eingeben.'
              : 'Camera access unavailable. Enter the voucher code manually.'
        );
      });

    return () => {
      cancelled = true;
      if (started) {
        started = false;
        scanner.stop().catch(() => {});
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl bg-surface p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-extrabold text-dark">
            <Camera className="h-5 w-5" />
            <span>{isDe ? 'Kunden-QR-Code scannen' : 'Scan Customer QR Code'}</span>
          </div>
          <button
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
