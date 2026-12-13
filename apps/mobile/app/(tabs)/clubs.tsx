import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ClubEvent, RunningClub, WeeklyBattle, formatBattleTimeRemaining } from '@getit/shared';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { LimeBadge } from '../../src/components/LimeBadge';
import { useAuth } from '../../src/context/AuthContext';
import { useLanguage } from '../../src/context/LanguageContext';
import { api } from '../../src/services/api';
import { COLORS } from '../../src/theme/tokens';

type RunPreset = 'tomorrow' | 'in3days' | 'sunday';

function computePresetDateIso(preset: RunPreset): string {
  const d = new Date();
  if (preset === 'tomorrow') {
    d.setDate(d.getDate() + 1);
    d.setHours(18, 0, 0, 0);
  } else if (preset === 'in3days') {
    d.setDate(d.getDate() + 3);
    d.setHours(18, 0, 0, 0);
  } else {
    const daysUntilSunday = (7 - d.getDay()) % 7 || 7;
    d.setDate(d.getDate() + daysUntilSunday);
    d.setHours(10, 0, 0, 0);
  }
  return d.toISOString();
}

export default function ClubsScreen() {
  const { token, user, setUser } = useAuth();
  const { lang, t } = useLanguage();

  const [clubs, setClubs] = useState<RunningClub[]>([]);
  const [events, setEvents] = useState<ClubEvent[]>([]);
  const [battles, setBattles] = useState<WeeklyBattle[]>([]);
  const [cityFilter, setCityFilter] = useState<string>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [clubName, setClubName] = useState('');
  const [city, setCity] = useState('Munich');
  const [institution, setInstitution] = useState('');
  const [description, setDescription] = useState('');
  const [showCreateEvent, setShowCreateEvent] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [eventLocation, setEventLocation] = useState('');
  const [eventPreset, setEventPreset] = useState<RunPreset>('tomorrow');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user?.id) return;
    const [clubsRes, battlesRes] = await Promise.all([
      api.getClubs(user.id),
      api.getBattles(),
    ]);
    setClubs(clubsRes.clubs);
    setEvents(clubsRes.events);
    setBattles(battlesRes.battles);
    setErrorMsg(null);
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      loadData().catch((err: unknown) => {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load running clubs');
      });
    }, [loadData])
  );

  const uniqueCities = useMemo(
    () => Array.from(new Set(clubs.map((c) => c.city))).sort(),
    [clubs]
  );

  const visibleClubs = useMemo(() => {
    if (cityFilter === 'all') return clubs;
    return clubs.filter((c) => c.city === cityFilter);
  }, [clubs, cityFilter]);

  if (!user || !token) {
    return <Redirect href="/(auth)/welcome" />;
  }
  if (!user.onboardingCompleted) {
    return <Redirect href="/(auth)/onboarding" />;
  }

  const handleRefresh = async () => {
    setRefreshing(true);
    setErrorMsg(null);
    try {
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to refresh clubs');
    } finally {
      setRefreshing(false);
    }
  };

  const handleJoin = async (clubId: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.joinClub(clubId, user.id);
      setUser(res.user);
      setClubs(res.clubs);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to join running club');
    } finally {
      setBusy(false);
    }
  };

  const handleRsvp = async (eventId: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.toggleEventRsvp(eventId);
      setEvents((prev) => prev.map((e) => (e.id === eventId ? res.event : e)));
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update RSVP');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateClub = async () => {
    if (!clubName.trim() || !institution.trim() || !description.trim()) {
      setErrorMsg(
        lang === 'de'
          ? 'Bitte Clubnamen, Hochschule/Schule und Beschreibung ausfüllen.'
          : 'Please fill in club name, university/school, and description.'
      );
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.createClub({
        name: clubName.trim(),
        city: city.trim() || 'Germany',
        institution: institution.trim(),
        description: description.trim(),
      });
      setUser(res.user);
      setShowCreate(false);
      setClubName('');
      setInstitution('');
      setDescription('');
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create running club');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateEvent = async () => {
    if (!user.clubId) {
      setErrorMsg(
        lang === 'de'
          ? 'Bitte tritt zuerst einem Laufclub bei, um einen Lauf zu planen.'
          : 'Please join a running club first to schedule a run.'
      );
      return;
    }
    if (eventTitle.trim().length < 2 || eventLocation.trim().length < 2) {
      setErrorMsg(
        lang === 'de'
          ? 'Bitte Titel und Treffpunkt (mind. 2 Zeichen) angeben.'
          : 'Please enter a run title and meeting location (min. 2 chars).'
      );
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.createClubEvent({
        clubId: user.clubId,
        title: eventTitle.trim(),
        location: eventLocation.trim(),
        dateTime: computePresetDateIso(eventPreset),
      });
      setEventTitle('');
      setEventLocation('');
      setShowCreateEvent(false);
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to schedule run event');
    } finally {
      setBusy(false);
    }
  };

  const activeBattle = battles[0];
  const totalBattleScore = activeBattle
    ? Math.max(1, activeBattle.clubAScore + activeBattle.clubBScore)
    : 1;
  const clubAPct = activeBattle
    ? Math.round((activeBattle.clubAScore / totalBattleScore) * 100)
    : 50;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 640, alignSelf: 'center', width: '100%' }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 24, fontWeight: '900', color: COLORS.dark }}>{t('tabClubs')}</Text>
          <Pressable
            onPress={() => setShowCreate((v) => !v)}
            style={{ backgroundColor: COLORS.dark, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999 }}
          >
            <Text style={{ color: COLORS.lime, fontWeight: '700', fontSize: 12 }}>
              + {t('createClub')}
            </Text>
          </Pressable>
        </View>

        {errorMsg && (
          <View style={{ backgroundColor: '#FEE2E2', padding: 12, borderRadius: 14 }}>
            <Text style={{ color: '#B91C1C', fontWeight: '700', fontSize: 13 }}>{errorMsg}</Text>
          </View>
        )}

        {showCreate && (
          <Card style={{ gap: 10 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: COLORS.dark }}>{t('createClub')}</Text>
            <TextInput value={clubName} onChangeText={setClubName} placeholder="Club Name (e.g. Heidelberg Pacers)" style={inputStyle} />
            <TextInput value={city} onChangeText={setCity} placeholder="City (e.g. Heidelberg)" style={inputStyle} />
            <TextInput value={institution} onChangeText={setInstitution} placeholder="University or School" style={inputStyle} />
            <TextInput value={description} onChangeText={setDescription} placeholder="Short description of runs" style={inputStyle} />
            <Button title={t('createClub')} onPress={handleCreateClub} loading={busy} variant="lime" />
          </Card>
        )}

        {/* Active Weekly Battle */}
        {activeBattle && (
          <Card variant="dark" style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <LimeBadge label={t('weeklyBattle')} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ color: COLORS.sage, fontWeight: '700', fontSize: 11 }}>
                  {formatBattleTimeRemaining(activeBattle.endsAt, lang)}
                </Text>
                <Text style={{ color: COLORS.lime, fontWeight: '800', fontSize: 12 }}>
                  +{activeBattle.rewardPoints} pts pool
                </Text>
              </View>
            </View>
            <Text style={{ color: COLORS.textOnDark, fontSize: 18, fontWeight: '800' }}>
              {activeBattle.weekLabel}
            </Text>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <View>
                <Text style={{ color: COLORS.lime, fontWeight: '800', fontSize: 14 }}>
                  {activeBattle.clubAName}
                </Text>
                <Text style={{ color: COLORS.textOnDark, fontSize: 12 }}>
                  {activeBattle.clubAScore.toLocaleString()} steps
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ color: COLORS.textOnDark, fontWeight: '800', fontSize: 14 }}>
                  {activeBattle.clubBName}
                </Text>
                <Text style={{ color: COLORS.sage, fontSize: 12 }}>
                  {activeBattle.clubBScore.toLocaleString()} steps
                </Text>
              </View>
            </View>

            <View style={{ height: 12, borderRadius: 999, backgroundColor: '#2B4032', overflow: 'hidden', flexDirection: 'row' }}>
              <View style={{ width: `${clubAPct}%`, backgroundColor: COLORS.lime }} />
            </View>

            <Text style={{ color: COLORS.sage, fontSize: 11 }}>
              Syncing steps on Home automatically boosts your club&apos;s live battle score!
            </Text>
          </Card>
        )}

        {/* Leaderboard */}
        <Text style={{ fontSize: 18, fontWeight: '900', color: COLORS.dark }}>{t('clubLeaderboard')}</Text>
        {uniqueCities.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {(['all', ...uniqueCities] as string[]).map((cKey) => {
              const active = cityFilter === cKey;
              return (
                <Pressable
                  key={cKey}
                  onPress={() => setCityFilter(cKey)}
                  style={{
                    backgroundColor: active ? COLORS.dark : COLORS.surface,
                    borderWidth: 1,
                    borderColor: active ? COLORS.dark : COLORS.border,
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: 999,
                  }}
                >
                  <Text style={{ color: active ? COLORS.lime : COLORS.dark, fontWeight: '800', fontSize: 12 }}>
                    {cKey === 'all' ? (lang === 'de' ? 'Alle Städte' : 'All Cities') : cKey}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
        {visibleClubs.map((club, idx) => {
          const isMember = user.clubId === club.id;
          return (
            <Card key={club.id} style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <LimeBadge label={`#${idx + 1}`} variant={idx === 0 ? 'lime' : 'muted'} />
                    <Text style={{ fontSize: 16, fontWeight: '800', color: COLORS.dark }}>{club.name}</Text>
                  </View>
                  <Text style={{ fontSize: 12, color: COLORS.textSecondary, marginTop: 4 }}>
                    {club.institution} • {club.city} • {club.memberCount} members
                  </Text>
                  <Text style={{ fontSize: 12, color: COLORS.textSecondary, marginTop: 2 }}>
                    {club.description}
                  </Text>
                </View>

                <Pressable
                  disabled={busy || isMember}
                  onPress={() => handleJoin(club.id)}
                  style={{
                    backgroundColor: isMember ? '#EEF8DC' : COLORS.dark,
                    borderWidth: isMember ? 1 : 0,
                    borderColor: COLORS.lime,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 999,
                  }}
                >
                  <Text style={{ color: isMember ? COLORS.dark : COLORS.lime, fontWeight: '800', fontSize: 12 }}>
                    {isMember ? t('joined') : t('joinClub')}
                  </Text>
                </Pressable>
              </View>

              <View style={{ flexDirection: 'row', gap: 14, marginTop: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.dark }}>
                  <Ionicons name="footsteps" size={13} /> {club.weeklySteps.toLocaleString()}{' '}
                  {lang === 'de' ? 'Schritte/Wo.' : 'steps/wk'}
                </Text>
                <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.sage }}>
                  {club.weeklyPoints.toLocaleString()} {lang === 'de' ? 'Club-Pkt' : 'club pts'}
                </Text>
              </View>
            </Card>
          );
        })}

        {/* Upcoming Joint Runs */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 18, fontWeight: '900', color: COLORS.dark }}>{t('upcomingRuns')}</Text>
          {user.clubId && (
            <Pressable
              onPress={() => setShowCreateEvent((v) => !v)}
              style={{ backgroundColor: COLORS.dark, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 }}
            >
              <Text style={{ color: COLORS.lime, fontWeight: '800', fontSize: 12 }}>
                {showCreateEvent
                  ? lang === 'de'
                    ? 'Schließen'
                    : 'Close'
                  : lang === 'de'
                    ? '+ Lauf planen'
                    : '+ Schedule Run'}
              </Text>
            </Pressable>
          )}
        </View>

        {showCreateEvent && user.clubId && (
          <Card style={{ gap: 10 }}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: COLORS.dark }}>
              {lang === 'de' ? 'Club-Lauf organisieren' : 'Organize a Club Run'}
            </Text>
            <TextInput
              value={eventTitle}
              onChangeText={setEventTitle}
              placeholder={lang === 'de' ? '5 km Feierabend-Lauf' : '5K Evening Social Run'}
              style={inputStyle}
            />
            <TextInput
              value={eventLocation}
              onChangeText={setEventLocation}
              placeholder={lang === 'de' ? 'Treffpunkt (z. B. Englischer Garten)' : 'Meeting spot (e.g. Englischer Garten)'}
              style={inputStyle}
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(
                [
                  { id: 'tomorrow', en: 'Tomorrow 18:00', de: 'Morgen 18:00' },
                  { id: 'in3days', en: 'In 3 Days 18:00', de: 'In 3 Tagen 18:00' },
                  { id: 'sunday', en: 'Next Sunday 10:00', de: 'Nächster Sonntag 10:00' },
                ] as const
              ).map((opt) => {
                const active = eventPreset === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => setEventPreset(opt.id)}
                    style={{
                      backgroundColor: active ? COLORS.lime : '#F6F7F4',
                      borderWidth: 1,
                      borderColor: active ? COLORS.dark : COLORS.border,
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      borderRadius: 999,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.dark }}>
                      {lang === 'de' ? opt.de : opt.en}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Button
              title={lang === 'de' ? 'Lauf veröffentlichen' : 'Publish Club Run'}
              onPress={handleCreateEvent}
              loading={busy}
              variant="lime"
            />
          </Card>
        )}
        {events.map((evt) => {
          const isPast = new Date(evt.dateTime).getTime() <= Date.now();
          return (
            <Card key={evt.id} style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: COLORS.dark }}>{evt.title}</Text>
                  <Text style={{ fontSize: 12, color: COLORS.textSecondary, marginTop: 2 }}>
                    {evt.clubName} • {evt.location}
                  </Text>
                  <Text style={{ fontSize: 11, color: COLORS.sage, marginTop: 2 }}>
                    {new Date(evt.dateTime).toLocaleDateString()} • {evt.rsvpCount}{' '}
                    {lang === 'de' ? 'Zusagen' : 'going'}
                    {evt.sponsorName
                      ? lang === 'de'
                        ? ` • Gesponsert von ${evt.sponsorName}`
                        : ` • Sponsored by ${evt.sponsorName}`
                      : ''}
                  </Text>
                </View>
                <Pressable
                  disabled={busy || isPast}
                  onPress={() => handleRsvp(evt.id)}
                  style={{
                    backgroundColor: isPast ? '#EEF1EC' : evt.userRsvped ? COLORS.lime : '#F0F3EC',
                    opacity: isPast ? 0.65 : 1,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 999,
                  }}
                >
                  <Text style={{ color: COLORS.dark, fontWeight: '800', fontSize: 12 }}>
                    {isPast
                      ? lang === 'de'
                        ? 'Vergangen'
                        : 'Past'
                      : evt.userRsvped
                        ? `✓ ${t('rsvped')}`
                        : t('rsvp')}
                  </Text>
                </Pressable>
              </View>
            </Card>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const inputStyle = {
  backgroundColor: '#F6F7F4',
  borderWidth: 1,
  borderColor: '#E5E9E2',
  borderRadius: 12,
  paddingHorizontal: 14,
  paddingVertical: 10,
  fontSize: 14,
  color: '#111C15',
};
