import React, { useState } from 'react';
import { Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ALL_PILLARS, HealthPermissions, PILLAR_LABELS, isAtLeast16 } from '@getit/shared';
import { BrandLogo } from '../../src/components/BrandLogo';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { LimeBadge } from '../../src/components/LimeBadge';
import { useAuth } from '../../src/context/AuthContext';
import { useLanguage } from '../../src/context/LanguageContext';
import { COLORS } from '../../src/theme/tokens';

export default function RegisterScreen() {
  const router = useRouter();
  const { register } = useAuth();
  const { lang, t } = useLanguage();

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('2007-06-15');
  const [gdprConsent, setGdprConsent] = useState(false);
  const [permissions, setPermissions] = useState<HealthPermissions>({
    movement: true,
    nutrition: true,
    sleep: true,
    screen_time: true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dobValid16Plus = isAtLeast16(dateOfBirth);

  const handleSubmit = async () => {
    setError(null);
    if (!dobValid16Plus) {
      setError(t('ageGateError'));
      return;
    }
    if (!gdprConsent) {
      setError('Please accept the EU GDPR data processing consent.');
      return;
    }
    if (!email.trim() || password.length < 6) {
      setError('Please enter a valid email and a password of at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      const result = await register({
        email: email.trim(),
        password,
        displayName: displayName.trim() || 'getit! Member',
        dateOfBirth: dateOfBirth.trim(),
        gdprConsentAccepted: gdprConsent,
        healthPermissions: permissions,
      });
      if (result.needsEmailConfirmation) {
        router.replace({ pathname: '/(auth)/verify-email', params: { email: email.trim() } });
      } else {
        router.replace('/(auth)/onboarding');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Registration failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 520, alignSelf: 'center', width: '100%' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable onPress={() => router.back()} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="arrow-back" size={20} color={COLORS.dark} />
            <Text style={{ fontWeight: '700', color: COLORS.dark }}>Back</Text>
          </Pressable>
          <BrandLogo size="sm" />
        </View>

        <Text style={{ fontSize: 24, fontWeight: '900', color: COLORS.dark }}>{t('createAccount')}</Text>

        <Card style={{ gap: 12 }}>
          <Text style={labelStyle}>{t('displayName')}</Text>
          <TextInput
            value={displayName}
            onChangeText={setDisplayName}
            placeholder="e.g. Max Mustermann"
            style={inputStyle}
          />

          <Text style={labelStyle}>{t('email')}</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="max@uni-muenchen.de"
            autoCapitalize="none"
            keyboardType="email-address"
            style={inputStyle}
          />

          <Text style={labelStyle}>{t('password')}</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Min. 6 characters"
            secureTextEntry
            style={inputStyle}
          />
        </Card>

        <Card style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: COLORS.dark }}>{t('ageGateTitle')}</Text>
            <LimeBadge label={dobValid16Plus ? '16+ OK' : '< 16'} variant={dobValid16Plus ? 'lime' : 'dark'} />
          </View>
          <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>{t('ageGateHint')}</Text>
          <Text style={labelStyle}>{t('dateOfBirth')}</Text>
          <TextInput
            value={dateOfBirth}
            onChangeText={setDateOfBirth}
            placeholder="YYYY-MM-DD"
            style={inputStyle}
          />
          {!dobValid16Plus && (
            <Text style={{ fontSize: 12, color: COLORS.danger, fontWeight: '700' }}>
              {t('ageGateError')}
            </Text>
          )}
        </Card>

        <Card style={{ gap: 10 }}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: COLORS.dark }}>
            {t('healthPermissionsTitle')}
          </Text>
          {ALL_PILLARS.map((p) => (
            <View
              key={p}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 }}
            >
              <Text style={{ fontSize: 14, fontWeight: '600', color: COLORS.dark }}>
                {PILLAR_LABELS[lang][p].title}
              </Text>
              <Switch
                value={permissions[p]}
                onValueChange={(val) => setPermissions((prev) => ({ ...prev, [p]: val }))}
                trackColor={{ false: '#D1D5DB', true: COLORS.lime }}
                thumbColor={COLORS.dark}
              />
            </View>
          ))}

          <Pressable
            onPress={() => setGdprConsent((v) => !v)}
            style={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: 10,
              marginTop: 8,
              backgroundColor: gdprConsent ? '#EEF8DC' : '#F6F7F4',
              padding: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: gdprConsent ? COLORS.lime : COLORS.border,
            }}
          >
            <Ionicons
              name={gdprConsent ? 'checkbox' : 'square-outline'}
              size={22}
              color={COLORS.dark}
            />
            <Text style={{ flex: 1, fontSize: 12, color: COLORS.dark, lineHeight: 18 }}>
              {t('gdprConsentLabel')}
            </Text>
          </Pressable>
        </Card>

        {error && (
          <View style={{ backgroundColor: '#FEE2E2', padding: 12, borderRadius: 14 }}>
            <Text style={{ color: COLORS.danger, fontSize: 13, fontWeight: '700' }}>{error}</Text>
          </View>
        )}

        <Button title={t('createAccount')} onPress={handleSubmit} loading={busy} variant="lime" />

        <Pressable onPress={() => router.push('/legal')} style={{ alignSelf: 'center', paddingVertical: 6 }}>
          <Text style={{ color: COLORS.textSecondary, fontSize: 12, fontWeight: '700', textDecorationLine: 'underline' }}>
            {lang === 'de' ? 'Datenschutzerklärung & Impressum (DSGVO)' : 'Privacy Policy & Impressum (EU GDPR)'}
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const labelStyle = {
  fontSize: 12,
  fontWeight: '700' as const,
  color: '#516056',
};

const inputStyle = {
  backgroundColor: '#F6F7F4',
  borderWidth: 1,
  borderColor: '#E5E9E2',
  borderRadius: 12,
  paddingHorizontal: 14,
  paddingVertical: 11,
  fontSize: 15,
  color: '#111C15',
};
