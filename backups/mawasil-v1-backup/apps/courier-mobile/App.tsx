import React, { useEffect, useState } from 'react';
import { SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Location from 'expo-location';

const API_BASE = process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:3000';

export default function App() {
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [isOnline, setIsOnline] = useState(false);

  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return;

      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 15 },
        (loc) => {
          setCoords({ lat: loc.coords.latitude, lng: loc.coords.longitude });
        },
      );
    })();
    return () => {
      sub?.remove();
    };
  }, []);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.brand}>{lang === 'ar' ? 'مواصل — المندوب' : 'MAWASIL Courier'}</Text>
        <TouchableOpacity onPress={() => setLang(lang === 'ar' ? 'en' : 'ar')}>
          <Text style={styles.langBtn}>{lang === 'ar' ? 'English' : 'العربية'}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.card}>
        <Text style={styles.status}>
          {isOnline
            ? lang === 'ar' ? 'متصل لاستقبال الطلبات' : 'Online for Dispatch'
            : lang === 'ar' ? 'غير متصل' : 'Offline'}
        </Text>
        <Text style={styles.coords}>
          {coords ? `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}` : `${API_BASE}`}
        </Text>
        <TouchableOpacity style={styles.btn} onPress={() => setIsOnline((v) => !v)}>
          <Text style={styles.btnText}>
            {lang === 'ar' ? 'تبديل حالة التوفر' : 'Toggle Availability'}
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FAF9F6', padding: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  brand: { fontSize: 18, fontWeight: '700', color: '#121417' },
  langBtn: { fontSize: 13, fontWeight: '600', color: '#B45309' },
  card: { backgroundColor: '#FFF', padding: 20, borderRadius: 12, borderWidth: 1, borderColor: '#E7E5E4' },
  status: { fontSize: 16, fontWeight: '700', color: '#0F766E' },
  coords: { marginTop: 8, fontSize: 12, color: '#57534E' },
  btn: { marginTop: 16, backgroundColor: '#121417', padding: 12, borderRadius: 8, alignItems: 'center' },
  btnText: { color: '#FFF', fontWeight: '600' },
});
