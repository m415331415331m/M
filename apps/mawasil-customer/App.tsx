import React, { useEffect, useState } from 'react';
import { ActivityIndicator, I18nManager, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { apiRequest, getCachedUser, getStoredToken, setCachedUser, setStoredToken } from './src/api/client';
import { AuthGate } from './src/screens/AuthGate';
import { CustomerWorkspace } from './src/screens/CustomerWorkspace';
import { COLORS } from './src/theme';
import type { AuthUser, DeliveryZone } from './src/types';

export default function App() {
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [guestMode, setGuestMode] = useState(false);
  const [zones, setZones] = useState<DeliveryZone[]>([]);

  useEffect(() => {
    I18nManager.allowRTL(true);
    let mounted = true;
    (async () => {
      try {
        const [token, cached] = await Promise.all([getStoredToken(), getCachedUser<AuthUser>()]);
        if (cached && cached.roleCode === 'CUSTOMER' && token) {
          if (mounted) setUser(cached);
        }
        if (token) {
          try {
            const session = await apiRequest<{ authenticated: boolean; user: AuthUser | null }>('/api/auth/session');
            if (session.authenticated && session.user && session.user.roleCode === 'CUSTOMER') {
              await setCachedUser(JSON.stringify(session.user));
              if (mounted) setUser(session.user);
            } else {
              await setStoredToken(null);
              await setCachedUser(null);
              if (mounted) setUser(null);
            }
          } catch {
            // keep cached user if offline while token present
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
  }, []);

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore offline logout
    }
    await setStoredToken(null);
    await setCachedUser(null);
    setUser(null);
    setGuestMode(false);
  };

  return (
    <SafeAreaProvider>
      {booting ? (
        <View style={styles.bootWrap}>
          <ActivityIndicator size="large" color={COLORS.gold} />
          <Text style={styles.bootText}>MAWASIL CUSTOMER · جاري التحميل...</Text>
        </View>
      ) : user || guestMode ? (
        <CustomerWorkspace
          user={user}
          lang={lang}
          onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
          onAuthenticated={(u) => {
            setUser(u);
            setGuestMode(false);
          }}
          onLogout={handleLogout}
        />
      ) : (
        <AuthGate
          lang={lang}
          onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
          onAuthenticated={(u) => setUser(u)}
          zones={zones}
          onGuestBrowse={() => setGuestMode(true)}
        />
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  bootWrap: { flex: 1, backgroundColor: COLORS.obsidian, alignItems: 'center', justifyContent: 'center', gap: 12 },
  bootText: { color: COLORS.goldBright, fontSize: 13, fontWeight: '700' },
});
