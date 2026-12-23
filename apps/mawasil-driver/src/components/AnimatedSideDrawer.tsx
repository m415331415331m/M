import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  SUPPORT_ATTRIBUTION_AR,
  SUPPORT_ATTRIBUTION_EN,
  SUPPORT_PHONE,
  SUPPORT_TEL,
  SUPPORT_WHATSAPP,
  type DriverThemeColors,
} from '../theme';

export interface DriverDrawerItem {
  id: string;
  label: string;
  subtitle?: string;
  icon: keyof typeof Ionicons.glyphMap;
  active?: boolean;
  badge?: number;
  onPress: () => void;
}

interface AnimatedSideDrawerProps {
  visible: boolean;
  isAr: boolean;
  theme: DriverThemeColors;
  userName: string;
  userSubtitle: string;
  isOnline: boolean;
  stats: Array<{ label: string; value: string }>;
  sections: Array<{ title: string; items: DriverDrawerItem[] }>;
  onClose: () => void;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onToggleOnline: () => void;
  onLogout: () => void;
  soundMuted?: boolean;
  onToggleSound?: () => void;
  onOpenSupport?: () => void;
}

export function AnimatedSideDrawer({
  visible,
  isAr,
  theme,
  userName,
  userSubtitle,
  isOnline,
  stats,
  sections,
  onClose,
  onToggleTheme,
  onToggleLang,
  onToggleOnline,
  onLogout,
  soundMuted = false,
  onToggleSound,
  onOpenSupport,
}: AnimatedSideDrawerProps) {
  const insets = useSafeAreaInsets();
  const screenWidth = Dimensions.get('window').width;
  const drawerWidth = Math.min(278, Math.round(screenWidth * 0.75));
  const offscreenX = isAr ? drawerWidth : -drawerWidth;
  const heroPaddingTop = Platform.OS === 'android' ? 16 : Math.max(insets.top + 10, 16);
  const footerPaddingBottom = Math.max(insets.bottom + 12, Platform.OS === 'android' ? 18 : 24);

  const [rendered, setRendered] = useState(visible);
  const slideAnim = useRef(new Animated.Value(offscreenX)).current;
  const backdropAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      setRendered(true);
      slideAnim.setValue(offscreenX);
      backdropAnim.setValue(0);
      Animated.parallel([
        Animated.spring(slideAnim, {
          toValue: 0,
          useNativeDriver: true,
          damping: 22,
          stiffness: 220,
          mass: 0.9,
        }),
        Animated.timing(backdropAnim, {
          toValue: 1,
          duration: 210,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    } else if (rendered) {
      Animated.parallel([
        Animated.timing(slideAnim, {
          toValue: offscreenX,
          duration: 165,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(backdropAnim, {
          toValue: 0,
          duration: 155,
          useNativeDriver: true,
        }),
      ]).start(() => setRendered(false));
    }
  }, [visible, offscreenX, rendered, slideAnim, backdropAnim]);

  if (!rendered) return null;

  const isDark = theme.mode === 'dark';
  const panelBg = isDark ? '#171B21' : '#FFFFFF';
  const surfaceBg = isDark ? '#1C2128' : '#F6F7F9';
  const divider = isDark ? '#2A313C' : '#E5E7EB';
  const initials = (userName || 'D')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  return (
    <Modal visible={rendered} transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.root}>
        <Animated.View
          style={[
            styles.backdrop,
            {
              backgroundColor: isDark ? 'rgba(6,8,12,0.68)' : 'rgba(11,13,18,0.46)',
              opacity: backdropAnim,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isAr ? 'إغلاق القائمة الجانبية' : 'Close side menu'}
            style={StyleSheet.absoluteFill}
            onPress={onClose}
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.panel,
            {
              width: drawerWidth,
              backgroundColor: panelBg,
              borderColor: divider,
              borderLeftWidth: isAr ? StyleSheet.hairlineWidth : 0,
              borderRightWidth: isAr ? 0 : StyleSheet.hairlineWidth,
              borderTopLeftRadius: isAr ? 22 : 0,
              borderBottomLeftRadius: isAr ? 22 : 0,
              borderTopRightRadius: isAr ? 0 : 22,
              borderBottomRightRadius: isAr ? 0 : 22,
              overflow: 'hidden',
              right: isAr ? 0 : undefined,
              left: isAr ? undefined : 0,
              transform: [{ translateX: slideAnim }],
            },
          ]}
        >
          <View style={[styles.heroHeader, { paddingTop: heroPaddingTop }]}>
            <View style={[styles.headerRow, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{initials}</Text>
              </View>
              <View style={{ flex: 1, alignItems: isAr ? 'flex-end' : 'flex-start' }}>
                <Text style={styles.userName} numberOfLines={1}>{userName}</Text>
                <Text style={styles.userSub} numberOfLines={1}>{userSubtitle}</Text>
              </View>
              <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={isAr ? 'إغلاق' : 'Close'} style={styles.closeIconBtn}>
                <Ionicons name="close" size={20} color="#E5C358" />
              </Pressable>
            </View>

            <Pressable
              onPress={onToggleOnline}
              style={[
                styles.shiftBtn,
                {
                  flexDirection: isAr ? 'row-reverse' : 'row',
                  backgroundColor: isOnline ? 'rgba(34,197,94,0.18)' : 'rgba(255,255,255,0.08)',
                  borderColor: isOnline ? '#4ADE80' : 'rgba(255,255,255,0.2)',
                },
              ]}
            >
              <Ionicons
                name={isOnline ? 'radio-button-on' : 'pause-circle-outline'}
                size={16}
                color={isOnline ? '#4ADE80' : '#CBD5E1'}
              />
              <Text style={[styles.shiftText, { color: isOnline ? '#86EFAC' : '#E2E8F0' }]}>
                {isOnline
                  ? isAr
                    ? 'متاح لاستقبال الطلبات الجاهزة'
                    : 'Online · Receiving ready orders'
                  : isAr
                    ? 'غير متصل — اضغط لبدء الوردية'
                    : 'Offline · Tap to start shift'}
              </Text>
            </Pressable>

            <View style={[styles.statsRow, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
              {stats.map((st) => (
                <View key={st.label} style={styles.statTile}>
                  <Text style={styles.statValue} numberOfLines={1}>{st.value}</Text>
                  <Text style={styles.statLabel} numberOfLines={1}>{st.label}</Text>
                </View>
              ))}
            </View>
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            {sections.map((sec) => (
              <View key={sec.title} style={styles.sectionBlock}>
                <Text style={[styles.sectionLabel, { color: theme.muted, textAlign: isAr ? 'right' : 'left' }]}>
                  {sec.title}
                </Text>
                <View style={[styles.groupCard, { backgroundColor: surfaceBg, borderColor: divider }]}>
                  {sec.items.map((item, idx) => {
                    const active = Boolean(item.active);
                    return (
                      <Pressable
                        key={item.id}
                        onPress={() => {
                          onClose();
                          item.onPress();
                        }}
                        style={({ pressed }) => [
                          styles.menuRow,
                          {
                            flexDirection: isAr ? 'row-reverse' : 'row',
                            borderTopWidth: idx === 0 ? 0 : 1,
                            borderTopColor: divider,
                            backgroundColor: active
                              ? isDark
                                ? 'rgba(229,195,88,0.16)'
                                : '#FEF8E3'
                              : pressed
                                ? isDark
                                  ? 'rgba(255,255,255,0.04)'
                                  : 'rgba(15,23,42,0.04)'
                                : 'transparent',
                          },
                        ]}
                      >
                        <View
                          style={[
                            styles.iconWrap,
                            {
                              backgroundColor: active
                                ? '#D4AF37'
                                : isDark
                                  ? '#252D3D'
                                  : '#ECEAE3',
                            },
                          ]}
                        >
                          <Ionicons
                            name={item.icon}
                            size={18}
                            color={active ? '#0D0E11' : isDark ? '#E5C358' : '#1E2430'}
                          />
                        </View>
                        <View style={{ flex: 1, alignItems: isAr ? 'flex-end' : 'flex-start' }}>
                          <Text
                            style={[
                              styles.menuLabel,
                              {
                                color: active ? (isDark ? '#E5C358' : '#7C5D07') : theme.ink,
                                fontWeight: active ? '800' : '600',
                              },
                            ]}
                            numberOfLines={1}
                          >
                            {item.label}
                          </Text>
                          {item.subtitle ? (
                            <Text style={[styles.menuSub, { color: theme.muted }]} numberOfLines={1}>
                              {item.subtitle}
                            </Text>
                          ) : null}
                        </View>
                        {item.badge && item.badge > 0 ? (
                          <View style={styles.badge}>
                            <Text style={styles.badgeText}>{item.badge > 99 ? '99+' : item.badge}</Text>
                          </View>
                        ) : (
                          <Ionicons
                            name={isAr ? 'chevron-back' : 'chevron-forward'}
                            size={16}
                            color={active ? '#C59B27' : theme.muted}
                          />
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}

            <View style={[styles.togglesRow, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
              <Pressable
                onPress={onToggleTheme}
                style={[styles.toggleTile, { backgroundColor: surfaceBg, borderColor: divider }]}
              >
                <Ionicons name={isDark ? 'sunny-outline' : 'moon-outline'} size={17} color={isDark ? '#E5C358' : '#1E2430'} />
                <Text style={[styles.toggleText, { color: theme.ink }]}>
                  {isDark ? (isAr ? 'نهاري' : 'Light') : isAr ? 'ليلي' : 'Dark'}
                </Text>
              </Pressable>
              <Pressable
                onPress={onToggleLang}
                style={[styles.toggleTile, { backgroundColor: surfaceBg, borderColor: divider }]}
              >
                <Ionicons name="globe-outline" size={17} color={isDark ? '#E5C358' : '#1E2430'} />
                <Text style={[styles.toggleText, { color: theme.ink }]}>{isAr ? 'English' : 'العربية'}</Text>
              </Pressable>
              {onToggleSound ? (
                <Pressable
                  onPress={onToggleSound}
                  style={[styles.toggleTile, { backgroundColor: surfaceBg, borderColor: divider }]}
                >
                  <Ionicons
                    name={soundMuted ? 'volume-mute-outline' : 'volume-high-outline'}
                    size={17}
                    color={soundMuted ? theme.muted : '#D4AF37'}
                  />
                  <Text style={[styles.toggleText, { color: theme.ink }]}>
                    {soundMuted ? (isAr ? 'صامت' : 'Mute') : isAr ? 'نغمة' : 'Sound'}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {onOpenSupport ? (
              <Pressable
                onPress={() => {
                  onClose();
                  onOpenSupport();
                }}
                style={[
                  styles.supportBtnFull,
                  {
                    flexDirection: isAr ? 'row-reverse' : 'row',
                    backgroundColor: isDark ? 'rgba(212,175,55,0.12)' : '#FEF8E3',
                    borderColor: isDark ? 'rgba(212,175,55,0.38)' : '#DFC77A',
                  },
                ]}
              >
                <Ionicons name="headset-outline" size={17} color="#B8860B" />
                <Text style={[styles.toggleText, { color: isDark ? '#E5C358' : '#7C5D07' }]}>
                  {isAr ? 'فريق دعم المندوبين المباشر' : 'Courier Support Desk'}
                </Text>
              </Pressable>
            ) : null}

            <View
              style={[
                styles.supportCard,
                {
                  backgroundColor: isDark ? 'rgba(212,175,55,0.08)' : '#FBF7E8',
                  borderColor: isDark ? 'rgba(212,175,55,0.28)' : '#EBDCA8',
                },
              ]}
            >
              <Text style={[styles.supportDesc, { color: isDark ? '#E5E7EB' : '#3C3932', textAlign: isAr ? 'right' : 'left' }]}>
                {isAr ? SUPPORT_ATTRIBUTION_AR : SUPPORT_ATTRIBUTION_EN}
              </Text>
              <View style={[styles.supportBtns, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
                <Pressable onPress={() => Linking.openURL(SUPPORT_TEL).catch(() => {})} style={styles.callBtn}>
                  <Ionicons name="call-outline" size={14} color="#0D0E11" />
                  <Text style={styles.callBtnText}>{SUPPORT_PHONE}</Text>
                </Pressable>
                <Pressable
                  onPress={() => Linking.openURL(SUPPORT_WHATSAPP).catch(() => {})}
                  style={[styles.waBtn, { borderColor: isDark ? 'rgba(74,222,128,0.4)' : '#16A34A' }]}
                >
                  <Ionicons name="logo-whatsapp" size={15} color={isDark ? '#4ADE80' : '#15803D'} />
                </Pressable>
              </View>
            </View>
          </ScrollView>

          <View style={[styles.footer, { borderTopColor: divider, paddingBottom: footerPaddingBottom }]}>
            <Pressable
              onPress={() => {
                onClose();
                onLogout();
              }}
              style={[styles.authBtn, { backgroundColor: theme.dangerBg, borderColor: 'rgba(185,28,28,0.35)' }]}
            >
              <Ionicons name="log-out-outline" size={18} color={theme.danger} />
              <Text style={[styles.authBtnText, { color: theme.danger }]}>{isAr ? 'تسجيل الخروج' : 'Sign Out'}</Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  backdrop: { ...StyleSheet.absoluteFillObject },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 24,
    elevation: 16,
  },
  heroHeader: {
    backgroundColor: '#12161F',
    paddingTop: 18,
    paddingHorizontal: 16,
    paddingBottom: 15,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(212,175,55,0.22)',
  },
  headerRow: { alignItems: 'center', gap: 11 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#D4AF37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#0D0E11', fontSize: 16, fontWeight: '900' },
  userName: { color: '#FAF9F7', fontSize: 15, fontWeight: '800' },
  userSub: { color: '#B4B9C6', fontSize: 11, marginTop: 2 },
  closeIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shiftBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 11,
    borderWidth: 1,
  },
  shiftText: { fontSize: 11, fontWeight: '700' },
  statsRow: { gap: 8 },
  statTile: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  statValue: { color: '#E5C358', fontSize: 13, fontWeight: '900' },
  statLabel: { color: '#CBD5E1', fontSize: 10, marginTop: 2 },
  scroll: { flex: 1 },
  scrollContent: { padding: 14, gap: 14 },
  sectionBlock: { gap: 6 },
  sectionLabel: { fontSize: 11, fontWeight: '700', paddingHorizontal: 4 },
  groupCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  menuRow: {
    alignItems: 'center',
    gap: 11,
    paddingVertical: 12,
    paddingHorizontal: 12,
    minHeight: 50,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuLabel: { fontSize: 13 },
  menuSub: { fontSize: 10, marginTop: 1 },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: '#C59B27',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#0D0E11', fontSize: 11, fontWeight: '900' },
  togglesRow: { gap: 8 },
  toggleTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  toggleText: { fontSize: 12, fontWeight: '700' },
  supportBtnFull: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  supportCard: { borderRadius: 14, borderWidth: 1, padding: 12, gap: 10 },
  supportDesc: { fontSize: 11, lineHeight: 16 },
  supportBtns: { gap: 8, alignItems: 'center' },
  callBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#D4AF37',
  },
  callBtnText: { color: '#0D0E11', fontSize: 12, fontWeight: '800' },
  waBtn: {
    width: 38,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'android' ? 20 : 28,
    borderTopWidth: 1,
  },
  authBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  authBtnText: { fontSize: 13, fontWeight: '800' },
});
