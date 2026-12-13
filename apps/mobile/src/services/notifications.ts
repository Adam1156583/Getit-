import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { parseReminderTimeHHMM } from '@getit/shared';

const ANDROID_REMINDER_CHANNEL_ID = 'daily-reminders';
let handlerRegistered = false;

async function ensureNotificationSetup(lang: 'en' | 'de'): Promise<void> {
  if (Platform.OS === 'web') return;
  if (!handlerRegistered) {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });
    handlerRegistered = true;
  }
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(ANDROID_REMINDER_CHANNEL_ID, {
      name: lang === 'de' ? 'Tägliche Erinnerungen' : 'Daily Habit Reminders',
      importance: Notifications.AndroidImportance.DEFAULT,
    }).catch(() => {});
  }
}

export async function checkOrRequestNotificationPermission(
  lang: 'en' | 'de' = 'en'
): Promise<{ granted: boolean; message?: string }> {
  if (Platform.OS === 'web') return { granted: true };
  await ensureNotificationSetup(lang);
  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;
  if (existing !== 'granted') {
    const req = await Notifications.requestPermissionsAsync();
    finalStatus = req.status;
  }
  if (finalStatus !== 'granted') {
    return {
      granted: false,
      message:
        lang === 'de'
          ? 'Benachrichtigungsberechtigung wurde nicht erteilt.'
          : 'Notification permission was not granted.',
    };
  }
  return { granted: true };
}

export async function scheduleDailyHabitReminder(
  enabled: boolean,
  timeHHMM: string,
  lang: 'en' | 'de' = 'en'
): Promise<{ scheduled: boolean; message: string }> {
  if (Platform.OS === 'web') {
    return {
      scheduled: enabled,
      message: enabled
        ? lang === 'de'
          ? `Erinnerung um ${timeHHMM} gespeichert (Push-Benachrichtigungen werden auf iOS/Android aktiviert).`
          : `Daily ${timeHHMM} reminder saved (push notifications trigger on iOS & Android devices).`
        : lang === 'de'
          ? 'Tägliche Erinnerung deaktiviert.'
          : 'Daily reminder disabled.',
    };
  }

  await ensureNotificationSetup(lang);

  if (!enabled) {
    await Notifications.cancelAllScheduledNotificationsAsync();
    return {
      scheduled: false,
      message: lang === 'de' ? 'Tägliche Erinnerung deaktiviert.' : 'Daily reminder disabled.',
    };
  }

  const perm = await checkOrRequestNotificationPermission(lang);
  if (!perm.granted) {
    return {
      scheduled: false,
      message:
        perm.message ??
        (lang === 'de'
          ? 'Benachrichtigungsberechtigung wurde nicht erteilt.'
          : 'Notification permission was not granted.'),
    };
  }

  await Notifications.cancelAllScheduledNotificationsAsync();
  const { hour, minute } = parseReminderTimeHHMM(timeHHMM);

  await Notifications.scheduleNotificationAsync({
    content: {
      title: lang === 'de' ? 'getit! • Tägliche Erinnerung' : 'getit! • Daily Habit Check-in',
      body:
        lang === 'de'
          ? 'Vergiss deine heutigen Gewohnheiten nicht — sichere dir deine Punkte & deinen Streak!'
          : 'Complete today’s habits to earn points and keep your streak alive!',
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
      ...(Platform.OS === 'android' ? { channelId: ANDROID_REMINDER_CHANNEL_ID } : {}),
    },
  });

  return {
    scheduled: true,
    message:
      lang === 'de'
        ? `Tägliche Push-Erinnerung für ${timeHHMM} aktiviert.`
        : `Daily push reminder scheduled for ${timeHHMM}.`,
  };
}
