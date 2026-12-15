import React, { useState } from 'react';
import { ImageBackground, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { CheckCircle2, FileText, LogOut, RefreshCw, Send, ShieldAlert, UploadCloud } from 'lucide-react-native';
import { mobileApi } from '../api/client';
import { PALETTE, UI_IMAGES } from '../theme';
import { AuthUser, DriverDocument, DriverProfile, Lang } from '../types';

interface DriverPendingScreenProps {
  lang: Lang;
  user: AuthUser;
  driver: DriverProfile;
  docs: DriverDocument[];
  onReload: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onMessage: (msg: string) => void;
}

export function DriverPendingScreen({
  lang,
  user,
  driver,
  docs,
  onReload,
  onSignOut,
  onMessage,
}: DriverPendingScreenProps) {
  const isAr = lang === 'ar';
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const textAlign = isAr ? 'right' : 'left';
  const rowDir = isAr ? 'row-reverse' : 'row';

  const [docType, setDocType] = useState<'NATIONAL_ID' | 'DRIVING_LICENSE' | 'VEHICLE_REGISTRATION'>('NATIONAL_ID');
  const [uploading, setUploading] = useState(false);
  const [supportForm, setSupportForm] = useState({ subject: '', message: '' });

  const uploadKycDoc = async () => {
    if (uploading) return;
    setUploading(true);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        onMessage(t('يرجى السماح بصلاحية الوصول للصور لرفع مستندات الهوية', 'Media library permission is required'));
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.75,
        base64: true,
      });
      if (result.canceled || !result.assets?.[0]?.base64) return;

      const asset = result.assets[0];
      const uploaded = await mobileApi<{ fileUrl: string }>('/api/uploads', {
        method: 'POST',
        body: {
          filename: asset.fileName || `${docType.toLowerCase()}.jpg`,
          dataBase64: asset.base64,
          entityType: 'DRIVER_KYC',
        },
      });
      await mobileApi('/api/driver/documents', {
        method: 'POST',
        body: { docType, fileUrl: uploaded.fileUrl },
      });
      await onReload();
      onMessage(t('تم رفع المستند بنجاح وسيتم مراجعته من الإدارة', 'KYC document uploaded for review'));
    } catch (err) {
      onMessage((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const isRejected = driver.verificationStatus === 'REJECTED';
  const requiredDocs = [
    { id: 'NATIONAL_ID' as const, ar: 'الهوية الوطنية', en: 'National ID' },
    { id: 'DRIVING_LICENSE' as const, ar: 'رخصة القيادة', en: 'Driving License' },
    { id: 'VEHICLE_REGISTRATION' as const, ar: 'استمارة المركبة', en: 'Vehicle Registration' },
  ];

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <ImageBackground
        source={UI_IMAGES.courierCockpit}
        resizeMode="cover"
        style={styles.heroCard}
        imageStyle={{ borderRadius: 20 }}
      >
        <View style={[styles.heroScrim, isRejected && styles.rejectedScrim]}>
          <View style={[styles.statusHeader, { flexDirection: rowDir }]}>
            <View style={[styles.alertCircle, isRejected && { backgroundColor: '#451A1A' }]}>
              <ShieldAlert color={isRejected ? '#FCA5A5' : PALETTE.gold} size={22} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.statusTitle, { textAlign }]}>
                {isRejected
                  ? t('حساب المندوب مرفوض — يرجى تصحيح الوثائق', 'KYC Rejected — Re-submission Required')
                  : t('بانتظار مراجعة واعتماد الإدارة', 'Pending Operations KYC Approval')}
              </Text>
              <Text style={[styles.metaLine, { textAlign }]}>
                {user.fullName} · {driver.vehicleType} ({driver.plateNumber || '—'})
              </Text>
            </View>
          </View>

          <Text style={[styles.statusDesc, { textAlign }]}>
            {isRejected
              ? t(
                  'تم رفض طلب التفعيل من إدارة العمليات. يرجى إعادة رفع مستندات واضحة أو مراسلة الدعم.',
                  'Your onboarding was declined. Re-upload clear KYC documents or contact support.',
                )
              : t(
                  'تبقى عروض التوصيل وحالة الاتصال مقفلة أمنياً حتى يتم التحقق من هويتك ورخصة القيادة واعتماد الحساب.',
                  'Dispatch offers and online shifts remain locked until Operations Admin verifies your identity documents.',
                )}
          </Text>

          <View style={[styles.kycPillRow, { flexDirection: rowDir }]}>
            <Text style={styles.metaBadge}>
              {t('الحالة الحالية', 'Current Status')}: {driver.verificationStatus}
            </Text>
          </View>
        </View>
      </ImageBackground>

      {/* Checklist & Upload Card */}
      <View style={styles.card}>
        <Text style={[styles.cardTitle, { textAlign }]}>{t('قائمة وثائق التوثيق المطلوبة (KYC)', 'Required Verification Documents')}</Text>

        <View style={{ gap: 8 }}>
          {requiredDocs.map((item) => {
            const matched = docs.find((d) => d.docType === item.id);
            const active = docType === item.id;
            const approved = matched?.status === 'APPROVED';

            return (
              <Pressable
                key={item.id}
                onPress={() => setDocType(item.id)}
                style={[styles.docChecklistRow, active && styles.docChecklistRowActive, { flexDirection: rowDir }]}
              >
                <View style={[styles.docLeft, { flexDirection: rowDir }]}>
                  {approved ? (
                    <CheckCircle2 color={PALETTE.emerald} size={18} />
                  ) : (
                    <FileText color={active ? PALETTE.gold : '#9CA3AF'} size={18} />
                  )}
                  <Text style={[styles.docName, active && { color: PALETTE.gold }]}>
                    {isAr ? item.ar : item.en}
                  </Text>
                </View>
                <Text style={[styles.docStatus, approved && { color: '#34D399' }]}>
                  {matched ? matched.status : t('مطلوب الرفع', 'Missing')}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Pressable disabled={uploading} onPress={uploadKycDoc} style={[styles.goldBtn, { flexDirection: rowDir }]}>
          <UploadCloud color={PALETTE.obsidian} size={18} />
          <Text style={styles.goldBtnText}>
            {uploading
              ? t('جاري رفع الصورة للخادم...', 'Uploading Document...')
              : t('اختيار ورفع صورة المستند المحدد', 'Pick & Upload Selected Document')}
          </Text>
        </Pressable>
      </View>

      {/* Support Ticket */}
      <View style={styles.card}>
        <Text style={[styles.cardTitle, { textAlign }]}>{t('مراسلة إدارة العمليات', 'Contact Operations Support')}</Text>
        <TextInput
          value={supportForm.subject}
          onChangeText={(v) => setSupportForm({ ...supportForm, subject: v })}
          placeholder={t('الموضوع', 'Subject')}
          placeholderTextColor="#9CA3AF"
          style={[styles.input, { textAlign }]}
        />
        <TextInput
          value={supportForm.message}
          onChangeText={(v) => setSupportForm({ ...supportForm, message: v })}
          placeholder={t('تفاصيل الاستفسار', 'Message details')}
          placeholderTextColor="#9CA3AF"
          style={[styles.input, { textAlign }]}
        />
        <Pressable
          onPress={async () => {
            try {
              await mobileApi('/api/support/tickets', { method: 'POST', body: supportForm });
              setSupportForm({ subject: '', message: '' });
              onMessage(t('تم إرسال الرسالة لإدارة العمليات', 'Support ticket sent'));
            } catch (err) {
              onMessage((err as Error).message);
            }
          }}
          style={[styles.outlineBtn, { flexDirection: rowDir, gap: 8 }]}
        >
          <Send color="#FAF9F7" size={15} />
          <Text style={styles.outlineBtnText}>{t('إرسال تذكرة دعم', 'Send Support Ticket')}</Text>
        </Pressable>
      </View>

      <View style={[styles.actionsRow, { flexDirection: rowDir }]}>
        <Pressable onPress={() => onReload()} style={[styles.goldBtn, { flex: 1, flexDirection: rowDir }]}>
          <RefreshCw color={PALETTE.obsidian} size={16} />
          <Text style={styles.goldBtnText}>{t('تحديث حالة الاعتماد', 'Refresh Status')}</Text>
        </Pressable>
        <Pressable onPress={() => onSignOut()} style={[styles.rejectBtn, { flex: 1, flexDirection: rowDir }]}>
          <LogOut color="#FCA5A5" size={16} />
          <Text style={styles.rejectBtnText}>{t('تسجيل الخروج', 'Sign Out')}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: PALETTE.obsidian },
  content: { padding: 14, gap: 14, paddingBottom: 28 },
  heroCard: { minHeight: 196, borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: PALETTE.goldBtn },
  heroScrim: {
    flex: 1,
    backgroundColor: 'rgba(13, 14, 17, 0.80)',
    padding: 16,
    gap: 10,
    justifyContent: 'space-between',
  },
  rejectedScrim: { backgroundColor: 'rgba(42, 16, 18, 0.88)' },
  statusHeader: { alignItems: 'center', gap: 12 },
  alertCircle: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#252114',
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statusTitle: { color: '#FAF9F7', fontSize: 16, fontWeight: '800' },
  metaLine: { color: '#D1D5DB', fontSize: 12, marginTop: 2 },
  statusDesc: { color: '#D1D5DB', fontSize: 12, lineHeight: 19 },
  kycPillRow: { alignItems: 'center' },
  metaBadge: { color: PALETTE.gold, fontSize: 12, fontWeight: '800' },
  card: {
    backgroundColor: PALETTE.obsidianSurface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: PALETTE.obsidianBorder,
    padding: 16,
    gap: 12,
  },
  cardTitle: { color: '#FAF9F7', fontSize: 15, fontWeight: '800' },
  docChecklistRow: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#2D313C',
    backgroundColor: '#111318',
    paddingHorizontal: 12,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  docChecklistRowActive: { borderColor: PALETTE.goldBtn, backgroundColor: '#1E1B12' },
  docLeft: { alignItems: 'center', gap: 10 },
  docName: { color: '#FAF9F7', fontSize: 13, fontWeight: '700' },
  docStatus: { color: PALETTE.gold, fontSize: 11, fontWeight: '800' },
  input: {
    minHeight: 46,
    backgroundColor: PALETTE.obsidian,
    borderWidth: 1,
    borderColor: '#374151',
    borderRadius: 12,
    paddingHorizontal: 12,
    color: '#FAF9F7',
    fontSize: 13,
  },
  goldBtn: {
    minHeight: 48,
    backgroundColor: PALETTE.goldBtn,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  goldBtnText: { color: PALETTE.obsidian, fontSize: 13, fontWeight: '800' },
  outlineBtn: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: '#4B5563',
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  outlineBtnText: { color: '#FAF9F7', fontSize: 13, fontWeight: '700' },
  rejectBtn: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#EF4444',
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  rejectBtnText: { color: '#FCA5A5', fontSize: 13, fontWeight: '800' },
  actionsRow: { gap: 10, marginBottom: 10 },
});
