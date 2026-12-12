import axios from 'axios';
import mongoose from 'mongoose';
import zlib from 'zlib';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import Village from './models/Village.js';
import { normalizeGazetteerName } from './villageGazetteer.js';

const LGD_VILLAGES_RESOURCE_ID = 'c967fe8f-69c4-42df-8afc-8a2c98057437';
const LGD_PINCODES_RESOURCE_ID = 'f17a1608-5f10-4610-bb50-a63c80d83974';
const GEONAMES_IN_ZIP_URL = 'https://download.geonames.org/export/dump/IN.zip';
const GEONAMES_ADMIN2_URL = 'https://download.geonames.org/export/dump/admin2Codes.txt';

const TARGET_STATE = 'Maharashtra';
const PAGE_LIMIT = 1000;
const PAGE_CONCURRENCY = 4;
const MAX_RETRIES = 4;
const RETRY_BACKOFF_MS = 2000;

interface LgdVillageRow {
  lgd_code: number;
  name: string;
  names: { en: string; mr: string; hi: string };
  subdistrict: string;
  district: string;
  district_census_code: string;
  state: string;
  pincode: string;
}

interface GeoNamesCandidate {
  name: string;
  ascii: string;
  alternates: string[];
  lat: number;
  lng: number;
  admin2: string;
  districtName: string;
  fcode: string;
}

const DISTRICT_SYNONYMS: Record<string, string> = {
  ahilyanagar: 'ahmadnagar',
  ahmednagar: 'ahmadnagar',
  'chhatrapati sambhajinagar': 'aurangabad',
  'chattrapati sambhajinagar': 'aurangabad',
  dharashiv: 'osmanabad',
  beed: 'bid',
  buldhana: 'buldana',
  gondia: 'gondiya',
  mumbai: 'mumbai city',
  'mumbai suburban': 'mumbai suburban'
};

