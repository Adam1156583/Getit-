import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Voucher, VoucherStatus } from '@getit/shared';
import { QRVoucherCard } from '../../src/components/QRVoucherCard';
import { useAuth } from '../../src/context/AuthContext';
import { supabase } from '../../src/lib/supabase';
import { api } from '../../src/services/api';
import { COLORS } from '../../src/theme/tokens';

export default function VoucherDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();

  const [voucher, setVoucher] = useState<Voucher | null>(null);
  const [loading, setLoading] = useState(true);
  const [justRedeemed, setJustRedeemed] = useState(false);

  const loadVoucher = useCallback(async () => {
    if (!user) return;
    const res = await api.getMyVouchers(user.id);
    const found = res.vouchers.find((v) => v.id === id) ?? null;
    setVoucher(found);
  }, [user, id]);

  useEffect(() => {
    loadVoucher().finally(() => setLoading(false));
  }, [loadVoucher]);

  useEffect(() => {
    if (!id) return;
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
  }, [id]);

  if (!user) {
    return <Redirect href="/(auth)/welcome" />;
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 520, alignSelf: 'center', width: '100%' }}>
        <Pressable
          onPress={() => router.back()}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
        >
          <Ionicons name="arrow-back" size={22} color={COLORS.dark} />
          <Text style={{ fontSize: 15, fontWeight: '800', color: COLORS.dark }}>Back to Rewards</Text>
        </Pressable>

        {justRedeemed && (
          <View style={{ backgroundColor: COLORS.lime, padding: 14, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Ionicons name="checkmark-circle" size={24} color={COLORS.dark} />
            <Text style={{ flex: 1, fontSize: 14, fontWeight: '900', color: COLORS.dark }}>
              Voucher validated & redeemed at partner checkout!
            </Text>
          </View>
        )}

        {loading ? (
          <ActivityIndicator size="large" color={COLORS.dark} />
        ) : voucher ? (
          <>
            <QRVoucherCard voucher={voucher} />
            <View style={{ backgroundColor: '#EDF1E9', padding: 14, borderRadius: 16, gap: 6 }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.dark }}>
                Live checkout sync enabled
              </Text>
              <Text style={{ fontSize: 12, color: COLORS.textSecondary, lineHeight: 18 }}>
                Show this QR code at the supermarket or drugstore till. Once scanned in the getit! Partner Portal using code {voucher.code}, this screen updates automatically in real time.
              </Text>
            </View>
          </>
        ) : (
          <Text style={{ fontSize: 15, color: COLORS.danger, fontWeight: '700' }}>
            Voucher not found.
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
