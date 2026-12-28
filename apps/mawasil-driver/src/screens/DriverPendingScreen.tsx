import React, { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActivityIndicator, AppState, Linking, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { apiRequest, subscribeConnectionState, subscribeRealtimeEvents, type RealtimeConnectionState } from '../api/client';
import {
  SUPPORT_ATTRIBUTION_AR,
  SUPPORT_ATTRIBUTION_EN,
  SUPPORT_PHONE,
  SUPPORT_TEL,
  getThemeColors,
  type ThemeMode,
} from '../theme';
import type { AuthUser, DriverDocumentItem, DriverProfile } from '../types';

interface DriverPendingScreenProps {
  user: AuthUser;
  driver: DriverProfile;
  lang: 'ar' | 'en';
  themeMode: ThemeMode;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onRefreshProfile: () => Promise<void>;
  onLogout: () => Promise<void>;
}

export function DriverPendingScreen({
  user,
  driver,
  lang,
  themeMode,
  onToggleTheme,
  onToggleLang,
  onRefreshProfile,
  onLogout,
}: DriverPendingScreenProps) {
  const isAr = lang === 'ar';
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const c = getThemeColors(themeMode);

  const [docs, setDocs] = useState<DriverDocumentItem[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [uploadingType, setUploadingType] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [connState, setConnState] = useState<RealtimeConnectionState>('connecting');

  const loadDocs = useCallback(async () => {
    try {
      const res = await apiRequest<{ documents: DriverDocumentItem[] }>('/api/driver/documents', { swr: false });
      setDocs(res.documents ?? []);
      setErr((prev) => (prev.startsWith('تعذر تحميل الوثائق') || prev.startsWith('Could not load documents') ? '' : prev));
    } catch (e) {
      setErr(
        isAr
          ? `تعذر تحميل الوثائق بسبب مشكلة في الشبكة: ${(e as Error)?.message || ''}`
          : `Could not load documents due to a network issue: ${(e as Error)?.message || ''}`,
      );
    } finally {
      setLoadingDocs(false);
    }
  }, [isAr]);

  useEffect(() => {
    loadDocs();
    AsyncStorage.getItem('wesal_driver_pending_upload_warn')
      .then((raw) => {
        if (!raw) return;
        const types = JSON.parse(raw) as string[];
        if (Array.isArray(types) && types.length > 0) {
          setErr(
            isAr
              ? `تعذر رفع بعض الوثائق تلقائياً أثناء التسجيل (${types.join(', ')}). يرجى إعادة رفعها أدناه ليتم اعتمادك.`
              : `Some documents failed during sign-up (${types.join(', ')}). Please re-upload them below for verification.`,
          );
        }
      })
      .catch(() => {});
  }, [loadDocs, isAr]);

  useEffect(() => {
    return subscribeConnectionState(setConnState);
  }, []);

  // Real-time unlock the instant Admin approves the driver or reviews a document
  useEffect(() => {
    const unsub = subscribeRealtimeEvents((eventName, payload) => {
      if (
        (eventName === 'session:revoked' || (eventName === 'user:updated' && payload?.isActive === false)) &&
        Number(payload?.userId) === user.id
      ) {
        void onLogout();
        return;
      }
      if (eventName === 'kyc:updated' || eventName === 'notification:created' || eventName === 'user:updated') {
        void loadDocs();
        void onRefreshProfile();
      }
    }, () => {
      void loadDocs();
      void onRefreshProfile();
    });
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      void onRefreshProfile();
      void loadDocs();
    }, 5000);
    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void onRefreshProfile();
        void loadDocs();
      }
    });
    return () => {
      unsub();
      clearInterval(timer);
      appSub.remove();
    };
  }, [loadDocs, onRefreshProfile, user.id, onLogout]);

  const pickAndUpload = async (
    docType: 'NATIONAL_ID' | 'PERSONAL_PHOTO' | 'DRIVER_LICENSE' | 'VEHICLE_REG',
    source: 'camera' | 'gallery' = 'gallery',
  ) => {
    setErr('');
    setMsg('');
    const perm =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setErr(
        source === 'camera'
          ? t('يرجى السماح بصلاحية الكاميرا لتصوير الوثيقة.', 'Please grant camera access to photograph documents.')
          : t('يرجى السماح بالوصول للصور لاختيار الوثيقة.', 'Please grant photo library access to attach documents.'),
      );
      return;
    }
    const picked =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], base64: true, quality: 0.7 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.7 });
    if (picked.canceled || !picked.assets?.[0]?.base64) return;

    setUploadingType(docType);
    try {
      const up = await apiRequest<{ fileUrl: string }>('/api/uploads', {
        method: 'POST',
        body: {
          filename: `${docType.toLowerCase()}-${Date.now()}.jpg`,
          dataBase64: picked.assets[0].base64,
          entityType: 'DRIVER',
        },
      });
      await apiRequest('/api/driver/documents', {
        method: 'POST',
        body: { docType, fileUrl: up.fileUrl },
      });
      setMsg(t('تم رفع الوثيقة بنجاح وأُرسلت فوراً للمراجعة والاعتماد.', 'Document uploaded and sent immediately for Admin KYC review.'));
      await AsyncStorage.removeItem('wesal_driver_pending_upload_warn').catch(() => {});
      await loadDocs();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setUploadingType(null);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: c.headerBg }]} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={c.headerBg} translucent={false} />
      <View style={styles.header}>
        <View style={styles.headerControls}>
          <Pressable onPress={onToggleLang} style={styles.pillBtn}>
            <Text style={styles.pillBtnText}>{isAr ? 'EN' : 'عربي'}</Text>
          </Pressable>
          <Pressable onPress={onToggleTheme} style={styles.pillBtn}>
            <Text style={styles.pillBtnText}>{themeMode === 'dark' ? '☀️' : '🌙'}</Text>
          </Pressable>
        </View>
        <View style={{ alignItems: isAr ? 'flex-end' : 'flex-start' }}>
          <Text style={[styles.brand, { color: c.goldBright }]}>{t('وِصَال للمندوب | التوثيق', 'WESAL DRIVER · KYC')}</Text>
          <Text style={styles.sub}>{user.fullName}</Text>
        </View>
      </View>

      {connState === 'polling' || connState === 'offline' ? (
        <View style={{ backgroundColor: c.warningBg, borderBottomWidth: 1, borderBottomColor: c.border, paddingHorizontal: 14, paddingVertical: 8 }}>
          <Text style={{ color: c.warning, fontSize: 11, fontWeight: '700', textAlign: 'center' }}>
            {connState === 'offline'
              ? t('انقطاع مؤقت في الشبكة — نعيد المحاولة تلقائياً.', 'Connection lost — retrying automatically.')
              : t('اتصال متقطع — يتم تحديث حالة الاعتماد احتياطياً كل 12 ثانية.', 'Unstable connection — checking approval status every 12s.')}
          </Text>
        </View>
      ) : null}

      <ScrollView style={[styles.scroll, { backgroundColor: c.bg }]} contentContainerStyle={styles.scrollPad}>
        <View style={[styles.statusCard, { backgroundColor: c.panel, borderColor: c.gold }]}>
          <Text
            style={[
              styles.statusTag,
              {
                color:
                  driver.verificationStatus === 'REJECTED' || driver.verificationStatus === 'SUSPENDED'
                    ? c.danger
                    : c.warning,
              },
            ]}
          >
            {driver.verificationStatus === 'REJECTED'
              ? t('مرفوض — يرجى إعادة رفع الوثائق', 'KYC Rejected — Please re-upload')
              : driver.verificationStatus === 'SUSPENDED'
                ? t('تم تعليق الحساب مؤقتاً — يرجى التواصل مع الإدارة', 'Account Temporarily Suspended — Contact Operations')
                : driver.verificationStatus === 'NEEDS_MORE_INFO' || driver.verificationStatus === 'NEEDS_INFO'
                  ? t('مطلوب استكمال أو تعديل بعض الوثائق', 'More Info / Updated Documents Needed')
                  : t('قيد المراجعة والاعتماد من الإدارة', 'Pending Admin Verification')}
          </Text>
          <Text style={[styles.title, { color: c.ink }]}>{t('توثيق حساب الكابتن الميداني', 'Driver Fleet Onboarding Verification')}</Text>
          <Text style={[styles.desc, { color: c.muted }]}>
            {t(
              'بعد رفع صور الهوية الوطنية ورخصة القيادة واستمارة المركبة واعتمادها من مركز العمليات، ستفتح لك شاشة استقبال الطلبات مباشرة.',
              'Upload your National ID, Driver License, and Vehicle Registration. Dispatch Radar unlocks immediately once approved by Operations.',
            )}
          </Text>
          <Text style={[styles.meta, { color: c.goldTextOnBg }]}>
            {driver.vehicleType} · {driver.plateNumber || '—'}
          </Text>
        </View>

        {err ? <Text style={[styles.errText, { color: c.danger, backgroundColor: c.dangerBg }]}>{err}</Text> : null}
        {msg ? <Text style={[styles.okText, { color: c.success, backgroundColor: c.successBg }]}>{msg}</Text> : null}

        <View style={[styles.card, { backgroundColor: c.panel, borderColor: c.border }]}>
          <Text style={[styles.cardTitle, { color: c.ink }]}>{t('وثائق التوثيق المطلوبة (KYC)', 'Required Verification Documents')}</Text>
          {(
            [
              { type: 'NATIONAL_ID', ar: 'صورة الهوية الوطنية', en: 'National ID Photo' },
              { type: 'PERSONAL_PHOTO', ar: 'الصورة الشخصية للمندوب', en: 'Personal Portrait Photo' },
              { type: 'DRIVER_LICENSE', ar: 'رخصة القيادة السارية', en: 'Valid Driving License' },
              { type: 'VEHICLE_REG', ar: 'استمارة / ملكية المركبة', en: 'Vehicle Registration' },
            ] as const
          ).map((item) => {
            const matches = docs.filter((d) => String(d.docType || '').toUpperCase() === item.type);
            const uploaded = matches.length > 0
              ? [...matches].sort((a, b) => Number(b.id || 0) - Number(a.id || 0))[0]
              : undefined;
            const statusLabel = uploaded
              ? uploaded.status === 'APPROVED'
                ? t('مقبول ✓', 'Approved ✓')
                : uploaded.status === 'REJECTED'
                  ? t('مرفوض — أعد الرفع', 'Rejected — Re-upload')
                  : uploaded.status === 'NEEDS_INFO' || uploaded.status === 'NEEDS_MORE_INFO'
                    ? t('مطلوب إعادة رفع نسخة أوضح', 'Update Needed')
                    : t('قيد المراجعة', 'Pending Review')
              : t('لم يتم الرفع بعد', 'Not uploaded yet');
            const statusColor = !uploaded
              ? c.muted
              : uploaded.status === 'APPROVED'
                ? c.success
                : uploaded.status === 'REJECTED'
                  ? c.danger
                  : c.warning;
            return (
              <View key={item.type} style={[styles.docRow, { borderTopColor: c.border }]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.docLabel, { color: c.ink }]}>{isAr ? item.ar : item.en}</Text>
                  <Text style={[styles.subDark, { color: statusColor, fontWeight: uploaded ? '700' : '400' }]}>
                    {uploaded ? `${t('الحالة:', 'Status:')} ${statusLabel}` : statusLabel}
                  </Text>
                  {uploaded?.reviewNote ? (
                    <Text style={{ color: c.warning, fontSize: 11 }}>{t('ملاحظة الإدارة:', 'Note:')} {uploaded.reviewNote}</Text>
                  ) : null}
                </View>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Pressable
                    onPress={() => pickAndUpload(item.type, 'camera')}
                    disabled={uploadingType === item.type}
                    style={[styles.goldBtn, { backgroundColor: c.gold }]}
                  >
                    {uploadingType === item.type ? (
                      <ActivityIndicator color={c.obsidian} />
                    ) : (
                      <Text style={[styles.goldBtnText, { color: c.obsidian }]}>📷 {t('تصوير', 'Camera')}</Text>
                    )}
                  </Pressable>
                  <Pressable
                    onPress={() => pickAndUpload(item.type, 'gallery')}
                    disabled={uploadingType === item.type}
                    style={[styles.goldBtn, { backgroundColor: c.panelAlt, borderWidth: 1, borderColor: c.borderStrong }]}
                  >
                    <Text style={[styles.goldBtnText, { color: c.ink }]}>{uploaded ? t('تحديث', 'Replace') : t('معرض', 'Gallery')}</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
          {loadingDocs ? <ActivityIndicator color={c.gold} /> : null}
        </View>

        <View style={[styles.card, { backgroundColor: c.panel, borderColor: c.border }]}>
          <Text style={[styles.cardTitle, { color: c.goldTextOnBg }]}>{t('دعم الكباتن والتواصل المباشر', 'Fleet Support Contact')}</Text>
          <Text style={[styles.subDark, { color: c.muted }]}>{isAr ? SUPPORT_ATTRIBUTION_AR : SUPPORT_ATTRIBUTION_EN}</Text>
          <Pressable onPress={() => Linking.openURL(SUPPORT_TEL).catch(() => {})} style={[styles.callBtn, { borderColor: c.gold }]}>
            <Text style={{ color: c.ink, fontSize: 12, fontWeight: '700' }}>📞 {SUPPORT_PHONE}</Text>
          </Pressable>
        </View>

        <Pressable onPress={onRefreshProfile} style={[styles.refreshBtn, { backgroundColor: c.gold }]}>
          <Text style={[styles.refreshBtnText, { color: c.obsidian }]}>{t('تحديث حالة الاعتماد الآن', 'Check Approval Status Now')}</Text>
        </Pressable>

        <Pressable onPress={onLogout} style={[styles.logoutBtn, { backgroundColor: c.dangerBg }]}>
          <Text style={[styles.logoutBtnText, { color: c.danger }]}>{t('تسجيل الخروج', 'Sign Out')}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  header: {
    backgroundColor: '#14171F',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? 8 : 4,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#232836',
  },
  headerControls: { flexDirection: 'row', gap: 8 },
  pillBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: '#1D222D', borderWidth: 1, borderColor: '#374151' },
  pillBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  brand: { fontSize: 15, fontWeight: '800' },
  sub: { color: '#A3A8B4', fontSize: 11 },
  subDark: { fontSize: 12 },
  scroll: { flex: 1 },
  scrollPad: { padding: 16, gap: 14 },
  statusCard: { borderRadius: 18, padding: 16, borderWidth: 1, gap: 8 },
  statusTag: { fontSize: 12, fontWeight: '800' },
  title: { fontSize: 18, fontWeight: '800' },
  desc: { fontSize: 13, lineHeight: 20 },
  meta: { fontSize: 12, fontWeight: '700' },
  errText: { padding: 12, borderRadius: 12, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  okText: { padding: 12, borderRadius: 12, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  card: { borderRadius: 16, padding: 14, borderWidth: 1, gap: 10 },
  cardTitle: { fontSize: 15, fontWeight: '800' },
  docRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1 },
  docLabel: { fontSize: 13, fontWeight: '700' },
  goldBtn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10 },
  goldBtnText: { fontSize: 12, fontWeight: '800' },
  callBtn: { borderRadius: 10, borderWidth: 1, paddingVertical: 9, alignItems: 'center' },
  refreshBtn: { borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  refreshBtnText: { fontSize: 14, fontWeight: '800' },
  logoutBtn: { borderRadius: 12, paddingVertical: 13, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(248,113,113,0.4)' },
  logoutBtnText: { fontSize: 13, fontWeight: '800' },
});
