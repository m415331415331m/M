import React, { useEffect, useState } from 'react';
import { FlatList, I18nManager, SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

I18nManager.allowRTL(true);

const API_BASE = process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:3000';

interface MerchantSummary {
  id: number;
  nameAr: string;
  nameEn: string;
  type: string;
  ratingAvg: string;
}

export default function App() {
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const [merchants, setMerchants] = useState<MerchantSummary[]>([]);

  useEffect(() => {
    fetch(`${API_BASE}/api/public/catalog`)
      .then((res) => res.json())
      .then((data) => setMerchants(data.merchants ?? []))
      .catch(() => {});
  }, []);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.brand}>{lang === 'ar' ? 'مواصل' : 'MAWASIL'}</Text>
        <TouchableOpacity onPress={() => setLang(lang === 'ar' ? 'en' : 'ar')}>
          <Text style={styles.langBtn}>{lang === 'ar' ? 'English' : 'العربية'}</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={merchants}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.title}>{lang === 'ar' ? item.nameAr : item.nameEn}</Text>
            <Text style={styles.meta}>
              {item.type} · {item.ratingAvg} ★
            </Text>
          </View>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FAF9F6' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E7E5E4',
  },
  brand: { fontSize: 20, fontWeight: '700', color: '#121417' },
  langBtn: { fontSize: 13, fontWeight: '600', color: '#B45309' },
  list: { padding: 16, gap: 12 },
  card: {
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E7E5E4',
  },
  title: { fontSize: 16, fontWeight: '700', color: '#121417' },
  meta: { marginTop: 4, fontSize: 12, color: '#57534E' },
});
