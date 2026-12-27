import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, I18nManager, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  apiRequest,
  getCachedDriverProfile,
  getCachedUser,
  getStoredToken,
  invalidateApiCache,
  setActiveCacheUserId,
  setCachedDriverProfile,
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
  const [profileLoadError, setProfileLoadError] = useState('');
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [sessionEpoch, setSessionEpoch] = useState(1);
  const [justApprovedBanner, setJustApprovedBanner] = useState(false);

  const theme = getThemeColors(themeMode);

  useEffect(() => {
    setOnUnauthorizedHandler(() => {
      stopDriverBackgroundLocation().catch(() => {});
      setUser(null);
      setDriver(null);
      setProfileLoadError('');
      setSessionEpoch((n) => n + 1);
    });
    return () => setOnUnauthorizedHandler(null);
  }, []);

  const loadDriverProfile = useCallback(async () => {
    setProfileLoadError('');
    try {
      const res = await apiRequest<{ driver: DriverProfile }>('/api/driver/profile', { swr: false, timeoutMs: 15_000 });
      if (res.driver) {
        setDriver((prev) => {
          if (prev && prev.userId === res.driver.userId && prev.verificationStatus !== 'APPROVED' && res.driver.verificationStatus === 'APPROVED') {
            setJustApprovedBanner(true);
          } else if (res.driver.verificationStatus !== 'APPROVED') {
            setJustApprovedBanner(false);
          }
          return res.driver;
        });
        setCachedDriverProfile(JSON.stringify(res.driver)).catch(() => {});
      }
    } catch (err) {
      const cached = await getCachedDriverProfile<DriverProfile>();
      if (cached) {
        setDriver(cached);
      } else {
        setProfileLoadError((err as Error).message || 'تعذر تحميل ملف المندوب، يرجى المحاولة مجدداً.');
      }
    }
  }, []);

  useEffect(() => {
    const refreshFromDeepLink = (url: string | null) => {
      if (!url || !url.startsWith('wesaldriver://')) return;
      getStoredToken()
        .then((tok) => {
          if (tok) void loadDriverProfile();
        })
        .catch(() => {});
    };
    Linking.getInitialURL().then(refreshFromDeepLink).catch(() => {});
    const sub = Linking.addEventListener('url', (event) => refreshFromDeepLink(event.url));
    return () => sub.remove();
  }, [loadDriverProfile]);

  useEffect(() => {
    I18nManager.allowRTL(true);
    let mounted = true;
    (async () => {
      try {
        const [savedTheme, savedLang, token, cachedUser, cachedDriver] = await Promise.all([
          AsyncStorage.getItem(THEME_PREF_KEY).catch(() => null),
          AsyncStorage.getItem(LANG_PREF_KEY).catch(() => null),
          getStoredToken(),
          getCachedUser<AuthUser>(),
          getCachedDriverProfile<DriverProfile>(),
        ]);
        if (mounted) {
          if (savedTheme === 'light' || savedTheme === 'dark') setThemeMode(savedTheme);
          if (savedLang === 'ar' || savedLang === 'en') setLang(savedLang);
          if (cachedUser && cachedUser.roleCode === 'DRIVER' && token) {
            setActiveCacheUserId(cachedUser.id);
            setUser(cachedUser);
            if (cachedDriver && cachedDriver.userId === cachedUser.id) {
              setDriver(cachedDriver);
            }
          }
          // Render immediately without blocking on remote network latency
          setBooting(false);
        }

        // Background non-blocking session check, profile refresh & zones preload
        if (token) {
          apiRequest<{ authenticated: boolean; user: AuthUser | null }>('/api/auth/session', { timeoutMs: 5000, retries: 0 })
            .then(async (session) => {
              if (session.authenticated && session.user && session.user.roleCode === 'DRIVER') {
                await setCachedUser(JSON.stringify(session.user));
                if (mounted) setUser(session.user);
                loadDriverProfile().catch(() => {});
              } else {
                await setStoredToken(null);
                await setCachedUser(null);
                await setCachedDriverProfile(null);
                if (mounted) {
                  setUser(null);
                  setDriver(null);
                }
              }
            })
            .catch(() => {
              if (cachedUser && !cachedDriver) {
                loadDriverProfile().catch(() => {});
              }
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
    setActiveCacheUserId(u.id);
    setUser(u);
    setDriver(null);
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
    setActiveCacheUserId(null);
    await invalidateApiCache();
    await setStoredToken(null);
    await setCachedUser(null);
    await setCachedDriverProfile(null);
    setUser(null);
    setDriver(null);
    setProfileLoadError('');
    setSessionEpoch((n) => n + 1);
  };

  return (
    <SafeAreaProvider>
      {booting ? (
        <View style={[styles.bootWrap, { backgroundColor: theme.obsidian }]}>
          <ActivityIndicator size="large" color={theme.goldBright} />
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
        <View style={[styles.bootWrap, { backgroundColor: theme.obsidian, padding: 24 }]}>
          {profileLoadError ? (
            <>
              <Text style={[styles.bootText, { color: theme.danger, textAlign: 'center' }]}>{profileLoadError}</Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                <Pressable onPress={loadDriverProfile} style={[styles.actionBtn, { backgroundColor: theme.gold }]}>
                  <Text style={{ color: '#101216', fontWeight: '800', fontSize: 13 }}>
                    {lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
                  </Text>
                </Pressable>
                <Pressable onPress={handleLogout} style={[styles.actionBtn, { borderColor: theme.borderStrong, borderWidth: 1 }]}>
                  <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 13 }}>
                    {lang === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}
                  </Text>
                </Pressable>
              </View>
            </>
          ) : (
            <ActivityIndicator size="large" color={theme.goldBright} />
          )}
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
        <View style={{ flex: 1 }}>
          {justApprovedBanner ? (
            <View style={styles.approvedBanner}>
              <Text style={styles.approvedBannerText}>
                {lang === 'ar'
                  ? '✓ تم اعتماد حسابك كمندوب بنجاح! يمكنك الآن الاتصال واستقبال طلبات التوصيل.'
                  : '✓ Your courier account is approved! You can now go online and accept deliveries.'}
              </Text>
              <Pressable onPress={() => setJustApprovedBanner(false)} style={styles.approvedCloseBtn}>
                <Text style={styles.approvedCloseText}>{lang === 'ar' ? 'إغلاق' : 'Dismiss'}</Text>
              </Pressable>
            </View>
          ) : null}
          <DriverWorkspace
            key={`drv-ws-${sessionEpoch}-${user.id}`}
            user={user}
            driver={driver}
            lang={lang}
            themeMode={themeMode}
            onToggleTheme={toggleTheme}
            onToggleLang={toggleLang}
            onDriverUpdated={(next) => {
              setDriver(next);
              setCachedDriverProfile(JSON.stringify(next)).catch(() => {});
            }}
            onUserUpdated={setUser}
            onLogout={handleLogout}
          />
        </View>
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  bootWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  bootText: { fontSize: 14, fontWeight: '700' },
  actionBtn: { paddingVertical: 10, paddingHorizontal: 18, borderRadius: 12 },
  approvedBanner: {
    backgroundColor: '#15803D',
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  approvedBannerText: { flex: 1, color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  approvedCloseBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.2)' },
  approvedCloseText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
});
