import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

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

  await Notifications.cancelAllScheduledNotificationsAsync();

  if (!enabled) {
    return {
      scheduled: false,
      message: lang === 'de' ? 'Tägliche Erinnerung deaktiviert.' : 'Daily reminder disabled.',
    };
  }

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;
  if (existing !== 'granted') {
    const req = await Notifications.requestPermissionsAsync();
    finalStatus = req.status;
  }

  if (finalStatus !== 'granted') {
    return {
      scheduled: false,
      message:
        lang === 'de'
          ? 'Benachrichtigungsberechtigung wurde nicht erteilt.'
          : 'Notification permission was not granted.',
    };
  }

  const [hourStr, minStr] = timeHHMM.split(':');
  const hour = Math.max(0, Math.min(23, Number(hourStr) || 19));
  const minute = Math.max(0, Math.min(59, Number(minStr) || 0));

  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'getit! • Daily Habit Check-in',
      body:
        lang === 'de'
          ? 'Vergiss deine heutigen Gewohnheiten nicht — sichere dir deine Punkte & deinen Streak!'
          : 'Complete today’s habits to earn points and keep your streak alive!',
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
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
