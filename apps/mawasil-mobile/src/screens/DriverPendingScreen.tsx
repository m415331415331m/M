import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ShieldAlert, UploadCloud, RefreshCw, LogOut } from 'lucide-react-native';
import { mobileApi } from '../api/client';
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

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View style={[styles.statusCard, isRejected && styles.rejectedCard]}>
        <View style={styles.statusHeader}>
          <ShieldAlert color={isRejected ? '#FCA5A5' : '#D4AF37'} size={24} />
          <Text style={styles.statusTitle}>
            {isRejected
              ? t('حساب المندوب مرفوض — يرجى استكمال الوثائق', 'Driver Account Rejected — Action Required')
              : t('بانتظار مراجعة واعتماد الإدارة', 'Account Pending KYC Approval')}
          </Text>
        </View>
        <Text style={styles.statusDesc}>
          {isRejected
            ? t(
                'تم رفض طلب التفعيل من إدارة العمليات. يرجى إعادة رفع مستندات واضحة أو التواصل مع الدعم.',
                'Your onboarding request was rejected. Re-upload clear KYC documents or contact operations support.',
              )
            : t(
                'لا يمكنك استقبال طلبات التوصيل أو تفعيل حالة الاتصال إلا بعد رفع وثائق الهوية والمركبة واعتمادها من إدارة العمليات.',
                'Dispatch offers and online shifts remain locked until your identity and vehicle documents are verified by Operations Admin.',
              )}
        </Text>
        <Text style={styles.metaLine}>
          {user.fullName} · {driver.vehicleType} ({driver.plateNumber || '—'})
        </Text>
        <Text style={styles.metaBadge}>
          {t('حالة التحقق الحالية', 'Current KYC Status')}: {driver.verificationStatus}
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>{t('رفع مستندات التوثيق (KYC)', 'Upload KYC Verification Documents')}</Text>
        <View style={styles.docTypeRow}>
          {[
            { id: 'NATIONAL_ID' as const, ar: 'الهوية الوطنية', en: 'National ID' },
            { id: 'DRIVING_LICENSE' as const, ar: 'رخصة القيادة', en: 'Driving License' },
            { id: 'VEHICLE_REGISTRATION' as const, ar: 'استمارة المركبة', en: 'Vehicle Reg.' },
          ].map((dt) => (
            <Pressable
              key={dt.id}
              onPress={() => setDocType(dt.id)}
              style={[styles.typeBtn, docType === dt.id && styles.typeBtnActive]}
            >
              <Text style={[styles.typeText, docType === dt.id && styles.typeTextActive]}>
                {isAr ? dt.ar : dt.en}
              </Text>
            </Pressable>
          ))}
        </View>

        <Pressable disabled={uploading} onPress={uploadKycDoc} style={styles.goldBtn}>
          <UploadCloud color="#0D0E11" size={18} />
          <Text style={styles.goldBtnText}>
            {uploading ? t('جاري الرفع...', 'Uploading...') : t('اختيار ورفع صورة المستند', 'Pick & Upload Document')}
          </Text>
        </Pressable>

        {docs.length === 0 ? (
          <Text style={styles.muted}>{t('لم تقم برفع أي مستندات بعد.', 'No documents uploaded yet.')}</Text>
        ) : (
          docs.map((d) => (
            <View key={d.id} style={styles.docRow}>
              <Text style={styles.docName}>{d.docType}</Text>
              <Text style={styles.docStatus}>{d.status}</Text>
            </View>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>{t('استفسار أو مراسلة الإدارة', 'Contact Operations Support')}</Text>
        <TextInput
          value={supportForm.subject}
          onChangeText={(v) => setSupportForm({ ...supportForm, subject: v })}
          placeholder={t('الموضوع', 'Subject')}
          placeholderTextColor="#9CA3AF"
          style={styles.input}
        />
        <TextInput
          value={supportForm.message}
          onChangeText={(v) => setSupportForm({ ...supportForm, message: v })}
          placeholder={t('تفاصيل الرسالة', 'Message')}
          placeholderTextColor="#9CA3AF"
          style={styles.input}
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
          style={styles.outlineBtn}
        >
          <Text style={styles.outlineBtnText}>{t('إرسال تذكرة دعم', 'Send Ticket')}</Text>
        </Pressable>
      </View>

      <View style={styles.actionsRow}>
        <Pressable onPress={() => onReload()} style={[styles.goldBtn, { flex: 1 }]}>
          <RefreshCw color="#0D0E11" size={16} />
          <Text style={styles.goldBtnText}>{t('تحديث حالة الاعتماد', 'Refresh Status')}</Text>
        </Pressable>
        <Pressable onPress={() => onSignOut()} style={[styles.rejectBtn, { flex: 1 }]}>
          <LogOut color="#FCA5A5" size={16} />
          <Text style={styles.rejectBtnText}>{t('تسجيل الخروج', 'Sign Out')}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#0D0E11' },
  content: { padding: 16, gap: 14 },
  statusCard: {
    backgroundColor: '#1B1A14',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#C59B27',
    padding: 16,
    gap: 8,
  },
  rejectedCard: { backgroundColor: '#2A1215', borderColor: '#EF4444' },
  statusHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  statusTitle: { color: '#FAF9F7', fontSize: 16, fontWeight: '700', flex: 1 },
  statusDesc: { color: '#D1D5DB', fontSize: 13, lineHeight: 20 },
  metaLine: { color: '#9CA3AF', fontSize: 12 },
  metaBadge: { color: '#D4AF37', fontSize: 13, fontWeight: '700' },
  card: {
    backgroundColor: '#16181D',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#272A33',
    padding: 16,
    gap: 10,
  },
  cardTitle: { color: '#FAF9F7', fontSize: 15, fontWeight: '700' },
  muted: { color: '#9CA3AF', fontSize: 12 },
  docTypeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typeBtn: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#374151',
    justifyContent: 'center',
  },
  typeBtnActive: { borderColor: '#D4AF37', backgroundColor: '#242014' },
  typeText: { color: '#D1D5DB', fontSize: 12, fontWeight: '600' },
  typeTextActive: { color: '#D4AF37', fontWeight: '700' },
  docRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#23262E',
  },
  docName: { color: '#FAF9F7', fontSize: 13, fontWeight: '600' },
  docStatus: { color: '#D4AF37', fontSize: 12, fontWeight: '700' },
  input: {
    minHeight: 46,
    backgroundColor: '#0D0E11',
    borderWidth: 1,
    borderColor: '#374151',
    borderRadius: 10,
    paddingHorizontal: 12,
    color: '#FAF9F7',
    fontSize: 13,
  },
  goldBtn: {
    minHeight: 46,
    backgroundColor: '#C59B27',
    borderRadius: 10,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  goldBtnText: { color: '#0D0E11', fontSize: 13, fontWeight: '700' },
  outlineBtn: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#4B5563',
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  outlineBtnText: { color: '#FAF9F7', fontSize: 13, fontWeight: '600' },
  rejectBtn: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: '#EF4444',
    borderRadius: 10,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  rejectBtnText: { color: '#FCA5A5', fontSize: 13, fontWeight: '700' },
  actionsRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
});
