import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Crosshair, MapPin, Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button, Input, notify } from '../ui';

const TILE_SIZE = 256;
const DEFAULT_LAT = 19.44144;
const DEFAULT_LNG = 74.33432;
const MIN_ZOOM = 8;
const MAX_ZOOM = 18;

function clampLat(lat: number): number {
  return Math.max(-85, Math.min(85, lat));
}

function wrapLng(lng: number): number {
  let val = lng;
  while (val > 180) val -= 360;
  while (val < -180) val += 360;
  return val;
}

function latLngToWorld(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = TILE_SIZE * 2 ** zoom;
  const sinLat = Math.sin((clampLat(lat) * Math.PI) / 180);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldToLatLng(x: number, y: number, zoom: number): { lat: number; lng: number } {
  const scale = TILE_SIZE * 2 ** zoom;
  const lng = wrapLng((x / scale) * 360 - 180);
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = clampLat((180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))));
  return { lat, lng };
}

export interface PinFieldSavePayload {
  label: string;
  lat: number;
  lng: number;
  accuracy_m: number | null;
}

interface PinFieldMapProps {
  initialLat?: number;
  initialLng?: number;
  defaultLabel?: string;
  saving?: boolean;
  onSave: (payload: PinFieldSavePayload) => Promise<void> | void;
  onCancel?: () => void;
}

