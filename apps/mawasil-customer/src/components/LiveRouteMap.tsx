import React, { useMemo, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ThemeColors } from '../theme';

export interface RouteMapPoint {
  lat: number;
  lng: number;
  label?: string;
}

interface LiveRouteMapProps {
  theme: ThemeColors;
  isAr: boolean;
  store?: RouteMapPoint | null;
  driver?: RouteMapPoint | null;
  dropoff?: RouteMapPoint | null;
  interactivePick?: boolean;
  onPickCoordinate?: (lat: number, lng: number) => void;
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

function yFracToLat(yFrac: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * yFrac) / Math.pow(2, zoom);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function xFracToLng(xFrac: number, zoom: number): number {
  return (xFrac / Math.pow(2, zoom)) * 360 - 180;
}

export function LiveRouteMap({
  theme,
  isAr,
  store,
  driver,
  dropoff,
  interactivePick = false,
  onPickCoordinate,
  accuracyMeters,
  height = 220,
}: LiveRouteMapProps) {
  const [zoom, setZoom] = useState(15);
  const [layout, setLayout] = useState({ width: 320, height });
  const [tileFailed, setTileFailed] = useState(false);

  const center = useMemo(() => {
    if (interactivePick && dropoff && Number.isFinite(dropoff.lat) && Number.isFinite(dropoff.lng)) {
      return { lat: dropoff.lat, lng: dropoff.lng };
    }
    const pts = [store, driver, dropoff].filter(
      (p): p is RouteMapPoint => Boolean(p && Number.isFinite(p.lat) && Number.isFinite(p.lng)),
    );
    if (pts.length === 0) return { lat: 15.3547, lng: 44.2066 };
    const lat = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
    const lng = pts.reduce((s, p) => s + p.lng, 0) / pts.length;
    return { lat, lng };
  }, [interactivePick, store, driver, dropoff]);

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
    for (const pt of [storePos, driverPos, dropoffPos]) {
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

  const handleMapTap = (evt: { nativeEvent: { locationX: number; locationY: number } }) => {
    if (!interactivePick || !onPickCoordinate) return;
    const { locationX, locationY } = evt.nativeEvent;
    const xFrac = centerXFrac + (locationX - layout.width / 2) / tileSize;
    const yFrac = centerYFrac + (locationY - layout.height / 2) / tileSize;
    const pickedLat = Number(yFracToLat(yFrac, zoom).toFixed(6));
    const pickedLng = Number(xFracToLng(xFrac, zoom).toFixed(6));
    if (Number.isFinite(pickedLat) && Number.isFinite(pickedLng)) {
      onPickCoordinate(pickedLat, pickedLng);
    }
  };

  const navTarget = dropoff ?? driver ?? store ?? center;

  return (
    <View style={[styles.wrapper, { borderColor: theme.borderStrong, backgroundColor: theme.cardAlt }]}>
      <Pressable
        onLayout={(e) => {
          const w = Math.max(240, Math.round(e.nativeEvent.layout.width));
          const h = Math.max(160, Math.round(e.nativeEvent.layout.height));
          setLayout({ width: w, height: h });
        }}
        onPress={handleMapTap}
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

        {/* Subtle tint for high pin contrast */}
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: theme.mode === 'dark' ? 'rgba(10,12,16,0.22)' : 'rgba(255,255,255,0.08)' },
          ]}
        />

        {/* Route Connector Dots */}
        {routeSegments.map((d) => (
          <View
            key={d.key}
            pointerEvents="none"
            style={[
              styles.routeDot,
              {
                left: d.x - 3,
                top: d.y - 3,
                backgroundColor: theme.goldBright,
                borderColor: theme.obsidian,
              },
            ]}
          />
        ))}

        {/* Store Marker */}
        {storePos ? (
          <View pointerEvents="none" style={[styles.pinWrap, { left: storePos.x - 16, top: storePos.y - 32 }]}>
            <View style={[styles.pinBubble, { backgroundColor: theme.obsidian, borderColor: theme.goldBright }]}>
              <Ionicons name="storefront" size={14} color={theme.goldBright} />
            </View>
            <Text style={[styles.pinLabel, { backgroundColor: theme.obsidian, color: '#FFFFFF' }]} numberOfLines={1}>
              {storePos.label || (isAr ? 'المتجر' : 'Store')}
            </Text>
          </View>
        ) : null}

