import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LEGAL_DOCUMENTS, LEGAL_POLICY_VERSION } from '@getit/shared';
import { BrandLogo } from '../src/components/BrandLogo';
import { Card } from '../src/components/Card';
import { LimeBadge } from '../src/components/LimeBadge';
import { useAuth } from '../src/context/AuthContext';
import { useLanguage } from '../src/context/LanguageContext';
import { COLORS } from '../src/theme/tokens';

export default function LegalScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { lang, toggleLang } = useLanguage();
  const isDe = lang === 'de';
  const docs = LEGAL_DOCUMENTS[lang];

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(
        user ? (user.onboardingCompleted ? '/(tabs)/profile' : '/(auth)/onboarding') : '/(auth)/welcome'
      );
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView
        contentContainerStyle={{
          padding: 20,
          gap: 16,
          maxWidth: 680,
          alignSelf: 'center',
          width: '100%',
        }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Pressable
            onPress={handleGoBack}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            <Ionicons name="arrow-back" size={20} color={COLORS.dark} />
            <Text style={{ fontWeight: '800', color: COLORS.dark }}>{isDe ? 'Zurück' : 'Back'}</Text>
          </Pressable>
          <Pressable
            onPress={toggleLang}
            style={{ backgroundColor: COLORS.dark, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 }}
          >
            <Text style={{ color: COLORS.lime, fontWeight: '700', fontSize: 12 }}>
              {lang.toUpperCase()}
            </Text>
          </Pressable>
        </View>

        <BrandLogo size="md" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <LimeBadge label="EU-GDPR • DSGVO • § 5 DDG • 16+" />
          <LimeBadge label={`Policy ${LEGAL_POLICY_VERSION}`} variant="dark" />
        </View>

        {/* Impressum */}
        <Card style={{ gap: 10 }}>
          <Text style={{ fontSize: 19, fontWeight: '900', color: COLORS.dark }}>Impressum</Text>
          {docs.impressum.map((sec) => (
            <View key={sec.title} style={{ gap: 4 }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.dark }}>{sec.title}</Text>
              <Text style={{ fontSize: 12, color: COLORS.textSecondary, lineHeight: 19 }}>
                {sec.body}
              </Text>
            </View>
          ))}
        </Card>

        {/* Privacy Policy */}
        <Card style={{ gap: 10 }}>
          <Text style={{ fontSize: 19, fontWeight: '900', color: COLORS.dark }}>
            {isDe ? 'Datenschutzerklärung (DSGVO & TDDDG)' : 'Privacy Policy (EU GDPR & TDDDG)'}
          </Text>
          {docs.privacy.map((sec) => (
            <View key={sec.title} style={{ gap: 4 }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.dark }}>{sec.title}</Text>
              <Text style={{ fontSize: 12, color: COLORS.textSecondary, lineHeight: 19 }}>
                {sec.body}
              </Text>
            </View>
          ))}
        </Card>

        {/* Terms of Use & Non-Medical Wellness Disclaimer */}
        <Card style={{ gap: 10 }}>
          <Text style={{ fontSize: 19, fontWeight: '900', color: COLORS.dark }}>
            {isDe ? 'Nutzungsbedingungen (AGB) & Hinweise' : 'Terms of Use & Disclaimers'}
          </Text>
          {docs.terms.map((sec) => (
            <View key={sec.title} style={{ gap: 4 }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.dark }}>{sec.title}</Text>
              <Text style={{ fontSize: 12, color: COLORS.textSecondary, lineHeight: 19 }}>
                {sec.body}
              </Text>
            </View>
          ))}
        </Card>

        {/* 14-Day Right of Withdrawal (§ 355 BGB) */}
        <Card style={{ gap: 10 }}>
          <Text style={{ fontSize: 19, fontWeight: '900', color: COLORS.dark }}>
            {isDe ? 'Widerrufsbelehrung (§ 355 BGB)' : 'Right of Withdrawal (§ 355 BGB)'}
          </Text>
          {docs.withdrawal.map((sec) => (
            <View key={sec.title} style={{ gap: 4 }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.dark }}>{sec.title}</Text>
              <Text style={{ fontSize: 12, color: COLORS.textSecondary, lineHeight: 19 }}>
                {sec.body}
              </Text>
            </View>
          ))}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
