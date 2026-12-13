import { Language } from './types';

export const LEGAL_POLICY_VERSION = '2026-12-v1';

export interface LegalSection {
  title: string;
  body: string;
}

export interface LegalDocumentBundle {
  impressum: LegalSection[];
  privacy: LegalSection[];
  terms: LegalSection[];
  withdrawal: LegalSection[];
  b2b: LegalSection[];
}

export const LEGAL_DOCUMENTS: Record<Language, LegalDocumentBundle> = {
  en: {
    impressum: [
      {
        title: 'Information pursuant to § 5 DDG (German Digital Services Act)',
        body: 'getit! UG (haftungsbeschränkt) i.G. (in formation)\n[Musterstraße 1, 80331 Munich, Germany — replace with registered street address before public launch]\nRepresented by Managing Director: [Full Name of Managing Director]',
      },
      {
        title: 'Contact (§ 5 Abs. 1 Nr. 2 DDG)',
        body: 'Email: hello@getit.de\nPhone / Rapid Electronic Contact: [+49 (0) 89 0000000 — replace before launch]\nData Protection Officer (DPO): privacy@getit.de',
      },
      {
        title: 'Commercial Register & VAT ID',
        body: 'Register Court: Amtsgericht München, HRB [pending registration]\nVAT ID pursuant to § 27a UStG: DE [pending assignment]\nEditorial responsibility pursuant to § 18 Abs. 2 MStV: [Managing Director, Registered Address Munich]',
      },
      {
        title: 'Consumer Dispute Resolution (§ 36 VSBG)',
        body: 'We are neither willing nor obliged to participate in dispute resolution proceedings before a consumer arbitration board (Verbraucherschlichtungsstelle).',
      },
    ],
    privacy: [
      {
        title: '1. Controller & EU-Only Hosting (Art. 13 GDPR)',
        body: 'Controller: getit! UG (haftungsbeschränkt) i.G., Munich, Germany (privacy@getit.de). All personal account, habit, and voucher data are processed exclusively within the European Union on Supabase EU West (eu-west-1, Ireland) under an Art. 28 GDPR Data Processing Agreement (DPA).',
      },
      {
        title: '2. Purposes & Legal Bases (Art. 6 & Art. 9(2)(a) GDPR)',
        body: '• Account, points ledger & voucher redemption: Art. 6(1)(b) GDPR (performance of contract).\n• Wellness & fitness metrics (steps, nutrition check-ins, sleep duration, screen-time summaries): processed ONLY with your explicit, separate consent pursuant to Art. 6(1)(a) and Art. 9(2)(a) GDPR. You may withdraw consent per pillar or completely at any time in Profile (Art. 7(3) GDPR) with future effect.\n• Security, fraud prevention & abuse logging: Art. 6(1)(f) GDPR (legitimate interest).',
      },
      {
        title: '3. Minimum Age 16+ (Art. 8 GDPR)',
        body: 'In accordance with Art. 8 GDPR as applied in Germany, registration and digital consent require a minimum age of 16 years. Date of birth is validated both client-side and server-side before account creation.',
      },
      {
        title: '4. Cookies & Local Storage (§ 25 TDDDG)',
        body: 'getit! uses strictly necessary browser local storage / encrypted device SecureStore exclusively to maintain your authenticated session and language preference (§ 25 Abs. 2 Nr. 2 TDDDG). We do NOT deploy third-party advertising cookies or cross-app tracking SDKs without prior explicit opt-in consent.',
      },
      {
        title: '5. Sub-Processors & Recipients (Art. 28 GDPR)',
        body: '• Database & Authentication: Supabase Inc. (EU West region eu-west-1, Ireland).\n• Transactional Waitlist Double Opt-In Emails: Resend (processing email & § 7 UWG confirmation link solely upon waitlist signup, under DPA & EU Standard Contractual Clauses).\n• Web Hosting: Vercel / GitHub Pages EU edge delivery.\n• Optional Premium Subscriptions: Apple App Store, Google Play, and RevenueCat (only if you subscribe to Premium).\nNo personal health or habit data are ever sold to third parties or shared with employers/schools on an individual level.',
      },
      {
        title: '6. Retention & Deletion (Art. 17 GDPR)',
        body: 'Personal data are retained only while your account is active. Executing "Delete Account" in Profile triggers immediate cascading erasure of your authentication record, profile, habit logs, ledger, RSVPs, challenge participations, and vouchers (Art. 17 GDPR). Commercial partner invoice records are retained solely where mandated by German commercial/tax law (§ 257 HGB, § 147 AO).',
      },
      {
        title: '7. Waitlist & Double Opt-In (§ 7 UWG)',
        body: 'Waitlist emails are processed strictly on the basis of your explicit opt-in consent (Art. 6(1)(a) GDPR) for beta launch notifications. Launch emails follow German Double Opt-In (§ 7 UWG) confirmation and include a one-click unsubscribe mechanism at any time.',
      },
      {
        title: '8. Your Rights & Supervisory Authority (Art. 15–21 & Art. 77 GDPR)',
        body: 'You have the right to access (Art. 15), rectification (Art. 16 — editable directly in Profile), erasure (Art. 17), restriction (Art. 18), JSON data portability (Art. 20 — downloadable in Profile), objection (Art. 21), and withdrawal of consent (Art. 7(3)). You also have the right to lodge a complaint with the competent supervisory authority: Bavarian Data Protection Authority (BayLDA — Bayerisches Landesamt für Datenschutzaufsicht, Promenade 18, 91522 Ansbach, Germany).',
      },
    ],
    terms: [
      {
        title: '1. Wellness App — Not a Medical Device (EU MDR 2017/745 & HWG)',
        body: 'getit! is a general lifestyle and habit-motivation application. It is NOT a medical device within the meaning of Regulation (EU) 2017/745 (MDR) and does not provide medical advice, diagnosis, prevention, or treatment of disease. getit! intentionally excludes calorie counting and restrictive dieting to promote healthy everyday habits.',
      },
      {
        title: '2. Closed-Loop Loyalty Points (ZAG Exemption)',
        body: 'Points earned in getit! are non-transferable promotional loyalty units with no monetary or cash value. They cannot be redeemed for cash or transferred between accounts and are exclusively redeemable for participating partner discounts or charitable pledges inside getit! (closed-network exemption pursuant to § 2 Abs. 1 Nr. 10 ZAG).',
      },
      {
        title: '3. Charitable Point Redemptions (Tax Notice)',
        body: 'Choosing a charity reward instructs getit! UG to make a corporate donation pledge to the stated non-profit organization. Individual users do not acquire a personal tax-deductible donation receipt (Spendenquittung).',
      },
      {
        title: '4. Freemium, Premium Pricing (PAngV) & Minors 16–17 (BGB §§ 106–110)',
        body: 'Core habit tracking, running clubs, and rewards remain permanently free for users aged 16+. Optional Premium plans (€2.99/month or €24.99/year, all prices incl. statutory VAT / inkl. MwSt.) remove in-app ads and grant 3 monthly streak freezes. Minors aged 16–17 require prior consent of their legal guardians (Erziehungsberechtigte, §§ 107, 110 BGB) before purchasing a paid Premium subscription. Subscriptions can be cancelled anytime via the Cancel Subscription button in Profile (§ 312k BGB) or via Apple App Store / Google Play.',
      },
      {
        title: '5. Sponsored Content & Advertising (§ 5a UWG, § 6 DDG)',
        body: 'In-app advertisements on the Free tier and partner-sponsored challenges are transparently labeled as "Ad / Werbung" or "Sponsored / Gesponsert".',
      },
    ],
    withdrawal: [
      {
        title: 'Right of Withdrawal for Paid Subscriptions (§ 355 BGB)',
        body: 'Consumers have the right to withdraw from a paid Premium subscription contract within 14 days without giving any reason. The withdrawal period is 14 days from the day of contract conclusion. To exercise your right of withdrawal, notify getit! UG (hello@getit.de) by an unambiguous statement or use the cancellation option in Profile (§ 312k BGB). For subscriptions billed through Apple App Store or Google Play, statutory refund handling additionally follows the respective store terms.',
      },
    ],
    b2b: [
      {
        title: 'Partner & B2B Portal Terms (Art. 28 GDPR / AVV)',
        body: 'Retail partners and B2B sponsors (schools, universities, employers) act as independent commercial entities. Partners receive only voucher validation/redemption status and aggregated commission reports — never individual student health or habit metrics. B2B school (€1.00/user/mo net) and employer (€2.00/user/mo net) institutional licenses require a separate Data Processing Agreement (AVV pursuant to Art. 28 GDPR) prior to rollout.',
      },
    ],
  },
  de: {
    impressum: [
      {
        title: 'Angaben gemäß § 5 DDG (Digitale-Dienste-Gesetz)',
        body: 'getit! UG (haftungsbeschränkt) i.G.\n[Musterstraße 1, 80331 München, Deutschland — vor öffentlichem Launch durch ladungsfähige Anschrift ersetzen]\nVertreten durch die Geschäftsführung: [Vor- und Nachname des Geschäftsführers]',
      },
      {
        title: 'Kontakt (§ 5 Abs. 1 Nr. 2 DDG)',
        body: 'E-Mail: hello@getit.de\nTelefon / Schnelle elektronische Kontaktaufnahme: [+49 (0) 89 0000000 — vor Launch ergänzen]\nDatenschutzbeauftragter (DSB): privacy@getit.de',
      },
      {
        title: 'Handelsregister & Umsatzsteuer-ID',
        body: 'Registergericht: Amtsgericht München, HRB [Eintragung ausstehend]\nUmsatzsteuer-Identifikationsnummer gemäß § 27a UStG: DE [wird nachgetragen]\nVerantwortlich für den Inhalt nach § 18 Abs. 2 MStV: [Geschäftsführung, Anschrift München]',
      },
      {
        title: 'Verbraucherstreitbeilegung (§ 36 VSBG)',
        body: 'Wir sind nicht bereit oder verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.',
      },
    ],
    privacy: [
      {
        title: '1. Verantwortlicher & EU-Hosting (Art. 13 DSGVO)',
        body: 'Verantwortlicher: getit! UG (haftungsbeschränkt) i.G., München, Deutschland (privacy@getit.de). Sämtliche Konto-, Gewohnheits- und Gutscheindaten werden ausschließlich innerhalb der Europäischen Union auf Servern von Supabase EU West (eu-west-1, Irland) auf Basis eines Auftragsverarbeitungsvertrags (AVV gemäß Art. 28 DSGVO) verarbeitet.',
      },
      {
        title: '2. Zwecke & Rechtsgrundlagen (Art. 6 & Art. 9 Abs. 2 lit. a DSGVO)',
        body: '• Konto, Punkteverlauf & Gutscheineinlösung: Art. 6 Abs. 1 lit. b DSGVO (Vertragserfüllung).\n• Wellness- und Fitnessdaten (Schritte, Frische-Check-ins, Schlafdauer, Bildschirmzeit-Zusammenfassungen): Verarbeitung ausschließlich auf Grundlage deiner ausdrücklichen, gesonderten Einwilligung nach Art. 6 Abs. 1 lit. a und Art. 9 Abs. 2 lit. a DSGVO (Art. 9(2)(a)). Du kannst deine Einwilligung jederzeit pro Bereich oder vollständig im Profil mit Wirkung für die Zukunft widerrufen (Art. 7 Abs. 3 DSGVO).\n• IT-Sicherheit & Missbrauchsprävention: Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse).',
      },
      {
        title: '3. Mindestalter ab 16 Jahren (Art. 8 DSGVO)',
        body: 'Gemäß Art. 8 DSGVO beträgt das Mindestalter für die selbstständige Einwilligung in Deutschland 16 Jahre. Das Geburtsdatum wird bei der Registrierung sowohl im Client als auch serverseitig in der Datenbank verbindlich geprüft.',
      },
      {
        title: '4. Cookies & Lokaler Speicher (§ 25 TDDDG)',
        body: 'getit! nutzt ausschließlich technisch unbedingt erforderlichen lokalen Speicher bzw. verschlüsselten Gerätespeicher (SecureStore) zur Aufrechterhaltung deiner Sitzung und Sprachauswahl (§ 25 Abs. 2 Nr. 2 TDDDG). Es werden keine Drittanbieter-Tracking-Cookies ohne vorherige ausdrückliche Einwilligung eingesetzt.',
      },
      {
        title: '5. Auftragsverarbeiter & Empfänger (Art. 28 DSGVO)',
        body: '• Datenbank & Authentifizierung: Supabase Inc. (EU West, eu-west-1, Irland).\n• Transaktionale Wartelisten-DOI-E-Mails: Resend (Verarbeitung von E-Mail-Adresse & § 7 UWG Bestätigungslink ausschließlich bei Wartelisten-Eintragung auf Basis von AVV & EU-Standardvertragsklauseln).\n• Web-Hosting: Vercel / GitHub Pages EU-Auslieferung.\n• Optionale Premium-Abos: Apple App Store, Google Play sowie RevenueCat (nur bei Buchung eines Premium-Tarifs).\nEs erfolgt kein Verkauf von Gesundheits- oder Gewohnheitsdaten und keine personenbezogene Weitergabe an Schulen oder Arbeitgeber.',
      },
      {
        title: '6. Speicherdauer & Löschung (Art. 17 DSGVO)',
        body: 'Personenbezogene Daten werden nur für die Dauer der aktiven Kontonutzung gespeichert. Über „Konto löschen“ im Profil werden Authentifizierung, Profil, Gewohnheitsdaten, Punkteverlauf, Event-Zusagen, Challenge-Teilnahmen und Gutscheine unverzüglich und kaskadierend gelöscht (Art. 17 DSGVO). Handels- und steuerrechtliche Partner-Abrechnungsdaten unterliegen den gesetzlichen Aufbewahrungsfristen (§ 257 HGB, § 147 AO).',
      },
      {
        title: '7. Warteliste & Double Opt-In (§ 7 UWG)',
        body: 'E-Mail-Adressen der Warteliste werden ausschließlich auf Basis deiner ausdrücklichen Einwilligung (Art. 6 Abs. 1 lit. a DSGVO) zum Versand von Beta-Start-Infos verarbeitet. Der E-Mail-Versand erfolgt nach Double-Opt-In (§ 7 UWG) und kann jederzeit mit einem Klick abbestellt werden.',
      },
      {
        title: '8. Deine Rechte & Aufsichtsbehörde (Art. 15–21 & Art. 77 DSGVO)',
        body: 'Du hast das Recht auf Auskunft (Art. 15), Berichtigung (Art. 16 — direkt im Profil änderbar), Löschung (Art. 17), Einschränkung (Art. 18), Datenübertragbarkeit als JSON-Export (Art. 20 — im Profil verfügbar), Widerspruch (Art. 21) sowie jederzeitigen Widerruf deiner Einwilligung (Art. 7 Abs. 3). Zudem besteht ein Beschwerderecht bei der zuständigen Aufsichtsbehörde: Bayerisches Landesamt für Datenschutzaufsicht (BayLDA), Promenade 18, 91522 Ansbach.',
      },
    ],
    terms: [
      {
        title: '1. Lifestyle-App — Kein Medizinprodukt (EU MDR 2017/745 & HWG)',
        body: 'getit! ist eine allgemeine Lifestyle- und Motivations-App. Sie ist KEIN Medizinprodukt im Sinne der Verordnung (EU) 2017/745 (MDR) und bietet weder medizinische Beratung noch Diagnose, Prävention oder Behandlung von Krankheiten. Zum Schutz vor ungesundem Essverhalten verzichtet getit! bewusst auf Kalorienzählen.',
      },
      {
        title: '2. Geschlossenes Treuepunktesystem (ZAG-Ausnahme)',
        body: 'Gesammelte Punkte sind nicht übertragbare Treuepunkte ohne Geld- oder Auszahlungswert. Sie können nicht in Bargeld ausgezahlt werden und sind ausschließlich im geschlossenen Partnernetzwerk von getit! für Rabattgutscheine oder Spenden einlösbar (§ 2 Abs. 1 Nr. 10 ZAG).',
      },
      {
        title: '3. Punkte-Spenden (Steuerlicher Hinweis)',
        body: 'Bei Auswahl einer Spenden-Prämie löst getit! UG eine Unternehmensspende zugunsten der genannten gemeinnützigen Organisation aus. Ein individueller Anspruch auf eine persönliche Zuwendungsbestätigung (Spendenquittung) besteht nicht.',
      },
      {
        title: '4. Kostenlos & Premium-Preise (PAngV), Minderjährige 16–17 (BGB §§ 106–110)',
        body: 'Die Basis-App bleibt ab 16 Jahren dauerhaft kostenlos. Optionale Premium-Abos (2,99 €/Monat oder 24,99 €/Jahr, alle Preise inkl. MwSt.) schalten Werbefreiheit und 3 monatliche Streak-Freezes frei. Jugendliche zwischen 16 und 17 Jahren benötigen für kostenpflichtige Premium-Abos die Einwilligung ihrer Erziehungsberechtigten (§§ 107, 110 BGB). Eine Kündigung ist jederzeit über die Schaltfläche „Abo hier kündigen“ im Profil (§ 312k BGB) bzw. über Apple App Store / Google Play möglich.',
      },
      {
        title: '5. Werbekennzeichnung (§ 5a UWG, § 6 DDG)',
        body: 'Werbeanzeigen in der kostenlosen Version sowie gesponserte Partner-Challenges werden klar als „Werbung“ bzw. „Anzeige / Gesponsert“ gekennzeichnet.',
      },
    ],
    withdrawal: [
      {
        title: 'Widerrufsbelehrung für kostenpflichtige Abos (§ 355 BGB)',
        body: 'Verbraucher haben das Recht, einen kostenpflichtigen Premium-Abonnementvertrag binnen 14 Tagen ohne Angabe von Gründen zu widerrufen. Die Widerrufsfrist beträgt 14 Tage ab dem Tag des Vertragsschlusses. Zur Ausübung des Widerrufsrechts genügt eine eindeutige Erklärung an getit! UG (hello@getit.de) oder die Kündigung im Profil (§ 312k BGB). Bei Abonnements über Apple App Store oder Google Play gelten ergänzend die jeweiligen Erstattungsbedingungen der Stores.',
      },
    ],
    b2b: [
      {
        title: 'Partner- & B2B-Hinweise (Art. 28 DSGVO / AVV)',
        body: 'Handelspartner und B2B-Sponsoren (Schulen, Hochschulen, Arbeitgeber) handeln als eigenständige Unternehmen. Partner erhalten ausschließlich Gutschein-Prüfdaten und aggregierte Provisionsabrechnungen — niemals personenbezogene Gesundheits- oder Gewohnheitsdaten einzelner Nutzer. Für B2B-Schul- (1,00 €/Nutzer/Monat netto) und Firmenlizenzen (2,00 €/Nutzer/Monat netto) wird vor dem Rollout ein gesonderter Auftragsverarbeitungsvertrag (AVV nach Art. 28 DSGVO) geschlossen.',
      },
    ],
  },
};