function normalizeDistrictKey(raw: string): string {
  const norm = normalizeGazetteerName(raw).replace(/\s+division$/i, '').trim();
  return DISTRICT_SYNONYMS[norm] ?? norm;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchLgdPage(
  resourceId: string,
  apiKey: string,
  offset: number
): Promise<{ total: number; records: Array<Record<string, unknown>> }> {
  const url = `https://api.data.gov.in/resource/${resourceId}`;
  let attempt = 0;

  while (true) {
    try {
      const resp = await axios.get<{
        total?: number;
        records?: Array<Record<string, unknown>>;
      }>(url, {
        params: {
          'api-key': apiKey,
          format: 'json',
          limit: PAGE_LIMIT,
          offset,
          'filters[stateNameEnglish]': TARGET_STATE
        },
        timeout: 25_000
      });
      return {
        total: typeof resp.data.total === 'number' ? resp.data.total : 0,
        records: Array.isArray(resp.data.records) ? resp.data.records : []
      };
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      const retryable = status === 429 || (status !== undefined && status >= 500) || !status;
      if (retryable && attempt < MAX_RETRIES) {
        attempt += 1;
        await sleep(RETRY_BACKOFF_MS * attempt);
        continue;
      }
      throw new Error(
        `LGD download failed for resource ${resourceId} at offset ${offset} (${status ?? 'network error'}): ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }
}

async function fetchAllLgdPages(resourceId: string, apiKey: string): Promise<Array<Record<string, unknown>>> {
  const first = await fetchLgdPage(resourceId, apiKey, 0);
  const allRecords = [...first.records];
  const total = first.total || first.records.length;

  const offsets: number[] = [];
  for (let off = PAGE_LIMIT; off < total; off += PAGE_LIMIT) {
    offsets.push(off);
  }

  for (let i = 0; i < offsets.length; i += PAGE_CONCURRENCY) {
    const slice = offsets.slice(i, i + PAGE_CONCURRENCY);
    const batch = await Promise.all(slice.map((off) => fetchLgdPage(resourceId, apiKey, off)));
    for (const page of batch) {
      allRecords.push(...page.records);
    }
  }

  return allRecords;
}

function extractZipEntry(buf: Buffer, targetName: string): string {
  const eocdSig = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
  const eocdIdx = buf.lastIndexOf(eocdSig);
  if (eocdIdx < 0) {
    throw new Error('Invalid GeoNames IN.zip archive (missing EOCD)');
  }
  const cdOffset = buf.readUInt32LE(eocdIdx + 16);
  const totalEntries = buf.readUInt16LE(eocdIdx + 10);
  let ptr = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    const compMethod = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localHdrOffset = buf.readUInt32LE(ptr + 42);
    const fileName = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen);

    if (fileName === targetName) {
      const lhNameLen = buf.readUInt16LE(localHdrOffset + 26);
      const lhExtraLen = buf.readUInt16LE(localHdrOffset + 28);
      const dataStart = localHdrOffset + 30 + lhNameLen + lhExtraLen;
      const compressed = buf.subarray(dataStart, dataStart + compSize);
      const out = compMethod === 0 ? compressed : zlib.inflateRawSync(compressed);
      return out.toString('utf8');
    }

    ptr += 46 + nameLen + extraLen + commentLen;
  }

  throw new Error(`Entry "${targetName}" not found inside GeoNames IN.zip`);
}

async function downloadGeoNamesMaharashtra(): Promise<{
  byAdmin2AndName: Map<string, GeoNamesCandidate[]>;
  byDistAndName: Map<string, GeoNamesCandidate[]>;
}> {
  let zipBuf: Buffer;
  let admin2Text: string;

  try {
    const [zipResp, admin2Resp] = await Promise.all([
      axios.get(GEONAMES_IN_ZIP_URL, { responseType: 'arraybuffer', timeout: 60_000 }),
      axios.get<string>(GEONAMES_ADMIN2_URL, { responseType: 'text', timeout: 30_000 })
    ]);
    zipBuf = Buffer.from(zipResp.data);
    admin2Text = admin2Resp.data;
  } catch (err) {
    throw new Error(
      `GeoNames download failed (${GEONAMES_IN_ZIP_URL}): ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }

  const admin2Map = new Map<string, string>();
  for (const line of admin2Text.split('\n')) {
    if (!line.startsWith('IN.16.')) continue;
    const cols = line.split('\t');
    const code = cols[0]?.slice(6).trim() ?? '';
    const distName = cols[1]?.trim() ?? '';
    if (code && distName) {
      admin2Map.set(code, distName);
    }
  }

  const inTxt = extractZipEntry(zipBuf, 'IN.txt');
  const byAdmin2AndName = new Map<string, GeoNamesCandidate[]>();
  const byDistAndName = new Map<string, GeoNamesCandidate[]>();

  for (const line of inTxt.split('\n')) {
    if (!line) continue;
    const cols = line.split('\t');
    if (cols[10] !== '16') continue; // admin1 '16' = Maharashtra
    const fc = cols[6] ?? '';
    if (fc !== 'P' && fc !== 'A') continue;

    const name = (cols[1] ?? '').trim();
    const ascii = (cols[2] ?? '').trim();
    const altsRaw = (cols[3] ?? '')
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
    const lat = Number(cols[4]);
    const lng = Number(cols[5]);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const admin2 = (cols[11] ?? '').trim();
    const distName = admin2Map.get(admin2) ?? '';
    const normDist = normalizeDistrictKey(distName);
    const candidate: GeoNamesCandidate = {
      name,
      ascii,
      alternates: altsRaw,
      lat,
      lng,
      admin2,
      districtName: distName,
      fcode: cols[7] ?? ''
    };

    const nameKeys = new Set<string>();
    for (const n of [name, ascii, ...altsRaw]) {
      const k = normalizeGazetteerName(n);
      if (k) nameKeys.add(k);
    }

    for (const nk of nameKeys) {
      if (admin2) {
        const key1 = `${admin2}::${nk}`;
        const arr1 = byAdmin2AndName.get(key1) ?? [];
        arr1.push(candidate);
        byAdmin2AndName.set(key1, arr1);
      }
      if (normDist) {
        const key2 = `${normDist}::${nk}`;
        const arr2 = byDistAndName.get(key2) ?? [];
        arr2.push(candidate);
        byDistAndName.set(key2, arr2);
      }
    }
  }

  return { byAdmin2AndName, byDistAndName };
}

function pickBestCandidate(candidates: GeoNamesCandidate[] | undefined): GeoNamesCandidate | null {
  if (!candidates || candidates.length === 0) return null;
  // Prefer populated places (PPL*) over admin boundaries
  return (
    candidates.find((c) => c.fcode.startsWith('PPL')) ?? candidates[0] ?? null
  );
}

async function seedVillages(): Promise<void> {
  const apiKey = env.APMC_API_KEY.trim();
  if (!apiKey) {
    throw new Error('Missing APMC_API_KEY in server/.env (required for data.gov.in LGD download)');
  }

  const startedAt = Date.now();
  await mongoose.connect(env.MONGODB_URI);
  logger.info('Connected to MongoDB for village gazetteer import');

  await Village.syncIndexes();

  const [lgdVillagesRaw, lgdPincodesRaw, geo] = await Promise.all([
    fetchAllLgdPages(LGD_VILLAGES_RESOURCE_ID, apiKey),
    fetchAllLgdPages(LGD_PINCODES_RESOURCE_ID, apiKey),
    downloadGeoNamesMaharashtra()
  ]);

  if (lgdVillagesRaw.length === 0) {
    throw new Error(`LGD village download (${LGD_VILLAGES_RESOURCE_ID}) returned 0 rows`);
  }

  const pincodeByCode = new Map<number, string>();
  for (const r of lgdPincodesRaw) {
    const code = Number(r.villageCode);
    const pin = String(r.pincode ?? '').trim();
    if (Number.isFinite(code) && code > 0 && pin) {
      pincodeByCode.set(code, pin);
    }
  }

  const villagesByCode = new Map<number, LgdVillageRow>();
  for (const r of lgdVillagesRaw) {
    const lgdCode = Number(r.villageCode);
    const name = String(r.villageNameEnglish ?? '').trim();
    if (!Number.isFinite(lgdCode) || lgdCode <= 0 || !name) continue;
    const localMr = String(r.villageNameLocal ?? '').trim();
    villagesByCode.set(lgdCode, {
      lgd_code: lgdCode,
      name,
      names: { en: name, mr: localMr, hi: '' },
      subdistrict: String(r.subdistrictNameEnglish ?? '').trim(),
      district: String(r.districtNameEnglish ?? '').trim(),
      district_census_code: String(r.districtCensus2011Code ?? '').replace(/^0+/, '').trim(),
      state: String(r.stateNameEnglish ?? TARGET_STATE).trim() || TARGET_STATE,
      pincode: pincodeByCode.get(lgdCode) ?? ''
    });
  }

  let matchedCount = 0;
  let withCoordsCount = 0;
  let withPincodeCount = 0;

  const ops = [];
  for (const v of villagesByCode.values()) {
    const normName = normalizeGazetteerName(v.name);
    const normDist = normalizeDistrictKey(v.district);

    const candidates =
      (v.district_census_code
        ? geo.byAdmin2AndName.get(`${v.district_census_code}::${normName}`)
        : undefined) ?? geo.byDistAndName.get(`${normDist}::${normName}`);

    const geoMatch = pickBestCandidate(candidates);
    const aliasesSet = new Set<string>();
    if (normName && normName !== v.name.toLowerCase()) {
      aliasesSet.add(normName);
    }

    let lat: number | null = null;
    let lng: number | null = null;
    let source: 'lgd' | 'lgd+geonames' = 'lgd';

    if (geoMatch) {
      lat = geoMatch.lat;
      lng = geoMatch.lng;
      source = 'lgd+geonames';
      matchedCount += 1;
      withCoordsCount += 1;
      for (const alt of [geoMatch.name, geoMatch.ascii, ...geoMatch.alternates]) {
        const cleanAlt = alt.trim();
        if (cleanAlt && cleanAlt.toLowerCase() !== v.name.toLowerCase() && cleanAlt !== v.names.mr) {
          aliasesSet.add(cleanAlt);
        }
      }
    }

    if (v.pincode) withPincodeCount += 1;

    ops.push({
      updateOne: {
        filter: { lgd_code: v.lgd_code },
        update: {
          $set: {
            lgd_code: v.lgd_code,
            name: v.name,
            names: v.names,
            aliases: Array.from(aliasesSet).slice(0, 15),
            district: v.district,
            subdistrict: v.subdistrict,
            state: v.state,
            pincode: v.pincode,
            lat,
            lng,
            source
          }
        },
        upsert: true
      }
    });
  }

  const BATCH_SIZE = 2000;
  for (let i = 0; i < ops.length; i += BATCH_SIZE) {
    await Village.collection.bulkWrite(ops.slice(i, i + BATCH_SIZE), { ordered: false });
  }

  const summary = {
    state: TARGET_STATE,
    villages_imported: villagesByCode.size,
    with_coordinates: withCoordsCount,
    matched_geonames: matchedCount,
    with_pincode: withPincodeCount,
    duration_ms: Date.now() - startedAt
  };

  logger.info(summary, 'Village gazetteer import complete');

  await mongoose.disconnect();
  process.exit(0);
}

seedVillages().catch(async (err) => {
  logger.error({ err: err instanceof Error ? err.message : String(err) }, 'Village gazetteer seed failed');
  console.error('Village gazetteer seed failed:', err instanceof Error ? err.message : String(err));
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  process.exit(1);
});