export function PinFieldMap({
  initialLat = DEFAULT_LAT,
  initialLng = DEFAULT_LNG,
  defaultLabel = '',
  saving = false,
  onSave,
  onCancel
}: PinFieldMapProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [zoom, setZoom] = useState(14);
  const [center, setCenter] = useState<{ lat: number; lng: number }>({
    lat: Number.isFinite(initialLat) ? initialLat : DEFAULT_LAT,
    lng: Number.isFinite(initialLng) ? initialLng : DEFAULT_LNG
  });
  const [pin, setPin] = useState<{ lat: number; lng: number }>({
    lat: Number.isFinite(initialLat) ? initialLat : DEFAULT_LAT,
    lng: Number.isFinite(initialLng) ? initialLng : DEFAULT_LNG
  });
  const [accuracyM, setAccuracyM] = useState<number | null>(null);
  const [label, setLabel] = useState(defaultLabel || t('weatherPage.pinFieldDefaultLabel'));
  const [locating, setLocating] = useState(false);

  const dragRef = useRef<{
    mode: 'map' | 'pin' | null;
    startX: number;
    startY: number;
    startCenterWorldX: number;
    startCenterWorldY: number;
    moved: boolean;
  }>({
    mode: null,
    startX: 0,
    startY: 0,
    startCenterWorldX: 0,
    startCenterWorldY: 0,
    moved: false
  });

  const centerWorld = useMemo(
    () => latLngToWorld(center.lat, center.lng, zoom),
    [center.lat, center.lng, zoom]
  );

  const pinWorld = useMemo(
    () => latLngToWorld(pin.lat, pin.lng, zoom),
    [pin.lat, pin.lng, zoom]
  );

  // Compute OSM tile grid covering the viewport (max ~480x320px box)
  const tiles = useMemo(() => {
    const numTiles = 2 ** zoom;
    const centerTileX = Math.floor(centerWorld.x / TILE_SIZE);
    const centerTileY = Math.floor(centerWorld.y / TILE_SIZE);
    const list: Array<{ key: string; x: number; y: number; left: number; top: number; url: string }> = [];
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let dy = -2; dy <= 2; dy += 1) {
        const ty = centerTileY + dy;
        if (ty < 0 || ty >= numTiles) continue;
        const tx = ((centerTileX + dx) % numTiles + numTiles) % numTiles;
        const left = (centerTileX + dx) * TILE_SIZE - centerWorld.x;
        const top = ty * TILE_SIZE - centerWorld.y;
        list.push({
          key: `${zoom}-${centerTileX + dx}-${ty}`,
          x: tx,
          y: ty,
          left,
          top,
          url: `https://tile.openstreetmap.org/${zoom}/${tx}/${ty}.png`
        });
      }
    }
    return list;
  }, [centerWorld.x, centerWorld.y, zoom]);

  const pointToLatLng = useCallback(
    (clientX: number, clientY: number): { lat: number; lng: number } | null => {
      const box = containerRef.current?.getBoundingClientRect();
      if (!box) return null;
      const offsetX = clientX - box.left - box.width / 2;
      const offsetY = clientY - box.top - box.height / 2;
      return worldToLatLng(centerWorld.x + offsetX, centerWorld.y + offsetY, zoom);
    },
    [centerWorld.x, centerWorld.y, zoom]
  );

  const handleMapPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: 'map',
      startX: e.clientX,
      startY: e.clientY,
      startCenterWorldX: centerWorld.x,
      startCenterWorldY: centerWorld.y,
      moved: false
    };
  };

  const handlePinPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: 'pin',
      startX: e.clientX,
      startY: e.clientY,
      startCenterWorldX: centerWorld.x,
      startCenterWorldY: centerWorld.y,
      moved: false
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag.mode) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      drag.moved = true;
    }
    if (drag.mode === 'map' && drag.moved) {
      const nextCenter = worldToLatLng(drag.startCenterWorldX - dx, drag.startCenterWorldY - dy, zoom);
      setCenter(nextCenter);
    } else if (drag.mode === 'pin') {
      const nextPin = pointToLatLng(e.clientX, e.clientY);
      if (nextPin) {
        setPin(nextPin);
        setAccuracyM(null);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (drag.mode === 'map' && !drag.moved) {
      const clicked = pointToLatLng(e.clientX, e.clientY);
      if (clicked) {
        setPin(clicked);
        setAccuracyM(null);
      }
    }
    dragRef.current.mode = null;
  };

  const handleUseCurrentLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      notify.error(t('weatherPage.geoUnsupportedMsg'));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        const acc =
          typeof pos.coords.accuracy === 'number' && Number.isFinite(pos.coords.accuracy)
            ? Math.round(pos.coords.accuracy)
            : null;
        setPin({ lat: nextLat, lng: nextLng });
        setCenter({ lat: nextLat, lng: nextLng });
        setAccuracyM(acc);
        setZoom((prev) => Math.max(prev, 16));
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          notify.error(t('weatherPage.geoPermissionDeniedMsg'));
        } else {
          notify.error(t('weatherPage.geoErrorMsg'));
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = label.trim();
    if (!cleanLabel) {
      notify.error(t('weatherPage.invalidCoordsMsg'));
      return;
    }
    await onSave({
      label: cleanLabel,
      lat: Number(pin.lat.toFixed(6)),
      lng: Number(pin.lng.toFixed(6)),
      accuracy_m: accuracyM
    });
  };

  const pinOffsetX = pinWorld.x - centerWorld.x;
  const pinOffsetY = pinWorld.y - centerWorld.y;

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      <p className="text-sm text-ink-600">{t('weatherPage.pinMapHint')}</p>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          loading={locating}
          leftIcon={<Crosshair className="w-4 h-4" aria-hidden="true" />}
          onClick={handleUseCurrentLocation}
        >
          {locating ? t('weatherPage.locatingBtn') : t('weatherPage.useCurrentLocationBtn')}
        </Button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label={t('weatherPage.zoomOutLabel')}
            onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - 1))}
            className="min-w-[44px] min-h-[44px] rounded-control border border-sand-200 bg-surface hover:bg-sand-50 flex items-center justify-center text-ink-800"
          >
            <Minus className="w-4 h-4" aria-hidden="true" />
          </button>
          <span className="text-xs font-medium text-ink-600 tabular-nums px-1">z{zoom}</span>
          <button
            type="button"
            aria-label={t('weatherPage.zoomInLabel')}
            onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + 1))}
            className="min-w-[44px] min-h-[44px] rounded-control border border-sand-200 bg-surface hover:bg-sand-50 flex items-center justify-center text-ink-800"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Interactive slippy OSM map */}
      <div
        ref={containerRef}
        onPointerDown={handleMapPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="relative w-full h-72 rounded-card border border-sand-300 bg-sand-100 overflow-hidden select-none touch-none cursor-crosshair"
      >
        <div className="absolute left-1/2 top-1/2 pointer-events-none">
          {tiles.map((tile) => (
            <img
              key={tile.key}
              src={tile.url}
              alt=""
              draggable={false}
              className="absolute max-w-none w-[256px] h-[256px] pointer-events-none select-none"
              style={{ left: `${tile.left}px`, top: `${tile.top}px` }}
            />
          ))}
        </div>

        {/* Draggable field pin */}
        <button
          type="button"
          aria-label={t('weatherPage.pinFieldBtn')}
          onPointerDown={handlePinPointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full min-w-[44px] min-h-[44px] flex items-end justify-center cursor-grab active:cursor-grabbing z-10 drop-shadow"
          style={{
            transform: `translate(calc(-50% + ${pinOffsetX}px), calc(-100% + ${pinOffsetY}px))`
          }}
        >
          <span className="w-9 h-9 rounded-full bg-brand-600 text-white border-2 border-white flex items-center justify-center shadow-md">
            <MapPin className="w-5 h-5" aria-hidden="true" />
          </span>
        </button>

        <div className="absolute bottom-1.5 right-2 z-10 rounded px-1.5 py-0.5 text-[10px] bg-surface/90 text-ink-700 pointer-events-none">
          © OpenStreetMap contributors
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-700 bg-sand-50 border border-sand-200 rounded-control px-3 py-2">
        <span className="tabular-nums font-medium">
          {t('weatherPage.coordinatesLabel')}: {pin.lat.toFixed(5)}, {pin.lng.toFixed(5)}
        </span>
        {accuracyM !== null ? (
          <span className="text-brand-700 font-medium tabular-nums">
            {t('weatherPage.accuracyLabel', { meters: accuracyM })}
          </span>
        ) : null}
      </div>

      <Input
        label={t('weatherPage.pinFieldLabel')}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        placeholder={t('weatherPage.pinFieldDefaultLabel')}
      />

      <div className="flex items-center justify-end gap-2 pt-1">
        {onCancel ? (
          <Button type="button" variant="secondary" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        ) : null}
        <Button type="submit" variant="primary" loading={saving}>
          {t('weatherPage.savePinnedFieldBtn')}
        </Button>
      </div>
    </form>
  );
}
