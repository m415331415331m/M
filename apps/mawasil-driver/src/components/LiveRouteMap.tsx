import React, { useMemo, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { DriverThemeColors } from '../theme';

export interface RouteMapPoint {
  lat: number;
  lng: number;
  label?: string;
}

interface LiveRouteMapProps {
  theme: DriverThemeColors;
  isAr: boolean;
  store?: RouteMapPoint | null;
  driver?: RouteMapPoint | null;
  dropoff?: RouteMapPoint | null;
  accuracyMeters?: number | null;
  height?: number;
}

function latToYFrac(lat: number, zoom: number): number {
  const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const n = Math.pow(2, zoom);
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
}

function lngToXFrac(lng: number, zoom: number): number {
  const n = Math.pow(2, zoom);
  return ((lng + 180) / 360) * n;
}

export function LiveRouteMap({
  theme,
  isAr,
  store,
  driver,
  dropoff,
  accuracyMeters,
  height = 200,
}: LiveRouteMapProps) {
  const [zoom, setZoom] = useState(14);
  const [layout, setLayout] = useState({ width: 320, height });
  const [tileFailed, setTileFailed] = useState(false);

  const center = useMemo(() => {
    const pts = [driver, store, dropoff].filter(
      (p): p is RouteMapPoint => Boolean(p && Number.isFinite(p.lat) && Number.isFinite(p.lng)),
    );
    if (pts.length === 0) return null;
    const lat = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
    const lng = pts.reduce((s, p) => s + p.lng, 0) / pts.length;
    return { lat, lng };
  }, [store, driver, dropoff]);

  if (!center) {
    return (
      <View style={[styles.wrapper, { borderColor: theme.borderStrong, backgroundColor: theme.panelAlt, height, alignItems: 'center', justifyContent: 'center', padding: 16 }]}>
        <Ionicons name="location-outline" size={26} color={theme.muted} />
        <Text style={{ color: theme.muted, fontSize: 12, fontWeight: '700', marginTop: 6, textAlign: 'center' }}>
          {isAr ? 'الموقع غير متاح حالياً' : 'Location currently unavailable'}
        </Text>
      </View>
    );
  }

  const tileSize = 256;
  const centerXFrac = lngToXFrac(center.lng, zoom);
  const centerYFrac = latToYFrac(center.lat, zoom);
  const centerTileX = Math.floor(centerXFrac);
  const centerTileY = Math.floor(centerYFrac);

  const toLocalXY = (pt: RouteMapPoint | null | undefined): { x: number; y: number; label: string | undefined } | null => {
    if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) return null;
    const px = layout.width / 2 + (lngToXFrac(pt.lng, zoom) - centerXFrac) * tileSize;
    const py = layout.height / 2 + (latToYFrac(pt.lat, zoom) - centerYFrac) * tileSize;
    return { x: px, y: py, label: pt.label };
  };

  const storePos = toLocalXY(store);
  const driverPos = toLocalXY(driver);
  const dropoffPos = toLocalXY(dropoff);

  const tiles = useMemo(() => {
    const list: Array<{ key: string; tx: number; ty: number; left: number; top: number; url: string }> = [];
    const maxTile = Math.pow(2, zoom);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const tx = ((centerTileX + dx) % maxTile + maxTile) % maxTile;
        const ty = Math.max(0, Math.min(maxTile - 1, centerTileY + dy));
        const left = layout.width / 2 + (centerTileX + dx - centerXFrac) * tileSize;
        const top = layout.height / 2 + (centerTileY + dy - centerYFrac) * tileSize;
        list.push({
          key: `${zoom}-${tx}-${ty}`,
          tx,
          ty,
          left,
          top,
          url: `https://tile.openstreetmap.org/${zoom}/${tx}/${ty}.png`,
        });
      }
    }
    return list;
  }, [zoom, centerTileX, centerTileY, centerXFrac, centerYFrac, layout.width, layout.height]);

  const routeSegments = useMemo(() => {
    const seq: Array<{ x: number; y: number }> = [];
    for (const pt of [driverPos, storePos, dropoffPos]) {
      if (pt) seq.push({ x: pt.x, y: pt.y });
    }
    const dots: Array<{ key: string; x: number; y: number }> = [];
    for (let i = 0; i < seq.length - 1; i++) {
      const a = seq[i];
      const b = seq[i + 1];
      if (!a || !b) continue;
      const steps = 10;
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        dots.push({
          key: `seg-${i}-${s}`,
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
        });
      }
    }
    return dots;
  }, [storePos, driverPos, dropoffPos]);

  const navDest = dropoff ?? store ?? center;

  return (
    <View style={[styles.wrapper, { borderColor: theme.borderStrong, backgroundColor: theme.panelAlt }]}>
      <View
        onLayout={(e) => {
          const w = Math.max(240, Math.round(e.nativeEvent.layout.width));
          const h = Math.max(150, Math.round(e.nativeEvent.layout.height));
          setLayout({ width: w, height: h });
        }}
        style={[styles.canvas, { height }]}
      >
        {!tileFailed ? (
          tiles.map((tile) => (
            <Image
              key={tile.key}
              source={{ uri: tile.url }}
              onError={() => setTileFailed(true)}
              style={{
                position: 'absolute',
                left: tile.left,
                top: tile.top,
                width: tileSize,
                height: tileSize,
              }}
            />
          ))
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.mode === 'dark' ? '#171C24' : '#E7ECF2' }]} />
        )}

        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: theme.mode === 'dark' ? 'rgba(10,12,16,0.22)' : 'rgba(255,255,255,0.08)' },
          ]}
        />

        {routeSegments.map((d) => (
          <View
            key={d.key}
            pointerEvents="none"
            style={[
              styles.routeDot,
              { left: d.x - 3, top: d.y - 3, backgroundColor: theme.goldBright, borderColor: theme.obsidian },
            ]}
          />
        ))}

        {storePos ? (
          <View pointerEvents="none" style={[styles.pinWrap, { left: storePos.x - 16, top: storePos.y - 32 }]}>
            <View style={[styles.pinBubble, { backgroundColor: theme.obsidian, borderColor: theme.goldBright }]}>
              <Ionicons name="storefront" size={14} color={theme.goldBright} />
            </View>
            <Text style={[styles.pinLabel, { backgroundColor: theme.obsidian, color: '#FFFFFF' }]} numberOfLines={1}>
              {storePos.label || (isAr ? 'الاستلام' : 'Pickup')}
            </Text>
          </View>
        ) : null}

        {driverPos ? (
          <View pointerEvents="none" style={[styles.pinWrap, { left: driverPos.x - 16, top: driverPos.y - 32 }]}>
            <View style={[styles.pinBubble, { backgroundColor: theme.gold, borderColor: theme.obsidian }]}>
              <Ionicons name="navigate" size={14} color={theme.obsidian} />
            </View>
            <Text style={[styles.pinLabel, { backgroundColor: theme.gold, color: theme.obsidian }]} numberOfLines={1}>
              {driverPos.label || (isAr ? 'موقعي' : 'Me')}
            </Text>
          </View>
        ) : null}

        {dropoffPos ? (
          <View pointerEvents="none" style={[styles.pinWrap, { left: dropoffPos.x - 16, top: dropoffPos.y - 32 }]}>
            <View style={[styles.pinBubble, { backgroundColor: '#16A34A', borderColor: '#FFFFFF' }]}>
              <Ionicons name="flag" size={14} color="#FFFFFF" />
            </View>
            <Text style={[styles.pinLabel, { backgroundColor: '#16A34A', color: '#FFFFFF' }]} numberOfLines={1}>
              {dropoffPos.label || (isAr ? 'العميل' : 'Dropoff')}
            </Text>
          </View>
        ) : null}

        <View style={styles.zoomControls}>
          <Pressable
            onPress={() => setZoom((z) => Math.min(18, z + 1))}
            style={[styles.zoomBtn, { backgroundColor: theme.obsidian, borderColor: theme.borderStrong }]}
          >
            <Ionicons name="add" size={16} color={theme.goldBright} />
          </Pressable>
          <Pressable
            onPress={() => setZoom((z) => Math.max(11, z - 1))}
            style={[styles.zoomBtn, { backgroundColor: theme.obsidian, borderColor: theme.borderStrong }]}
          >
            <Ionicons name="remove" size={16} color={theme.goldBright} />
          </Pressable>
        </View>

        <View style={[styles.infoPill, { backgroundColor: 'rgba(16,18,22,0.88)', borderColor: theme.gold }]}>
          <Ionicons name="radio" size={11} color="#4ADE80" />
          <Text style={styles.infoPillText}>
            {accuracyMeters
              ? isAr
                ? `GPS دقيق ±${accuracyMeters}م`
                : `GPS ±${accuracyMeters}m`
              : `${center.lat.toFixed(4)}, ${center.lng.toFixed(4)}`}
          </Text>
        </View>
      </View>

      <View style={[styles.footerBar, { backgroundColor: theme.panel, borderTopColor: theme.border, flexDirection: isAr ? 'row-reverse' : 'row' }]}>
        <Text style={[styles.coordText, { color: theme.muted }]} numberOfLines={1}>
          {dropoff ? `${dropoff.lat.toFixed(5)}, ${dropoff.lng.toFixed(5)}` : `${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}`}
        </Text>
        <Pressable
          onPress={() =>
            Linking.openURL(
              `https://www.google.com/maps/dir/?api=1&destination=${navDest.lat},${navDest.lng}&travelmode=driving`,
            ).catch(() => {})
          }
          style={[styles.extBtn, { backgroundColor: theme.obsidian }]}
        >
          <Ionicons name="navigate-outline" size={12} color={theme.goldBright} />
          <Text style={[styles.extBtnText, { color: theme.goldBright }]}>
            {isAr ? 'ملاحة Google ↗' : 'Navigate ↗'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { borderRadius: 14, overflow: 'hidden', borderWidth: 1 },
  canvas: { width: '100%', overflow: 'hidden', position: 'relative' },
  routeDot: { position: 'absolute', width: 6, height: 6, borderRadius: 3, borderWidth: 1 },
  pinWrap: { position: 'absolute', alignItems: 'center', maxWidth: 110 },
  pinBubble: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinLabel: {
    marginTop: 2,
    fontSize: 9,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    overflow: 'hidden',
  },
  zoomControls: { position: 'absolute', top: 10, left: 10, gap: 5 },
  zoomBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoPill: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  infoPillText: { color: '#F8FAFC', fontSize: 10, fontWeight: '800' },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    gap: 8,
  },
  coordText: { fontSize: 11, fontWeight: '600', flex: 1 },
  extBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  extBtnText: { fontSize: 11, fontWeight: '800' },
});
