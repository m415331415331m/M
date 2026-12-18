import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, I18nManager, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  apiRequest,
  getCachedUser,
  getStoredToken,
  setCachedUser,
  setOnUnauthorizedHandler,
  setStoredToken,
} from './src/api/client';
import { AuthGate } from './src/screens/AuthGate';
import { DriverPendingScreen } from './src/screens/DriverPendingScreen';
import { DriverWorkspace } from './src/screens/DriverWorkspace';
import { stopDriverBackgroundLocation } from './src/services/backgroundLocation';
import { getThemeColors, type ThemeMode } from './src/theme';
import type { AuthUser, DeliveryZone, DriverProfile } from './src/types';

const THEME_PREF_KEY = 'wesal_driver_theme_mode';
const LANG_PREF_KEY = 'wesal_driver_lang';

export default function App() {
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const [themeMode, setThemeMode] = useState<ThemeMode>('dark');
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [driver, setDriver] = useState<DriverProfile | null>(null);
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [sessionEpoch, setSessionEpoch] = useState(1);

  const theme = getThemeColors(themeMode);

  useEffect(() => {
    setOnUnauthorizedHandler(() => {
      stopDriverBackgroundLocation().catch(() => {});
      setUser(null);
      setDriver(null);
      setSessionEpoch((n) => n + 1);
    });
    return () => setOnUnauthorizedHandler(null);
  }, []);

  const loadDriverProfile = useCallback(async () => {
    try {
      const res = await apiRequest<{ driver: DriverProfile }>('/api/driver/profile');
      setDriver(res.driver);
    } catch {
      setDriver(null);
    }
  }, []);

  useEffect(() => {
    I18nManager.allowRTL(true);
    let mounted = true;
    (async () => {
      try {
        const [savedTheme, savedLang, token, cached] = await Promise.all([
          AsyncStorage.getItem(THEME_PREF_KEY).catch(() => null),
          AsyncStorage.getItem(LANG_PREF_KEY).catch(() => null),
          getStoredToken(),
          getCachedUser<AuthUser>(),
        ]);
        if (mounted) {
          if (savedTheme === 'light' || savedTheme === 'dark') setThemeMode(savedTheme);
          if (savedLang === 'ar' || savedLang === 'en') setLang(savedLang);
          if (cached && cached.roleCode === 'DRIVER' && token) {
            setUser(cached);
          }
        }
        if (token) {
          try {
            const session = await apiRequest<{ authenticated: boolean; user: AuthUser | null }>('/api/auth/session');
            if (session.authenticated && session.user && session.user.roleCode === 'DRIVER') {
              await setCachedUser(JSON.stringify(session.user));
              if (mounted) setUser(session.user);
              await loadDriverProfile();
            } else {
              await setStoredToken(null);
              await setCachedUser(null);
              if (mounted) setUser(null);
            }
          } catch {
            // keep cached token if offline
          }
        }
        const zRes = await apiRequest<{ zones: DeliveryZone[] }>('/api/public/zones').catch(() => ({ zones: [] }));
        if (mounted) setZones(zRes.zones ?? []);
      } finally {
        if (mounted) setBooting(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [loadDriverProfile]);

  const toggleTheme = () => {
    setThemeMode((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      AsyncStorage.setItem(THEME_PREF_KEY, next).catch(() => {});
      return next;
    });
  };

  const toggleLang = () => {
    setLang((prev) => {
      const next = prev === 'ar' ? 'en' : 'ar';
      AsyncStorage.setItem(LANG_PREF_KEY, next).catch(() => {});
      return next;
    });
  };

  const handleAuthenticated = async (u: AuthUser) => {
    setUser(u);
    setSessionEpoch((n) => n + 1);
    await loadDriverProfile();
  };

  const handleLogout = async () => {
    await stopDriverBackgroundLocation();
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore offline logout
    }
    await setStoredToken(null);
    await setCachedUser(null);
    setUser(null);
    setDriver(null);
    setSessionEpoch((n) => n + 1);
  };

  return (
    <SafeAreaProvider>
      {booting ? (
        <View style={[styles.bootWrap, { backgroundColor: theme.obsidian }]}>
          <ActivityIndicator size="large" color={theme.goldBright} />
          <Text style={[styles.bootText, { color: theme.goldBright }]}>
            {lang === 'ar' ? 'وِصَال للمندوب | جاري التحميل...' : 'WESAL Driver · Loading...'}
          </Text>
        </View>
      ) : !user ? (
        <AuthGate
          lang={lang}
          themeMode={themeMode}
          onToggleTheme={toggleTheme}
          onToggleLang={toggleLang}
          onAuthenticated={handleAuthenticated}
          zones={zones}
        />
      ) : !driver ? (
        <View style={[styles.bootWrap, { backgroundColor: theme.obsidian }]}>
          <ActivityIndicator size="large" color={theme.goldBright} />
          <Text style={[styles.bootText, { color: theme.goldBright }]}>
            {lang === 'ar' ? 'جاري تحميل ملف المندوب...' : 'Loading courier profile...'}
          </Text>
        </View>
      ) : driver.verificationStatus !== 'APPROVED' ? (
        <DriverPendingScreen
          user={user}
          driver={driver}
          lang={lang}
          themeMode={themeMode}
          onToggleTheme={toggleTheme}
          onToggleLang={toggleLang}
          onRefreshProfile={loadDriverProfile}
          onLogout={handleLogout}
        />
      ) : (
        <DriverWorkspace
          key={`drv-ws-${sessionEpoch}-${user.id}`}
          user={user}
          driver={driver}
          lang={lang}
          themeMode={themeMode}
          onToggleTheme={toggleTheme}
          onToggleLang={toggleLang}
          onDriverUpdated={setDriver}
          onUserUpdated={setUser}
          onLogout={handleLogout}
        />
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  bootWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  bootText: { fontSize: 13, fontWeight: '700' },
});
