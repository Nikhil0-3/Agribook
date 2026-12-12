import { findMaharashtraCoords } from './maharashtraPlaces.js';
import Village, { type VillageDoc } from './models/Village.js';

export function normalizeGazetteerName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[().,'"`\-_/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface VillageSearchHit {
  id: string;
  lgd_code: number | null;
  name: string;
  exact_name: string;
  names: { en: string; mr: string; hi: string };
  district: string;
  subdistrict: string;
  state: string;
  pincode: string;
  country: string;
  lat: number;
  lng: number;
  source: string;
  approx: boolean;
}

const talukaCentroidCache = new Map<string, { lat: number; lng: number } | null>();

export async function resolveTalukaCentroid(
  district: string,
  subdistrict: string
): Promise<{ lat: number; lng: number } | null> {
  const key = `${district.toLowerCase()}::${subdistrict.toLowerCase()}`;
  const cached = talukaCentroidCache.get(key);
  if (cached !== undefined) return cached;

  if (subdistrict.trim()) {
    const agg = await Village.aggregate<{ lat: number; lng: number; count: number }>([
      {
        $match: {
          district: new RegExp(`^${escapeRegex(district.trim())}$`, 'i'),
          subdistrict: new RegExp(`^${escapeRegex(subdistrict.trim())}$`, 'i'),
          source: { $ne: 'nominatim' },
          lat: { $ne: null },
          lng: { $ne: null }
        }
      },
      {
        $group: {
          _id: null,
          lat: { $avg: '$lat' },
          lng: { $avg: '$lng' },
          count: { $sum: 1 }
        }
      }
    ]);
    if (agg[0] && Number.isFinite(agg[0].lat) && Number.isFinite(agg[0].lng)) {
      const result = {
        lat: Number(agg[0].lat.toFixed(5)),
        lng: Number(agg[0].lng.toFixed(5))
      };
      talukaCentroidCache.set(key, result);
      return result;
    }
  }

  const preset = findMaharashtraCoords(subdistrict, district);
  const result = preset ? { lat: preset.lat, lng: preset.lng } : null;
  talukaCentroidCache.set(key, result);
  return result;
}

type RankedVillage = VillageDoc & { _id: unknown };

