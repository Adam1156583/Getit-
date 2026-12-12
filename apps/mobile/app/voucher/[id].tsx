import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Voucher } from '@getit/shared';
import { Button } from '../../src/components/Button';
import { QRVoucherCard } from '../../src/components/QRVoucherCard';
import { useAuth } from '../../src/context/AuthContext';
import { api } from '../../src/services/api';
import { COLORS } from '../../src/theme/tokens';

export default function VoucherDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { token, user } = useAuth();

  const [voucher, setVoucher] = useState<Voucher | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    api
      .getMyVouchers(token)
      .then((res) => {
        const found = res.vouchers.find((v) => v.id === id) ?? null;
        setVoucher(found);
      })
      .finally(() => setLoading(false));
  }, [token, id]);

  if (!user || !token) {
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

        {loading ? (
          <ActivityIndicator size="large" color={COLORS.dark} />
        ) : voucher ? (
          <>
            <QRVoucherCard voucher={voucher} />
            <View style={{ backgroundColor: '#EDF1E9', padding: 14, borderRadius: 16, gap: 6 }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.dark }}>
                How to redeem at partner checkout
              </Text>
              <Text style={{ fontSize: 12, color: COLORS.textSecondary, lineHeight: 18 }}>
                Show this QR code at the supermarket or drugstore till, or test validation live in the Partner tab using code {voucher.code}.
              </Text>
            </View>
            <Button
              title="Test in Partner Validator →"
              onPress={() => router.push('/(tabs)/partner')}
              variant="dark"
            />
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
