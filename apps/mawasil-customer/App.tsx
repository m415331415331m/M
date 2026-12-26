import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, I18nManager, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  apiRequest,
  getCachedUser,
  getStoredToken,
  invalidateApiCache,
  setActiveCacheUserId,
  setCachedUser,
  setOnUnauthorizedHandler,
  setStoredToken,
} from './src/api/client';
import { AuthGate } from './src/screens/AuthGate';
import { CustomerWorkspace } from './src/screens/CustomerWorkspace';
import { getThemeColors, type ThemeMode } from './src/theme';
import type { AuthUser, DeliveryZone } from './src/types';

const THEME_PREF_KEY = 'wesal_customer_theme_mode';
const LANG_PREF_KEY = 'wesal_customer_lang';

export default function App() {
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const [themeMode, setThemeMode] = useState<ThemeMode>('light');
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [guestMode, setGuestMode] = useState(false);
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [sessionEpoch, setSessionEpoch] = useState(1);

  const theme = getThemeColors(themeMode);

  useEffect(() => {
    setOnUnauthorizedHandler(() => {
      setUser(null);
      setGuestMode(false);
      setSessionEpoch((n) => n + 1);
    });
    return () => setOnUnauthorizedHandler(null);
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
          if (savedTheme === 'dark' || savedTheme === 'light') setThemeMode(savedTheme);
          if (savedLang === 'ar' || savedLang === 'en') setLang(savedLang);
          if (cached && cached.roleCode === 'CUSTOMER' && token) {
            setActiveCacheUserId(cached.id);
            setUser(cached);
          }
          // Render main UI immediately without blocking on remote network latency
          setBooting(false);
        }

        // Background non-blocking session verification & zone preload
        if (token) {
          apiRequest<{ authenticated: boolean; user: AuthUser | null }>('/api/auth/session', { timeoutMs: 5000, retries: 0 })
            .then(async (session) => {
              if (session.authenticated && session.user && session.user.roleCode === 'CUSTOMER') {
                await setCachedUser(JSON.stringify(session.user));
                if (mounted) setUser(session.user);
              } else {
                await setStoredToken(null);
                await setCachedUser(null);
                if (mounted) setUser(null);
              }
            })
            .catch(() => {
              // Keep cached user when offline or on flaky connection
            });
        }
        apiRequest<{ zones: DeliveryZone[] }>('/api/public/zones')
          .then((zRes) => {
            if (mounted && zRes.zones?.length) setZones(zRes.zones);
          })
          .catch(() => {});
      } finally {
        if (mounted) setBooting(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const toggleTheme = () => {
    setThemeMode((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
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

  const handleAuthenticated = (u: AuthUser, resetLanding = false) => {
    setActiveCacheUserId(u.id);
    setUser(u);
    setGuestMode(false);
    if (resetLanding) {
      setSessionEpoch((n) => n + 1);
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore offline logout
    }
    setActiveCacheUserId(null);
    await invalidateApiCache();
    await setStoredToken(null);
    await setCachedUser(null);
    setUser(null);
    setGuestMode(false);
    setSessionEpoch((n) => n + 1);
  };

  return (
    <SafeAreaProvider>
      {booting ? (
        <View style={[styles.bootWrap, { backgroundColor: theme.obsidian }]}>
          <ActivityIndicator size="large" color={theme.goldBright} />
        </View>
      ) : user || guestMode ? (
        <CustomerWorkspace
          key={`cust-ws-${sessionEpoch}-${user?.id ?? 'guest'}`}
          user={user}
          lang={lang}
          themeMode={themeMode}
          onToggleTheme={toggleTheme}
          onToggleLang={toggleLang}
          onAuthenticated={(u) => handleAuthenticated(u, false)}
          onLogout={handleLogout}
        />
      ) : (
        <AuthGate
          lang={lang}
          themeMode={themeMode}
          onToggleTheme={toggleTheme}
          onToggleLang={toggleLang}
          onAuthenticated={(u) => handleAuthenticated(u, true)}
          zones={zones}
          onGuestBrowse={() => setGuestMode(true)}
        />
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  bootWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  bootText: { fontSize: 13, fontWeight: '700' },
});