export async function searchLocalVillages(
  query: string,
  options: { districtHint?: string; limit?: number } = {}
): Promise<VillageSearchHit[]> {
  const q = query.trim();
  if (!q) return [];
  const limit = Math.min(25, Math.max(1, options.limit ?? 10));
  const normQ = normalizeGazetteerName(q);
  const escapedRaw = escapeRegex(q);
  const escapedNorm = escapeRegex(normQ || q);

  const exactRegex = new RegExp(`^${escapedRaw}$`, 'i');
  const exactNormRegex = new RegExp(`^${escapedNorm}$`, 'i');
  const prefixRegex = new RegExp(`^${escapedRaw}`, 'i');
  const prefixNormRegex = new RegExp(`^${escapedNorm}`, 'i');
  const fuzzyRegex = new RegExp(escapedRaw, 'i');
  const fuzzyNormRegex = new RegExp(escapedNorm, 'i');

  const isPincode = /^\d{6}$/.test(q);
  if (isPincode) {
    const byPin = await Village.find({ pincode: q }).limit(limit).lean();
    return hydrateVillageHits(byPin);
  }

  // Tier 1: Exact match on name, names.*, aliases
  const exactRows = await Village.find({
    $or: [
      { name: exactRegex },
      { name: exactNormRegex },
      { 'names.en': exactRegex },
      { 'names.mr': exactRegex },
      { 'names.hi': exactRegex },
      { aliases: exactRegex },
      { aliases: exactNormRegex }
    ]
  })
    .limit(limit)
    .lean();

  const seenIds = new Set<string>();
  const ordered: RankedVillage[] = [];
  const pushUnique = (rows: RankedVillage[]) => {
    // Prefer matching districtHint first inside each tier
    const sorted = options.districtHint
      ? [...rows].sort((a, b) => {
          const hint = options.districtHint!.toLowerCase();
          const aHit = a.district.toLowerCase() === hint ? 0 : 1;
          const bHit = b.district.toLowerCase() === hint ? 0 : 1;
          return aHit - bHit;
        })
      : rows;
    for (const r of sorted) {
      const idStr = String(r._id);
      if (seenIds.has(idStr)) continue;
      seenIds.add(idStr);
      ordered.push(r);
      if (ordered.length >= limit) break;
    }
  };

  pushUnique(exactRows);

  // Tier 2: Prefix match on name, names.*, aliases
  if (ordered.length < limit) {
    const prefixRows = await Village.find({
      $or: [
        { name: prefixRegex },
        { name: prefixNormRegex },
        { 'names.en': prefixRegex },
        { 'names.mr': prefixRegex },
        { 'names.hi': prefixRegex },
        { aliases: prefixRegex },
        { aliases: prefixNormRegex }
      ]
    })
      .limit(limit * 2)
      .lean();
    pushUnique(prefixRows);
  }

  // Tier 3: Substring / fuzzy + text index search on name, names.*, aliases
  if (ordered.length < limit) {
    const fuzzyRows = await Village.find({
      $or: [
        { name: fuzzyRegex },
        { name: fuzzyNormRegex },
        { 'names.en': fuzzyRegex },
        { 'names.mr': fuzzyRegex },
        { 'names.hi': fuzzyRegex },
        { aliases: fuzzyRegex },
        { aliases: fuzzyNormRegex }
      ]
    })
      .limit(limit * 2)
      .lean();
    pushUnique(fuzzyRows);
  }

  if (ordered.length < limit) {
    const textRows = await Village.find({ $text: { $search: q } }).limit(limit).lean();
    pushUnique(textRows);
  }

  return hydrateVillageHits(ordered.slice(0, limit));
}

async function hydrateVillageHits(rows: RankedVillage[]): Promise<VillageSearchHit[]> {
  const hits: VillageSearchHit[] = [];

  for (const v of rows) {
    const hasCoords =
      typeof v.lat === 'number' &&
      Number.isFinite(v.lat) &&
      typeof v.lng === 'number' &&
      Number.isFinite(v.lng);

    if (hasCoords) {
      hits.push({
        id: String(v._id),
        lgd_code: v.lgd_code ?? null,
        name: v.name,
        exact_name: v.name,
        names: {
          en: v.names?.en || v.name,
          mr: v.names?.mr || '',
          hi: v.names?.hi || ''
        },
        district: v.district,
        subdistrict: v.subdistrict,
        state: v.state,
        pincode: v.pincode,
        country: 'IN',
        lat: v.lat as number,
        lng: v.lng as number,
        source: v.source === 'nominatim' ? 'nominatim' : 'lgd',
        approx: false
      });
      continue;
    }

    // Negative Nominatim cache entries (lat/lng = null) are stored only to prevent repeated lookups
    if (v.source === 'nominatim') {
      continue;
    }

    const centroid = await resolveTalukaCentroid(v.district, v.subdistrict);
    if (!centroid) {
      // Do not invent coordinates if even taluka/district centroid cannot be resolved
      continue;
    }

    hits.push({
      id: String(v._id),
      lgd_code: v.lgd_code ?? null,
      name: `${v.name} (approx, taluka centre)`,
      exact_name: v.name,
      names: {
        en: v.names?.en || v.name,
        mr: v.names?.mr || '',
        hi: v.names?.hi || ''
      },
      district: v.district,
      subdistrict: v.subdistrict,
      state: v.state,
      pincode: v.pincode,
      country: 'IN',
      lat: centroid.lat,
      lng: centroid.lng,
      source: 'lgd_taluka_centre',
      approx: true
    });
  }

  return hits;
}
