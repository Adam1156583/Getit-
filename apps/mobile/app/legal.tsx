import React from 'react';
import { Pressable, ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BrandLogo } from '../src/components/BrandLogo';
import { Card } from '../src/components/Card';
import { LimeBadge } from '../src/components/LimeBadge';
import { useLanguage } from '../src/context/LanguageContext';
import { COLORS } from '../src/theme/tokens';

export default function LegalScreen() {
  const router = useRouter();
  const { lang } = useLanguage();
  const isDe = lang === 'de';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 640, alignSelf: 'center', width: '100%' }}>
        <Pressable onPress={() => router.back()} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="arrow-back" size={20} color={COLORS.dark} />
          <Text style={{ fontWeight: '800', color: COLORS.dark }}>{isDe ? 'Zurück' : 'Back'}</Text>
        </Pressable>

        <BrandLogo size="md" />
        <LimeBadge label="EU-GDPR • DSGVO • 16+" />

        <Card style={{ gap: 8 }}>
          <Text style={{ fontSize: 18, fontWeight: '900', color: COLORS.dark }}>
            {isDe ? 'Datenschutzerklärung (DSGVO)' : 'Privacy Policy (EU GDPR)'}
          </Text>
          <Text style={{ fontSize: 13, color: COLORS.textSecondary, lineHeight: 20 }}>
            {isDe
              ? 'Alle personenbezogenen Daten und Gewohnheitsdaten werden ausschließlich in der Europäischen Union (Supabase EU West, eu-west-1) gespeichert. Gemäß Art. 8 DSGVO ist die Nutzung erst ab 16 Jahren gestattet. Du kannst deine Daten jederzeit im Profil als JSON exportieren (Art. 15 & 20 DSGVO) oder dein Konto vollständig löschen (Art. 17 DSGVO).'
              : 'All personal and habit data are stored exclusively inside the European Union (Supabase EU West, eu-west-1). Per EU GDPR Art. 8, registration requires a minimum age of 16. You may export all your data in JSON format (Art. 15 & 20) or permanently erase your account (Art. 17) anytime inside Profile.'}
          </Text>
        </Card>

        <Card style={{ gap: 8 }}>
          <Text style={{ fontSize: 18, fontWeight: '900', color: COLORS.dark }}>Impressum</Text>
          <Text style={{ fontSize: 13, color: COLORS.textSecondary, lineHeight: 20 }}>
            getit! UG (haftungsbeschränkt) i.G. • München, Deutschland{'\n'}
            Kontakt: hello@getit.de • Datenschutzbeauftragter (DSB): privacy@getit.de
          </Text>
        </Card>

        <Card style={{ gap: 8 }}>
          <Text style={{ fontSize: 18, fontWeight: '900', color: COLORS.dark }}>
            {isDe ? 'Nutzungsbedingungen' : 'Terms of Use'}
          </Text>
          <Text style={{ fontSize: 13, color: COLORS.textSecondary, lineHeight: 20 }}>
            {isDe
              ? 'Die Basis-App ist für Nutzer ab 16 Jahren dauerhaft kostenlos. Punkte sind nicht gegen Bargeld einlösbar und gelten ausschließlich für digitale Partner-Gutscheine oder Spenden im Marktplatz.'
              : 'The core getit! app is permanently free for users 16+. Points have no cash value and may only be exchanged for participating partner vouchers or charitable donations.'}
          </Text>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
