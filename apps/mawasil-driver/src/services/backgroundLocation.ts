import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { apiRequest, flushGpsQueue, queueGpsPoint } from '../api/client';

export const BACKGROUND_GPS_TASK = 'mawasil-driver-bg-gps';

if (Platform.OS !== 'web') {
  try {
    if (!TaskManager.isTaskDefined(BACKGROUND_GPS_TASK)) {
      TaskManager.defineTask(BACKGROUND_GPS_TASK, async ({ data, error }) => {
        if (error || !data) return;
        const locations = (data as { locations?: Location.LocationObject[] }).locations;
        const latest = locations?.[locations.length - 1];
        if (!latest?.coords) return;

        const point = {
          lat: latest.coords.latitude,
          lng: latest.coords.longitude,
          heading: latest.coords.heading ?? 0,
          speedKmh: latest.coords.speed ? Math.max(0, Math.round(latest.coords.speed * 3.6)) : 0,
          recordedAt: new Date().toISOString(),
        };

        try {
          await apiRequest('/api/driver/location', { method: 'POST', body: point });
          await flushGpsQueue();
        } catch {
          await queueGpsPoint(point);
        }
      });
    }
  } catch {
    // TaskManager unavailable in web / simulator fallback
  }
}

export async function startDriverBackgroundLocation(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return false;

  const bg = await Location.requestBackgroundPermissionsAsync().catch(() => ({ status: 'denied' }));
  if (bg.status !== 'granted') {
    return false;
  }

  const started = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_GPS_TASK).catch(() => false);
  if (!started) {
    await Location.startLocationUpdatesAsync(BACKGROUND_GPS_TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: 15000,
      distanceInterval: 30,
      foregroundService: {
        notificationTitle: 'مواصل للمندوبين — التتبع الميداني نشط',
        notificationBody: 'يتم مشاركة موقعك المباشر لاستلام الطلبات وتحديث حالة التوصيل.',
        notificationColor: '#C59B27',
      },
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
    });
  }
  return true;
}

export async function stopDriverBackgroundLocation(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_GPS_TASK);
    if (started) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_GPS_TASK);
    }
  } catch {
    // ignore
  }
}
