import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { AppLang } from '../core/i18n';

export interface MapMarkerPoint {
  id: string;
  lat: number;
  lng: number;
  label: string;
  kind: 'branch' | 'customer' | 'courier';
}

interface LiveMapProps {
  center: [number, number];
  zoom?: number;
  markers: MapMarkerPoint[];
  routePoints?: Array<[number, number]>;
  heightClass?: string;
  lang: AppLang;
  interactivePick?: boolean;
  onPickLocation?: (lat: number, lng: number) => void;
}

export function LiveMap({
  center,
  zoom = 13,
  markers,
  routePoints,
  heightClass = 'h-72',
  interactivePick = false,
  onPickLocation,
}: LiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const pickCallbackRef = useRef(onPickLocation);
  const hasFittedOnceRef = useRef(false);
  const lastCenterRef = useRef<[number, number] | null>(null);
  pickCallbackRef.current = onPickLocation;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center,
      zoom,
      zoomControl: true,
      attributionControl: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;
    lastCenterRef.current = [center[0], center[1]];

    if (interactivePick) {
      map.on('click', (e: L.LeafletMouseEvent) => {
        pickCallbackRef.current?.(
          Math.round(e.latlng.lat * 1000000) / 1000000,
          Math.round(e.latlng.lng * 1000000) / 1000000,
        );
      });
    }

    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 150);
    const resizeTimerLate = window.setTimeout(() => map.invalidateSize(), 450);
    const ro =
      typeof ResizeObserver !== 'undefined' && containerRef.current
        ? new ResizeObserver(() => {
            map.invalidateSize();
          })
        : null;
    if (ro && containerRef.current) ro.observe(containerRef.current);

    return () => {
      window.clearTimeout(resizeTimer);
      window.clearTimeout(resizeTimerLate);
      ro?.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
      hasFittedOnceRef.current = false;
      lastCenterRef.current = null;
    };
  }, [interactivePick]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const prev = lastCenterRef.current;
    if (prev && Math.abs(prev[0] - center[0]) < 0.00001 && Math.abs(prev[1] - center[1]) < 0.00001) {
      return;
    }
    lastCenterRef.current = [center[0], center[1]];
    if (markers.length <= 1) {
      const targetZoom = Math.max(map.getZoom(), interactivePick ? 15 : zoom);
      map.setView([center[0], center[1]], targetZoom, { animate: true });
    }
  }, [center[0], center[1], markers.length, interactivePick, zoom]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    if (routePoints && routePoints.length >= 2) {
      L.polyline(routePoints, {
        color: '#D97706',
        weight: 4,
        dashArray: '6 6',
      }).addTo(group);
    }

    const colorMap: Record<MapMarkerPoint['kind'], string> = {
      branch: '#121417',
      customer: '#0F766E',
      courier: '#D97706',
    };

    const escapeHtml = (str: string) =>
      str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    markers.forEach((m) => {
      const icon = L.divIcon({
        className: 'mawasil-map-pin',
        html: `<div style="display:inline-flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);pointer-events:none;"><div style="width:max-content;background:${colorMap[m.kind]};color:#fff;padding:4px 10px;border-radius:6px;font-size:11px;font-weight:600;line-height:1.2;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.28);border:1.5px solid #fff;">${escapeHtml(m.label)}</div><div style="width:10px;height:10px;background:#D4AF37;border:2px solid #fff;border-radius:999px;margin-top:2px;box-shadow:0 1px 4px rgba(0,0,0,0.35);"></div></div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker([m.lat, m.lng], { icon }).addTo(group);
    });

    if (markers.length > 0 && (!hasFittedOnceRef.current || markers.length > 1)) {
      const bounds = L.latLngBounds(markers.map((m) => [m.lat, m.lng] as [number, number]));
      if (markers.length === 1) {
        map.setView([markers[0].lat, markers[0].lng], zoom);
      } else {
        map.fitBounds(bounds.pad(0.28), { maxZoom: 15 });
      }
      hasFittedOnceRef.current = true;
    }
  }, [markers, routePoints, zoom]);

  return (
    <div
      data-testid="live-leaflet-map"
      className={`relative w-full ${heightClass} overflow-hidden rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-100 dark:bg-[#14171F] ${interactivePick ? 'cursor-crosshair' : ''}`}
    >
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
