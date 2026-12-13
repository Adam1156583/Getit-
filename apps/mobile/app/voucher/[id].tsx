import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Voucher, VoucherStatus, getErrorMessage } from '@getit/shared';
import { QRVoucherCard } from '../../src/components/QRVoucherCard';
import { useAuth } from '../../src/context/AuthContext';
import { useLanguage } from '../../src/context/LanguageContext';
import { supabase } from '../../src/lib/supabase';
import { api } from '../../src/services/api';
import { COLORS } from '../../src/theme/tokens';

export default function VoucherDetailScreen() {
  const { id: rawId } = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(rawId) ? rawId[0] : rawId;
  const router = useRouter();
  const { loading: authLoading, token, user, passwordRecoveryMode } = useAuth();
  const { lang } = useLanguage();
  const isDe = lang === 'de';

  const [voucher, setVoucher] = useState<Voucher | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [justRedeemed, setJustRedeemed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setJustRedeemed(false);
    setVoucher(null);
    setErrorMsg(null);
    if (!user?.id || !id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    api
      .getMyVouchers(user.id)
      .then((res) => {
        if (cancelled) return;
        const found = res.vouchers.find((v) => v.id === id) ?? null;
        setVoucher(found);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setErrorMsg(
            getErrorMessage(
              err,
              isDe ? 'Gutschein konnte nicht geladen werden.' : 'Unable to load voucher.'
            )
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, id]);

  useEffect(() => {
    if (!id || !user?.id) return;
    const channel = supabase
      .channel(`voucher-${id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'vouchers',
          filter: `id=eq.${id}`,
        },
        (payload) => {
          const next = payload.new as {
            status?: VoucherStatus;
            redeemed_at?: string | null;
            commission_recorded_eur?: number;
          };
          setVoucher((prev) =>
            prev
              ? {
                  ...prev,
                  status: next.status ?? prev.status,
                  redeemedAt: next.redeemed_at ?? prev.redeemedAt,
                  commissionRecordedEur: Number(
                    next.commission_recorded_eur ?? prev.commissionRecordedEur
                  ),
                }
              : prev
          );
          if (next.status === 'redeemed') {
            setJustRedeemed(true);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [id, user?.id]);

  if (authLoading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={COLORS.lime} />
        </View>
      </SafeAreaView>
    );
  }

  if (passwordRecoveryMode) {
    return <Redirect href="/(auth)/reset-password" />;
  }

  if (!user || !token) {
    return <Redirect href="/(auth)/welcome" />;
  }

  if (!user.onboardingCompleted) {
    return <Redirect href="/(auth)/onboarding" />;
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 520, alignSelf: 'center', width: '100%' }}>
        <Pressable
          onPress={() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/(tabs)/rewards');
            }
          }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
        >
          <Ionicons name="arrow-back" size={22} color={COLORS.dark} />
          <Text style={{ fontSize: 15, fontWeight: '800', color: COLORS.dark }}>
            {isDe ? 'Zurück zu Prämien' : 'Back to Rewards'}
          </Text>
        </Pressable>

        {justRedeemed && (
          <View style={{ backgroundColor: COLORS.lime, padding: 14, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Ionicons name="checkmark-circle" size={24} color={COLORS.dark} />
            <Text style={{ flex: 1, fontSize: 14, fontWeight: '900', color: COLORS.dark }}>
              {isDe
                ? 'Gutschein an der Kasse geprüft & eingelöst!'
                : 'Voucher validated & redeemed at partner checkout!'}
            </Text>
          </View>
        )}

        {errorMsg && (
          <View style={{ backgroundColor: '#FEE2E2', padding: 12, borderRadius: 14 }}>
            <Text style={{ color: '#B91C1C', fontWeight: '700', fontSize: 13 }}>{errorMsg}</Text>
          </View>
        )}

        {loading ? (
          <ActivityIndicator size="large" color={COLORS.dark} />
        ) : voucher ? (
          <>
            <QRVoucherCard voucher={voucher} />
            <View style={{ backgroundColor: '#EDF1E9', padding: 14, borderRadius: 16, gap: 6 }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.dark }}>
                {isDe ? 'Live-Kassen-Synchronisierung aktiv' : 'Live checkout sync enabled'}
              </Text>
              <Text style={{ fontSize: 12, color: COLORS.textSecondary, lineHeight: 18 }}>
                {isDe
                  ? `Zeige diesen QR-Code im Markt an der Kasse vor. Sobald Code ${voucher.code} im Partner-Portal gescannt wird, aktualisiert sich dieser Bildschirm automatisch in Echtzeit.`
                  : `Show this QR code at the supermarket or drugstore till. Once scanned in the getit! Partner Portal using code ${voucher.code}, this screen updates automatically in real time.`}
              </Text>
            </View>
          </>
        ) : !errorMsg ? (
          <Text style={{ fontSize: 15, color: COLORS.danger, fontWeight: '700' }}>
            {isDe ? 'Gutschein nicht gefunden.' : 'Voucher not found.'}
          </Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
