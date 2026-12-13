import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  ClubEvent,
  RunningClub,
  WeeklyBattle,
  formatBattleTimeRemaining,
  getErrorMessage,
} from '@getit/shared';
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
  const { loading: authLoading, token, user, setUser } = useAuth();
  const { lang, t } = useLanguage();
  const isDe = lang === 'de';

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
  const mountedRef = useRef(true);
  const reqSeqRef = useRef(0);
  const activeUserIdRef = useRef<string | null>(user?.id ?? null);
  activeUserIdRef.current = user?.id ?? null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    reqSeqRef.current++;
    setClubs([]);
    setEvents([]);
    setBattles([]);
    setCityFilter('all');
    setShowCreate(false);
    setShowCreateEvent(false);
    setClubName('');
    setInstitution('');
    setDescription('');
    setEventTitle('');
    setEventLocation('');
    setErrorMsg(null);
  }, [user?.id]);

  const loadData = useCallback(async () => {
    if (!user?.id || !user.onboardingCompleted) return;
    const seq = ++reqSeqRef.current;
    const [clubsRes, battlesRes] = await Promise.all([
      api.getClubs(user.id),
      api.getBattles(),
    ]);
    if (!mountedRef.current || seq !== reqSeqRef.current) return;
    setClubs(clubsRes.clubs);
    setEvents(clubsRes.events);
    setBattles(battlesRes.battles);
    setErrorMsg(null);
  }, [user?.id, user?.onboardingCompleted]);

  useFocusEffect(
    useCallback(() => {
      if (!user?.id || !user.onboardingCompleted) return;
      loadData().catch((err: unknown) => {
        if (mountedRef.current) {
          setErrorMsg(
            getErrorMessage(err, isDe ? 'Laufclubs konnten nicht geladen werden.' : 'Unable to load running clubs')
          );
        }
      });
    }, [loadData, user?.id, user?.onboardingCompleted, isDe])
  );

  const uniqueCities = useMemo(
    () => Array.from(new Set(clubs.map((c) => c.city))).sort(),
    [clubs]
  );

  useEffect(() => {
    if (cityFilter !== 'all' && !uniqueCities.includes(cityFilter)) {
      setCityFilter('all');
    }
  }, [cityFilter, uniqueCities]);

  const visibleClubs = useMemo(() => {
    if (cityFilter === 'all') return clubs;
    return clubs.filter((c) => c.city === cityFilter);
  }, [clubs, cityFilter]);

  const sortedEvents = useMemo(() => {
    const now = Date.now();
    const upcoming = events
      .filter((e) => new Date(e.dateTime).getTime() > now)
      .sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime());
    const past = events
      .filter((e) => new Date(e.dateTime).getTime() <= now)
      .sort((a, b) => new Date(b.dateTime).getTime() - new Date(a.dateTime).getTime());
    return [...upcoming, ...past];
  }, [events]);

  if (authLoading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={COLORS.lime} />
        </View>
      </SafeAreaView>
    );
  }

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
      if (mountedRef.current) {
        setErrorMsg(
          getErrorMessage(err, isDe ? 'Aktualisierung fehlgeschlagen.' : 'Unable to refresh clubs')
        );
      }
    } finally {
      if (mountedRef.current) setRefreshing(false);
    }
  };

  const handleJoin = async (clubId: string) => {
    if (busy || !user?.id) return;
    const reqUid = user.id;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.joinClub(clubId, reqUid);
      if (!mountedRef.current || activeUserIdRef.current !== reqUid) return;
      setUser(res.user);
      setClubs(res.clubs);
    } catch (err: unknown) {
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setErrorMsg(
          getErrorMessage(err, isDe ? 'Beitritt zum Club fehlgeschlagen.' : 'Unable to join running club')
        );
      }
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleRsvp = async (eventId: string) => {
    if (busy || !user?.id) return;
    const reqUid = user.id;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.toggleEventRsvp(eventId);
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setEvents((prev) => prev.map((e) => (e.id === eventId ? res.event : e)));
      }
    } catch (err: unknown) {
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setErrorMsg(
          getErrorMessage(err, isDe ? 'Zusage konnte nicht aktualisiert werden.' : 'Unable to update RSVP')
        );
      }
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleCreateClub = async () => {
    if (busy || !user?.id) return;
    const reqUid = user.id;
    const trimmedName = clubName.trim();
    const trimmedCity = city.trim() || 'Germany';
    const trimmedInstitution = institution.trim();
    const trimmedDesc = description.trim();
    if (trimmedName.length < 2 || trimmedName.length > 80) {
      setErrorMsg(
        isDe
          ? 'Der Clubname muss zwischen 2 und 80 Zeichen lang sein.'
          : 'Club name must be between 2 and 80 characters.'
      );
      return;
    }
    if (trimmedCity.length < 2 || trimmedCity.length > 80) {
      setErrorMsg(
        isDe
          ? 'Die Stadt muss zwischen 2 und 80 Zeichen lang sein.'
          : 'City must be between 2 and 80 characters.'
      );
      return;
    }
    if (trimmedInstitution.length < 2 || trimmedInstitution.length > 120) {
      setErrorMsg(
        isDe
          ? 'Hochschule/Schule muss zwischen 2 und 120 Zeichen lang sein.'
          : 'Institution must be between 2 and 120 characters.'
      );
      return;
    }
    if (trimmedDesc.length < 2 || trimmedDesc.length > 500) {
      setErrorMsg(
        isDe
          ? 'Die Beschreibung muss zwischen 2 und 500 Zeichen lang sein.'
          : 'Description must be between 2 and 500 characters.'
      );
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.createClub({
        name: trimmedName,
        city: trimmedCity,
        institution: trimmedInstitution,
        description: trimmedDesc,
      });
      if (!mountedRef.current || activeUserIdRef.current !== reqUid) return;
      setUser(res.user);
      setShowCreate(false);
      setClubName('');
      setInstitution('');
      setDescription('');
      await loadData();
    } catch (err: unknown) {
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setErrorMsg(
          getErrorMessage(err, isDe ? 'Laufclub konnte nicht erstellt werden.' : 'Unable to create running club')
        );
      }
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleCreateEvent = async () => {
    if (busy || !user?.id) return;
    const reqUid = user.id;
    if (!user.clubId) {
      setErrorMsg(
        isDe
          ? 'Bitte tritt zuerst einem Laufclub bei, um einen Lauf zu planen.'
          : 'Please join a running club first to schedule a run.'
      );
      return;
    }
    if (eventTitle.trim().length < 2 || eventLocation.trim().length < 2) {
      setErrorMsg(
        isDe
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
      if (!mountedRef.current || activeUserIdRef.current !== reqUid) return;
      setEventTitle('');
      setEventLocation('');
      setShowCreateEvent(false);
      await loadData();
    } catch (err: unknown) {
      if (mountedRef.current && activeUserIdRef.current === reqUid) {
        setErrorMsg(
          getErrorMessage(err, isDe ? 'Lauf-Termin konnte nicht erstellt werden.' : 'Unable to schedule run event')
        );
      }
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const activeBattle = battles.find((b) => b.status === 'active') ?? battles[0];
  const combinedBattleScore = activeBattle
    ? activeBattle.clubAScore + activeBattle.clubBScore
    : 0;
  const clubAPct =
    activeBattle && combinedBattleScore > 0
      ? Math.round((activeBattle.clubAScore / combinedBattleScore) * 100)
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
            <TextInput
              value={clubName}
              onChangeText={setClubName}
              maxLength={80}
              placeholder={isDe ? 'Clubname (z. B. Heidelberg Pacers)' : 'Club Name (e.g. Heidelberg Pacers)'}
              style={inputStyle}
            />
            <TextInput
              value={city}
              onChangeText={setCity}
              maxLength={80}
              placeholder={isDe ? 'Stadt (z. B. München)' : 'City (e.g. Heidelberg)'}
              style={inputStyle}
            />
            <TextInput
              value={institution}
              onChangeText={setInstitution}
              maxLength={120}
              placeholder={isDe ? 'Hochschule oder Schule' : 'University or School'}
              style={inputStyle}
            />
            <TextInput
              value={description}
              onChangeText={setDescription}
              maxLength={500}
              placeholder={isDe ? 'Kurze Beschreibung eurer Läufe' : 'Short description of runs'}
              style={inputStyle}
            />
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
                  {isDe ? `+${activeBattle.rewardPoints} Pkt Pool` : `+${activeBattle.rewardPoints} pts pool`}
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
                  {activeBattle.clubAScore.toLocaleString(isDe ? 'de-DE' : 'en-US')}{' '}
                  {isDe ? 'Schritte' : 'steps'}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ color: COLORS.textOnDark, fontWeight: '800', fontSize: 14 }}>
                  {activeBattle.clubBName}
                </Text>
                <Text style={{ color: COLORS.sage, fontSize: 12 }}>
                  {activeBattle.clubBScore.toLocaleString(isDe ? 'de-DE' : 'en-US')}{' '}
                  {isDe ? 'Schritte' : 'steps'}
                </Text>
              </View>
            </View>

            <View style={{ height: 12, borderRadius: 999, backgroundColor: '#2B4032', overflow: 'hidden', flexDirection: 'row' }}>
              <View style={{ width: `${clubAPct}%`, backgroundColor: COLORS.lime }} />
            </View>

            <Text style={{ color: COLORS.sage, fontSize: 11 }}>
              {isDe
                ? 'Schritte auf dem Startbildschirm erhöhen automatisch die Live-Wertung deines Clubs!'
                : "Syncing steps on Home automatically boosts your club's live battle score!"}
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
                    {cKey === 'all' ? (isDe ? 'Alle Städte' : 'All Cities') : cKey}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
        {visibleClubs.length === 0 ? (
          <Card>
            <Text style={{ fontSize: 13, color: COLORS.textSecondary }}>
              {isDe ? 'Keine Laufclubs in dieser Stadt gefunden.' : 'No running clubs found for this city filter.'}
            </Text>
          </Card>
        ) : (
          visibleClubs.map((club, idx) => {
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
                      {club.institution} • {club.city} • {club.memberCount}{' '}
                      {isDe ? 'Mitglieder' : 'members'}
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
                    <Ionicons name="footsteps" size={13} /> {club.weeklySteps.toLocaleString(isDe ? 'de-DE' : 'en-US')}{' '}
                    {isDe ? 'Schritte/Wo.' : 'steps/wk'}
                  </Text>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.sage }}>
                    {club.weeklyPoints.toLocaleString(isDe ? 'de-DE' : 'en-US')} {isDe ? 'Club-Pkt' : 'club pts'}
                  </Text>
                </View>
              </Card>
            );
          })
        )}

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
                  ? isDe
                    ? 'Schließen'
                    : 'Close'
                  : isDe
                    ? '+ Lauf planen'
                    : '+ Schedule Run'}
              </Text>
            </Pressable>
          )}
        </View>

        {showCreateEvent && user.clubId && (
          <Card style={{ gap: 10 }}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: COLORS.dark }}>
              {isDe ? 'Club-Lauf organisieren' : 'Organize a Club Run'}
            </Text>
            <TextInput
              value={eventTitle}
              onChangeText={setEventTitle}
              placeholder={isDe ? '5 km Feierabend-Lauf' : '5K Evening Social Run'}
              style={inputStyle}
            />
            <TextInput
              value={eventLocation}
              onChangeText={setEventLocation}
              placeholder={isDe ? 'Treffpunkt (z. B. Englischer Garten)' : 'Meeting spot (e.g. Englischer Garten)'}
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
                      {isDe ? opt.de : opt.en}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Button
              title={isDe ? 'Lauf veröffentlichen' : 'Publish Club Run'}
              onPress={handleCreateEvent}
              loading={busy}
              variant="lime"
            />
          </Card>
        )}

        {sortedEvents.length === 0 ? (
          <Card>
            <Text style={{ fontSize: 13, color: COLORS.textSecondary }}>
              {isDe
                ? 'Noch keine gemeinsamen Läufe geplant. Plane oben den ersten Club-Lauf!'
                : 'No group runs scheduled yet. Use + Schedule Run above to organize one!'}
            </Text>
          </Card>
        ) : (
          sortedEvents.map((evt) => {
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
                      {new Date(evt.dateTime).toLocaleString(isDe ? 'de-DE' : 'en-GB', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}{' '}
                      • {evt.rsvpCount} {isDe ? 'Zusagen' : 'going'}
                      {evt.sponsorName
                        ? isDe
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
                        ? isDe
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
          })
        )}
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
