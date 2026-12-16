import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import {
  flushOfflineGpsQueue,
  getMobileToken,
  mobileApi,
  pushOfflineGpsPoint,
} from '../api/client';

export const DRIVER_LOCATION_TASK = 'MAWASIL_DRIVER_BG_GPS';

if (Platform.OS !== 'web') {
  TaskManager.defineTask(DRIVER_LOCATION_TASK, async ({ data, error }) => {
    if (error || !data) return;
    const token = await getMobileToken();
    if (!token) return;

    const { locations } = data as { locations: Location.LocationObject[] };
    const latest = locations?.[locations.length - 1];
    if (!latest) return;

    const payload = {
      lat: latest.coords.latitude,
      lng: latest.coords.longitude,
      heading: latest.coords.heading ?? 0,
      speedKmh: latest.coords.speed ? Math.max(0, latest.coords.speed * 3.6) : 0,
      recordedAt: new Date(latest.timestamp || Date.now()).toISOString(),
    };

    try {
      await flushOfflineGpsQueue();
      await mobileApi('/api/driver/location', {
        method: 'POST',
        body: payload,
      });
    } catch {
      await pushOfflineGpsPoint(payload);
    }
  });
}

export async function startDriverBackgroundGps(): Promise<{ ok: boolean; reason?: string }> {
  if (Platform.OS === 'web') {
    return { ok: false, reason: 'Background GPS service requires native Android or iOS device' };
  }
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') {
    return { ok: false, reason: 'Foreground location permission denied' };
  }
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (bg.status !== 'granted') {
    return { ok: false, reason: 'Background location permission denied' };
  }

  const started = await Location.hasStartedLocationUpdatesAsync(DRIVER_LOCATION_TASK);
  if (!started) {
    await Location.startLocationUpdatesAsync(DRIVER_LOCATION_TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: 15000,
      distanceInterval: 35,
      showsBackgroundLocationIndicator: true,
      activityType: Location.ActivityType.AutomotiveNavigation,
      foregroundService: {
        notificationTitle: 'مواصل — وضع المندوب متصل',
        notificationBody: 'تتم مشاركة موقعك الفعلي لاستلام طلبات التوصيل القريبة',
        notificationColor: '#C59B27',
      },
    });
  }
  return { ok: true };
}

export async function stopDriverBackgroundGps(): Promise<void> {
  if (Platform.OS === 'web') return;
  const started = await Location.hasStartedLocationUpdatesAsync(DRIVER_LOCATION_TASK);
  if (started) {
    await Location.stopLocationUpdatesAsync(DRIVER_LOCATION_TASK);
  }
}
