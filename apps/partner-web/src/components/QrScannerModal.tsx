import React, { useEffect, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, X } from 'lucide-react';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScan: (decodedText: string) => void;
}

export function QrScannerModal({ open, onClose, onScan }: QrScannerModalProps) {
  const [cameraError, setCameraError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCameraError(null);
    const scanner = new Html5Qrcode('getit-qr-reader');
    let stopped = false;

    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => {
          if (stopped) return;
          stopped = true;
          scanner
            .stop()
            .catch(() => {})
            .finally(() => {
              onScan(decodedText);
              onClose();
            });
        },
        () => {}
      )
      .catch((err) => {
        setCameraError(
          err instanceof Error
            ? err.message
            : 'Camera access unavailable. Enter the voucher code manually.'
        );
      });

    return () => {
      if (!stopped) {
        stopped = true;
        scanner.stop().catch(() => {});
      }
    };
  }, [open, onClose, onScan]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-md rounded-3xl bg-surface p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-extrabold text-dark">
            <Camera className="h-5 w-5" />
            <span>Scan Customer QR Code</span>
          </div>
          <button onClick={onClose} className="rounded-full bg-canvas p-2 text-dark">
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
