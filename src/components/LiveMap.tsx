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

    if (interactivePick) {
      map.on('click', (e: L.LeafletMouseEvent) => {
        pickCallbackRef.current?.(
          Math.round(e.latlng.lat * 100000) / 100000,
          Math.round(e.latlng.lng * 100000) / 100000,
        );
      });
    }

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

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
        html: `<div style="display:inline-block;width:max-content;transform:translate(-50%,-100%);background:${colorMap[m.kind]};color:#fff;padding:4px 10px;border-radius:6px;font-size:11px;font-weight:600;line-height:1.2;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.25);border:1.5px solid #fff;">${escapeHtml(m.label)}</div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker([m.lat, m.lng], { icon }).addTo(group);
    });

    if (markers.length > 0) {
      const bounds = L.latLngBounds(markers.map((m) => [m.lat, m.lng] as [number, number]));
      if (markers.length === 1) {
        map.setView([markers[0].lat, markers[0].lng], zoom);
      } else {
        map.fitBounds(bounds.pad(0.28), { maxZoom: 15 });
      }
    }
  }, [markers, routePoints, zoom]);

  return (
    <div
      data-testid="live-leaflet-map"
      className={`relative w-full ${heightClass} overflow-hidden rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-100 dark:bg-[#14171F]`}
    >
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
