import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { Voucher } from '@getit/shared';
import { useLanguage } from '../context/LanguageContext';
import { COLORS } from '../theme/tokens';
import { Card } from './Card';
import { LimeBadge } from './LimeBadge';

interface QRVoucherCardProps {
  voucher: Voucher;
}

function formatCountdown(expiresAtIso: string, nowMs: number): string {
  const diff = Math.max(0, new Date(expiresAtIso).getTime() - nowMs);
  if (diff <= 0) return '00:00:00';
  const totalSec = Math.floor(diff / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function QRVoucherCard({ voucher }: QRVoucherCardProps) {
  const { lang } = useLanguage();
  const [nowMs, setNowMs] = useState(Date.now());
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const effectiveStatus =
    voucher.status === 'active' && new Date(voucher.expiresAt).getTime() <= nowMs
      ? 'expired'
      : voucher.status;

  useEffect(() => {
    if (effectiveStatus !== 'active') return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [effectiveStatus]);

  const canWebCopy =
    Platform.OS === 'web' && typeof navigator !== 'undefined' && Boolean(navigator.clipboard);

  const handleCopy = async () => {
    if (!canWebCopy) return;
    try {
      await navigator.clipboard.writeText(voucher.code);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard write refusal
    }
  };

  const badgeVariant =
    effectiveStatus === 'active'
      ? 'lime'
      : effectiveStatus === 'redeemed'
        ? 'dark'
        : 'muted';

  return (
    <Card style={{ alignItems: 'center', gap: 14, padding: 22 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
        <LimeBadge label={voucher.discountLabel} variant="dark" />
        <LimeBadge label={effectiveStatus.toUpperCase()} variant={badgeVariant} />
      </View>

      <Text style={{ fontSize: 20, fontWeight: '900', color: COLORS.dark, textAlign: 'center' }}>
        {voucher.rewardTitle}
      </Text>
      <Text style={{ fontSize: 13, color: COLORS.textSecondary, fontWeight: '600' }}>
        {voucher.partnerName}
      </Text>

      <View
        style={{
          padding: 16,
          backgroundColor: '#FFFFFF',
          borderRadius: 20,
          borderWidth: 2,
          borderColor: COLORS.dark,
        }}
      >
        <QRCode value={voucher.qrPayload} size={180} color={COLORS.dark} backgroundColor="#FFFFFF" />
      </View>

      <Pressable
        onPress={handleCopy}
        style={{
          backgroundColor: '#F6F7F4',
          borderWidth: 1,
          borderColor: COLORS.border,
          paddingHorizontal: 18,
          paddingVertical: 10,
          borderRadius: 14,
          alignItems: 'center',
        }}
      >
        <Text style={{ fontSize: 18, fontWeight: '900', letterSpacing: 1.4, color: COLORS.dark }}>
          {voucher.code}
        </Text>
        {canWebCopy && (
          <Text style={{ fontSize: 11, color: COLORS.sage, fontWeight: '700', marginTop: 2 }}>
            {copied
              ? lang === 'de'
                ? 'In die Zwischenablage kopiert!'
                : 'Copied to clipboard!'
              : lang === 'de'
                ? 'Zum Kopieren antippen'
                : 'Tap code to copy'}
          </Text>
        )}
      </Pressable>

      {effectiveStatus === 'active' ? (
        <View style={{ alignItems: 'center' }}>
          <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.textSecondary }}>
            {lang === 'de' ? 'GÜLTIG FÜR' : 'EXPIRES IN'}
          </Text>
          <Text style={{ fontSize: 22, fontWeight: '900', color: COLORS.dark, fontVariant: ['tabular-nums'] }}>
            {formatCountdown(voucher.expiresAt, nowMs)}
          </Text>
        </View>
      ) : (
        <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.sage }}>
          {effectiveStatus === 'redeemed' && voucher.redeemedAt
            ? lang === 'de'
              ? `Eingelöst am ${new Date(voucher.redeemedAt).toLocaleString()}`
              : `Redeemed on ${new Date(voucher.redeemedAt).toLocaleString()}`
            : lang === 'de'
              ? 'Abgelaufen'
              : 'Expired'}
        </Text>
      )}
    </Card>
  );
}