        {/* Live Driver Marker */}
        {driverPos ? (
          <View pointerEvents="none" style={[styles.pinWrap, { left: driverPos.x - 17, top: driverPos.y - 34 }]}>
            <View style={[styles.pinBubble, { backgroundColor: theme.gold, borderColor: theme.obsidian }]}>
              <Ionicons name="bicycle" size={15} color={theme.obsidian} />
            </View>
            <Text style={[styles.pinLabel, { backgroundColor: theme.gold, color: theme.obsidian }]} numberOfLines={1}>
              {driverPos.label || (isAr ? 'المندوب' : 'Courier')}
            </Text>
          </View>
        ) : null}

        {/* Customer / Dropoff Pin */}
        {dropoffPos ? (
          <View pointerEvents="none" style={[styles.pinWrap, { left: dropoffPos.x - 16, top: dropoffPos.y - 32 }]}>
            <View style={[styles.pinBubble, { backgroundColor: '#16A34A', borderColor: '#FFFFFF' }]}>
              <Ionicons name="location" size={15} color="#FFFFFF" />
            </View>
            <Text style={[styles.pinLabel, { backgroundColor: '#16A34A', color: '#FFFFFF' }]} numberOfLines={1}>
              {dropoffPos.label || (isAr ? 'التسليم' : 'Dropoff')}
            </Text>
          </View>
        ) : null}

        {/* Top-Left Zoom Controls */}
        <View style={styles.zoomControls}>
          <Pressable
            onPress={() => setZoom((z) => Math.min(18, z + 1))}
            style={[styles.zoomBtn, { backgroundColor: theme.obsidian, borderColor: theme.borderStrong }]}
          >
            <Ionicons name="add" size={16} color={theme.goldBright} />
          </Pressable>
          <Pressable
            onPress={() => setZoom((z) => Math.max(12, z - 1))}
            style={[styles.zoomBtn, { backgroundColor: theme.obsidian, borderColor: theme.borderStrong }]}
          >
            <Ionicons name="remove" size={16} color={theme.goldBright} />
          </Pressable>
        </View>

        {/* Precision / Pick Helper Badge */}
        <View style={[styles.infoPill, { backgroundColor: 'rgba(16,18,22,0.86)', borderColor: theme.gold }]}>
          <Ionicons name="navigate" size={11} color={theme.goldBright} />
          <Text style={styles.infoPillText} numberOfLines={1}>
            {interactivePick
              ? isAr
                ? 'اضغط على الخريطة لتثبيت الدبوس بدقة'
                : 'Tap map to move pin accurately'
              : accuracyMeters
                ? isAr
                  ? `GPS عالي الدقة ±${accuracyMeters}م`
                  : `High-Accuracy ±${accuracyMeters}m`
                : `${center.lat.toFixed(4)}, ${center.lng.toFixed(4)}`}
          </Text>
        </View>
      </Pressable>

      <View style={[styles.footerBar, { backgroundColor: theme.card, borderTopColor: theme.border, flexDirection: isAr ? 'row-reverse' : 'row' }]}>
        <Text style={[styles.coordText, { color: theme.muted }]} numberOfLines={1}>
          {dropoff
            ? `${dropoff.lat.toFixed(5)}, ${dropoff.lng.toFixed(5)}`
            : `${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}`}
        </Text>
        <Pressable
          onPress={() =>
            Linking.openURL(
              `https://www.google.com/maps/search/?api=1&query=${navTarget.lat},${navTarget.lng}`,
            ).catch(() => {})
          }
          style={[styles.extBtn, { backgroundColor: theme.obsidian }]}
        >
          <Ionicons name="open-outline" size={12} color={theme.goldBright} />
          <Text style={[styles.extBtnText, { color: theme.goldBright }]}>
            {isAr ? 'فتح الملاحة ↗' : 'Open Maps ↗'}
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
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 4,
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
    maxWidth: '72%',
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
