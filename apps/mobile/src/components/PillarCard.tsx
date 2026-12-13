import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  DailyHabitLog,
  NUTRITION_CHALLENGE_ITEMS,
  PILLAR_LABELS,
  PILLAR_POINTS,
} from '@getit/shared';
import { useLanguage } from '../context/LanguageContext';
import { COLORS } from '../theme/tokens';
import { Card } from './Card';
import { LimeBadge } from './LimeBadge';
import { ProgressRing } from './ProgressRing';

interface PillarCardProps {
  log: DailyHabitLog;
  busy?: boolean;
  consentEnabled?: boolean;
  onOpenConsentSettings?: () => void;
  onAddSteps: () => void;
  onSyncProvider: (provider: 'apple' | 'google') => void;
  onToggleNutritionItem: (itemId: string) => void;
  onAdjustSleep: (hours: number) => void;
  onLogScreenTime: (minutes: number) => void;
}

const PILLAR_ICONS: Record<DailyHabitLog['pillar'], keyof typeof Ionicons.glyphMap> = {
  movement: 'walk',
  nutrition: 'nutrition',
  sleep: 'moon',
  screen_time: 'phone-portrait-outline',
};

export function PillarCard({
  log,
  busy = false,
  consentEnabled = true,
  onOpenConsentSettings,
  onAddSteps,
  onSyncProvider,
  onToggleNutritionItem,
  onAdjustSleep,
  onLogScreenTime,
}: PillarCardProps) {
  const { lang, t } = useLanguage();
  const isDe = lang === 'de';
  const meta = PILLAR_LABELS[lang][log.pillar];

  const underCapMins = Math.max(30, Math.min(150, Math.floor(log.targetValue)));
  const isOverScreenCap =
    log.pillar === 'screen_time' && !log.completed && log.currentValue > log.targetValue;
  const displayUnit = isDe
    ? log.pillar === 'movement'
      ? 'Schritte'
      : log.pillar === 'nutrition'
        ? 'Checks'
        : log.pillar === 'sleep'
          ? 'Std.'
          : 'Min.'
    : log.unit;
  const ptsUnit = isDe ? 'Pkt' : 'pts';

  const progress =
    log.pillar === 'screen_time'
      ? log.currentValue === 0
        ? 0
        : log.currentValue <= log.targetValue
          ? 1
          : Math.max(0.15, log.targetValue / log.currentValue)
      : Math.min(1, log.currentValue / Math.max(1, log.targetValue));

  const controlsDisabled = busy || !consentEnabled;

  return (
    <Card style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 10,
                backgroundColor: log.completed ? COLORS.lime : '#EDF1E9',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name={PILLAR_ICONS[log.pillar]} size={18} color={COLORS.dark} />
            </View>
            <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.dark }}>{meta.title}</Text>
            {log.completed ? (
              <LimeBadge label={`+${PILLAR_POINTS[log.pillar]} ${ptsUnit}`} variant="dark" />
            ) : (
              <LimeBadge label={`+${PILLAR_POINTS[log.pillar]} ${ptsUnit}`} variant="muted" />
            )}
          </View>
          <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>{meta.subtitle}</Text>
          <Text style={{ fontSize: 14, fontWeight: '700', color: COLORS.dark, marginTop: 2 }}>
            {log.pillar === 'screen_time'
              ? `${log.currentValue} / ≤${log.targetValue} ${displayUnit}`
              : `${log.currentValue} / ${log.targetValue} ${displayUnit}`}
          </Text>
        </View>

        <ProgressRing
          progress={progress}
          color={
            isOverScreenCap
              ? COLORS.danger
              : log.completed
                ? COLORS.success
                : COLORS.lime
          }
          label={
            isOverScreenCap
              ? isDe
                ? 'Limit!'
                : 'Over'
              : log.completed
                ? '✓'
                : `${Math.round(progress * 100)}%`
          }
        />
      </View>

      {!consentEnabled && (
        <View
          style={{
            backgroundColor: '#FEF3C7',
            borderRadius: 12,
            padding: 10,
            gap: 6,
            borderWidth: 1,
            borderColor: '#FCD34D',
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: '700', color: '#92400E' }}>
            {isDe
              ? 'Gesundheitsdaten-Einwilligung (Art. 9 Abs. 2 lit. a DSGVO) für diesen Bereich deaktiviert.'
              : 'Health data consent (GDPR Art. 9(2)(a)) is turned off for this pillar.'}
          </Text>
          {onOpenConsentSettings && (
            <Pressable onPress={onOpenConsentSettings} style={{ alignSelf: 'flex-start' }}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.dark, textDecorationLine: 'underline' }}>
                {isDe ? 'Im Profil aktivieren →' : 'Enable in Profile →'}
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {log.pillar === 'movement' && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <ActionChip label={t('addStepsDemo')} onPress={onAddSteps} disabled={controlsDisabled} primary />
          <ActionChip label={t('syncHealthKit')} onPress={() => onSyncProvider('apple')} disabled={controlsDisabled} />
          <ActionChip label={t('syncHealthConnect')} onPress={() => onSyncProvider('google')} disabled={controlsDisabled} />
        </View>
      )}

      {log.pillar === 'nutrition' && (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="sparkles" size={14} color={COLORS.sage} />
            <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.sage }}>
              {t('noCalorieBadge')}
            </Text>
          </View>
          {NUTRITION_CHALLENGE_ITEMS.map((item) => {
            const checked = (log.checkedItems ?? []).includes(item.id);
            return (
              <Pressable
                key={item.id}
                disabled={controlsDisabled}
                onPress={() => onToggleNutritionItem(item.id)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  backgroundColor: checked ? '#EEF8DC' : '#F6F7F4',
                  padding: 10,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: checked ? COLORS.lime : COLORS.border,
                  opacity: controlsDisabled ? 0.55 : 1,
                }}
              >
                <Ionicons
                  name={checked ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={COLORS.dark}
                />
                <Text style={{ flex: 1, fontSize: 13, fontWeight: '600', color: COLORS.dark }}>
                  {lang === 'de' ? item.de : item.en}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {log.pillar === 'sleep' && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <ActionChip
            label={lang === 'de' ? '7,5 Std. loggen' : 'Log 7.5 hrs'}
            onPress={() => onAdjustSleep(7.5)}
            disabled={controlsDisabled}
            primary
          />
          <ActionChip
            label={lang === 'de' ? '8,0 Std. loggen' : 'Log 8.0 hrs'}
            onPress={() => onAdjustSleep(8)}
            disabled={controlsDisabled}
          />
          <ActionChip label={t('syncHealthKit')} onPress={() => onSyncProvider('apple')} disabled={controlsDisabled} />
        </View>
      )}

      {log.pillar === 'screen_time' && (
        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: 11, color: COLORS.textSecondary }}>
            {lang === 'de'
              ? 'Ø Jugendzeit in DE: ~240 Min./Tag — bleib unter deinem Limit!'
              : 'DE youth avg: ~240 min/day — stay under your daily digital-detox cap!'}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <ActionChip
              label={
                lang === 'de'
                  ? `${underCapMins} Min. loggen (unter Limit)`
                  : `Log ${underCapMins} min (Under Cap)`
              }
              onPress={() => onLogScreenTime(underCapMins)}
              disabled={controlsDisabled}
              primary
            />
            <ActionChip label={t('syncHealthConnect')} onPress={() => onSyncProvider('google')} disabled={controlsDisabled} />
          </View>
        </View>
      )}
    </Card>
  );
}

function ActionChip({
  label,
  onPress,
  disabled,
  primary = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => ({
        backgroundColor: primary ? COLORS.dark : '#F0F3EC',
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 999,
        opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
      })}
    >
      <Text
        style={{
          color: primary ? COLORS.lime : COLORS.dark,
          fontSize: 12,
          fontWeight: '700',
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
