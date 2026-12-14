import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import {
  driverApi,
  flushOfflineGpsQueue,
  getDriverToken,
  pushOfflineGpsPoint,
} from '../api/client';

export const DRIVER_LOCATION_TASK = 'MAWASIL_DRIVER_BG_GPS';

TaskManager.defineTask(DRIVER_LOCATION_TASK, async ({ data, error }) => {
  if (error || !data) return;
  const token = await getDriverToken();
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
    await driverApi('/api/driver/location', {
      method: 'POST',
      body: payload,
    });
  } catch {
    // Store offline when signal drops so the batch sync endpoint catches up on reconnect
    await pushOfflineGpsPoint(payload);
  }
});

export async function startDriverBackgroundGps(): Promise<{ ok: boolean; reason?: string }> {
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
      foregroundService: {
        notificationTitle: 'MAWASIL DRIVER — متصل بالخدمة',
        notificationBody: 'تتم مشاركة موقعك الفعلي لاستلام طلبات التوصيل القريبة',
        notificationColor: '#C59B27',
      },
    });
  }
  return { ok: true };
}

export async function stopDriverBackgroundGps(): Promise<void> {
  const started = await Location.hasStartedLocationUpdatesAsync(DRIVER_LOCATION_TASK);
  if (started) {
    await Location.stopLocationUpdatesAsync(DRIVER_LOCATION_TASK);
  }
}
