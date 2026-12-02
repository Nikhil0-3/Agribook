import CommodityMaster, { type CommodityCategory } from './models/CommodityMaster.js';

export interface CommoditySeedEntry {
  canonical_key: string;
  canonical_name: string;
  local_name: string;
  category: CommodityCategory;
  aliases: string[];
}

export const COMMODITY_CATALOG: readonly CommoditySeedEntry[] = [
  // Vegetables
  { canonical_key: 'tomato', canonical_name: 'Tomato', local_name: 'टोमॅटो', category: 'vegetable', aliases: ['tomatoes', 'tomato hybrid', 'टोमॅटो', 'टमाटर'] },
  { canonical_key: 'onion', canonical_name: 'Onion', local_name: 'कांदा', category: 'vegetable', aliases: ['onions', 'red onion', 'onion green', 'कांदा', 'प्याज'] },
  { canonical_key: 'potato', canonical_name: 'Potato', local_name: 'बटाटा', category: 'vegetable', aliases: ['potatoes', 'बटाटा', 'आलू'] },
  { canonical_key: 'brinjal', canonical_name: 'Brinjal', local_name: 'वांगी', category: 'vegetable', aliases: ['eggplant', 'aubergine', 'baingan', 'वांगी', 'वांगे', 'बैंगन'] },
  { canonical_key: 'bhindi', canonical_name: 'Okra (Bhindi)', local_name: 'भेंडी', category: 'vegetable', aliases: ['bhindi', 'ladies finger', 'okra', 'bhindi(ladies finger)', 'भेंडी', 'भिंडी'] },
  { canonical_key: 'cabbage', canonical_name: 'Cabbage', local_name: 'कोबी', category: 'vegetable', aliases: ['पत्ता कोबी', 'कोबी', 'पत्तागोभी'] },
  { canonical_key: 'cauliflower', canonical_name: 'Cauliflower', local_name: 'फुलकोबी', category: 'vegetable', aliases: ['फुलकोबी', 'फ्लॉवर', 'गोभी'] },
  { canonical_key: 'green chilli', canonical_name: 'Green Chilli', local_name: 'हिरवी मिरची', category: 'vegetable', aliases: ['chilly', 'chillies', 'green chili', 'हिरवी मिरची', 'मिरची'] },
  { canonical_key: 'capsicum', canonical_name: 'Capsicum', local_name: 'ढोबळी मिरची', category: 'vegetable', aliases: ['chilly capsicum', 'shimla mirch', 'bell pepper', 'ढोबळी मिरची', 'शिमला मिरची'] },
  { canonical_key: 'bitter gourd', canonical_name: 'Bitter Gourd', local_name: 'कारले', category: 'vegetable', aliases: ['bittergourd', 'karela', 'कारले', 'कारली'] },
  { canonical_key: 'bottle gourd', canonical_name: 'Bottle Gourd', local_name: 'दुधी भोपळा', category: 'vegetable', aliases: ['bottlegourd', 'lauki', 'dudhi', 'दुधी', 'दुधी भोपळा'] },
  { canonical_key: 'ridge gourd', canonical_name: 'Ridge Gourd', local_name: 'दोडका', category: 'vegetable', aliases: ['ridgeguard', 'ridgeguard(tori)', 'tori', 'dodka', 'दोडका'] },
  { canonical_key: 'snake gourd', canonical_name: 'Snake Gourd', local_name: 'पडवळ', category: 'vegetable', aliases: ['snakeguard', 'padwal', 'पडवळ'] },
  { canonical_key: 'pointed gourd', canonical_name: 'Pointed Gourd', local_name: 'परवर', category: 'vegetable', aliases: ['parval', 'pointed gourd(parval)', 'परवर'] },
  { canonical_key: 'little gourd', canonical_name: 'Little Gourd', local_name: 'तोंडली', category: 'vegetable', aliases: ['kundru', 'tendli', 'little gourd(kundru)', 'तोंडली'] },
  { canonical_key: 'pumpkin', canonical_name: 'Pumpkin', local_name: 'लाल भोपळा', category: 'vegetable', aliases: ['red pumpkin', 'भोपळा', 'लाल भोपळा', 'काशीफळ'] },
  { canonical_key: 'cucumber', canonical_name: 'Cucumber', local_name: 'काकडी', category: 'vegetable', aliases: ['cucumbar', 'cucumbar(kheera)', 'kheera', 'kakdi', 'काकडी'] },
  { canonical_key: 'carrot', canonical_name: 'Carrot', local_name: 'गाजर', category: 'vegetable', aliases: ['gajar', 'गाजर'] },
  { canonical_key: 'beetroot', canonical_name: 'Beetroot', local_name: 'बीट', category: 'vegetable', aliases: ['beet root', 'beet', 'बीट'] },
  { canonical_key: 'radish', canonical_name: 'Radish', local_name: 'मुळा', category: 'vegetable', aliases: ['raddish', 'mula', 'mooli', 'मुळा'] },
  { canonical_key: 'sweet potato', canonical_name: 'Sweet Potato', local_name: 'रताळे', category: 'vegetable', aliases: ['ratale', 'shakarkand', 'रताळे'] },
  { canonical_key: 'drumstick', canonical_name: 'Drumstick', local_name: 'शेवगा', category: 'vegetable', aliases: ['moringa', 'shevga', 'शेवगा', 'शेवग्याच्या शेंगा'] },
  { canonical_key: 'cluster beans', canonical_name: 'Cluster Beans (Guar)', local_name: 'गवार', category: 'vegetable', aliases: ['guar', 'gavar', 'गवार'] },
  { canonical_key: 'french beans', canonical_name: 'French Beans', local_name: 'फरसबी', category: 'vegetable', aliases: ['french beans(frasbean)', 'frasbean', 'beans', 'फरसबी', 'घेवडा'] },
  { canonical_key: 'green peas', canonical_name: 'Green Peas', local_name: 'मटार', category: 'vegetable', aliases: ['peas', 'matar', 'मटार', 'वाटाणा'] },
  { canonical_key: 'spinach', canonical_name: 'Spinach', local_name: 'पालक', category: 'vegetable', aliases: ['palak', 'पालक'] },
  { canonical_key: 'fenugreek leaves', canonical_name: 'Fenugreek (Methi)', local_name: 'मेथी', category: 'vegetable', aliases: ['methi', 'methi(leaves)', 'मेथी'] },
  { canonical_key: 'coriander leaves', canonical_name: 'Coriander Leaves', local_name: 'कोथिंबीर', category: 'vegetable', aliases: ['coriander(leaves)', 'kothimbir', 'dhaniya leaves', 'कोथिंबीर'] },
  { canonical_key: 'elephant yam', canonical_name: 'Elephant Yam (Suran)', local_name: 'सुरण', category: 'vegetable', aliases: ['elephant yam(suran)/amorphophallus', 'suran', 'amorphophallus', 'सुरण'] },
  { canonical_key: 'garlic', canonical_name: 'Garlic', local_name: 'लसूण', category: 'spice', aliases: ['lasun', 'lahsun', 'लसूण'] },
  { canonical_key: 'ginger', canonical_name: 'Ginger', local_name: 'आले', category: 'spice', aliases: ['ginger(green)', 'adrak', 'ale', 'आले', 'अद्रक'] },
  { canonical_key: 'lemon', canonical_name: 'Lemon / Lime', local_name: 'लिंबू', category: 'fruit', aliases: ['lime', 'nimbu', 'limbu', 'लिंबू'] },

  // Fruits
  { canonical_key: 'mango', canonical_name: 'Mango', local_name: 'आंबा', category: 'fruit', aliases: ['mango(raw-ripe)', 'mangoes', 'kesar mango', 'alphonso', 'आंबा', 'आम'] },
  { canonical_key: 'grapes', canonical_name: 'Grapes', local_name: 'द्राक्षे', category: 'fruit', aliases: ['grape', 'angoor', 'द्राक्षे'] },
  { canonical_key: 'pomegranate', canonical_name: 'Pomegranate', local_name: 'डाळिंब', category: 'fruit', aliases: ['anar', 'dalimb', 'डाळिंब'] },
  { canonical_key: 'banana', canonical_name: 'Banana', local_name: 'केळी', category: 'fruit', aliases: ['banana - green', 'banana green', 'keli', 'kela', 'केळी'] },
  { canonical_key: 'papaya', canonical_name: 'Papaya', local_name: 'पपई', category: 'fruit', aliases: ['papita', 'papai', 'पपई'] },
  { canonical_key: 'watermelon', canonical_name: 'Watermelon', local_name: 'कलिंगड', category: 'fruit', aliases: ['water melon', 'tarbooj', 'kalingad', 'कलिंगड', 'टरबूज'] },
  { canonical_key: 'muskmelon', canonical_name: 'Muskmelon', local_name: 'खरबूज', category: 'fruit', aliases: ['karbuja', 'karbuja(musk melon)', 'kharbuja', 'खरबूज'] },
  { canonical_key: 'guava', canonical_name: 'Guava', local_name: 'पेरू', category: 'fruit', aliases: ['peru', 'amrood', 'पेरू'] },
  { canonical_key: 'sapota', canonical_name: 'Sapota (Chikoo)', local_name: 'चिकू', category: 'fruit', aliases: ['chikoos', 'chikoos(sapota)', 'chikoo', 'चिकू'] },
  { canonical_key: 'sweet lime', canonical_name: 'Sweet Lime (Mosambi)', local_name: 'मोसंबी', category: 'fruit', aliases: ['mousambi', 'mousambi(sweet lime)', 'mosambi', 'मोसंबी'] },
  { canonical_key: 'orange', canonical_name: 'Orange', local_name: 'संत्रा', category: 'fruit', aliases: ['santra', 'nagpur orange', 'संत्रा', 'संत्रे'] },
  { canonical_key: 'custard apple', canonical_name: 'Custard Apple', local_name: 'सीताफळ', category: 'fruit', aliases: ['seetapal', 'sitaphal', 'सीताफळ'] },
  { canonical_key: 'apple', canonical_name: 'Apple', local_name: 'सफरचंद', category: 'fruit', aliases: ['seb', 'सफरचंद'] },
  { canonical_key: 'pineapple', canonical_name: 'Pineapple', local_name: 'अननस', category: 'fruit', aliases: ['ananas', 'अननस'] },
  { canonical_key: 'pear', canonical_name: 'Pear', local_name: 'नासपती', category: 'fruit', aliases: ['pear(marasebu)', 'marasebu', 'नासपती'] },
  { canonical_key: 'amla', canonical_name: 'Amla', local_name: 'आवळा', category: 'fruit', aliases: ['amla(nelli kai)', 'nelli kai', 'avla', 'आवळा'] },
  { canonical_key: 'jackfruit', canonical_name: 'Jackfruit', local_name: 'फणस', category: 'fruit', aliases: ['jack fruit', 'jack fruit(ripe)', 'phanas', 'फणस'] },
  { canonical_key: 'coconut', canonical_name: 'Coconut', local_name: 'नारळ', category: 'fruit', aliases: ['nariyal', 'naral', 'नारळ'] },

  // Grains & Cereals
  { canonical_key: 'wheat', canonical_name: 'Wheat', local_name: 'गहू', category: 'grain', aliases: ['gehu', 'gahu', 'गहू'] },
  { canonical_key: 'rice', canonical_name: 'Rice / Paddy (Pohe)', local_name: 'तांदूळ / भात / पोहे', category: 'grain', aliases: ['paddy', 'paddy(common)', 'poha', 'pohe', 'flattened rice', 'भात', 'तांदूळ', 'पोहे'] },
  { canonical_key: 'jowar', canonical_name: 'Jowar (Sorghum)', local_name: 'ज्वारी', category: 'grain', aliases: ['jowar(sorghum)', 'sorghum', 'jwari', 'ज्वारी'] },
  { canonical_key: 'bajra', canonical_name: 'Bajra (Pearl Millet)', local_name: 'बाजरी', category: 'grain', aliases: ['bajra(pearl millet/cumbu)', 'pearl millet', 'bajri', 'बाजरी'] },
  { canonical_key: 'maize', canonical_name: 'Maize (Corn)', local_name: 'मका', category: 'grain', aliases: ['corn', 'maka', 'makka', 'मका'] },

  // Pulses & Oilseeds
  { canonical_key: 'soybean', canonical_name: 'Soybean', local_name: 'सोयाबीन', category: 'pulse', aliases: ['soyabean', 'soyabeans', 'soya', 'सोयाबीन'] },
  { canonical_key: 'tur', canonical_name: 'Tur / Arhar (Red Gram)', local_name: 'तूर', category: 'pulse', aliases: ['red gram', 'red gram/arhar/tur(whole)', 'arhar', 'pigeon pea', 'toor', 'तूर', 'तूर डाळ'] },
  { canonical_key: 'gram', canonical_name: 'Bengal Gram (Chana)', local_name: 'हरभरा / चणा', category: 'pulse', aliases: ['bengal gram', 'bengal gram(gram)(whole)', 'bengal gram dal(chana dal)', 'chana', 'harbhara', 'हरभरा', 'चणा', 'चणा डाळ'] },
  { canonical_key: 'moong', canonical_name: 'Green Gram (Moong)', local_name: 'मूग', category: 'pulse', aliases: ['green gram', 'green gram(moong)(whole)', 'green gram dal(moong dal)', 'mung', 'मूग', 'मुग डाळ'] },
  { canonical_key: 'urad', canonical_name: 'Black Gram (Urad)', local_name: 'उडीद', category: 'pulse', aliases: ['black gram', 'black gram(urd beans)(whole)', 'black gram dal(urd dal)', 'urd', 'उडीद', 'उडद डाळ'] },
  { canonical_key: 'masoor', canonical_name: 'Lentil (Masoor)', local_name: 'मसूर', category: 'pulse', aliases: ['lentil', 'lentil(masur)(whole)', 'masur', 'मसूर'] },
  { canonical_key: 'cowpea', canonical_name: 'Cowpea (Chavli)', local_name: 'चवळी', category: 'pulse', aliases: ['cowpea(lobia/karamani)', 'lobia', 'chavli', 'चवळी'] },
  { canonical_key: 'groundnut', canonical_name: 'Groundnut', local_name: 'भुईमूग / शेंगदाणे', category: 'pulse', aliases: ['ground nut seed', 'peanut', 'bhuimug', 'shengdane', 'भुईमूग', 'शेंगदाणे'] },
  { canonical_key: 'safflower', canonical_name: 'Safflower (Kardi)', local_name: 'करडई', category: 'pulse', aliases: ['kardi', 'karadai', 'करडई'] },

  // Spices & Dry Fruits
  { canonical_key: 'red chilli', canonical_name: 'Red Chilli', local_name: 'लाल मिरची', category: 'spice', aliases: ['chili red', 'dry chilli', 'lal mirchi', 'लाल मिरची'] },
  { canonical_key: 'turmeric', canonical_name: 'Turmeric', local_name: 'हळद', category: 'spice', aliases: ['haldi', 'halad', 'हळद'] },
  { canonical_key: 'coriander seed', canonical_name: 'Coriander Seed (Dhane)', local_name: 'धणे', category: 'spice', aliases: ['corriander seed', 'coriander seed', 'dhaniya', 'dhane', 'धणे'] },
  { canonical_key: 'cumin', canonical_name: 'Cumin (Jeera)', local_name: 'जिरे', category: 'spice', aliases: ['cummin seed', 'cummin seed(jeera)', 'jeera', 'jire', 'जिरे'] },
  { canonical_key: 'black pepper', canonical_name: 'Black Pepper', local_name: 'काळी मिरी', category: 'spice', aliases: ['kali miri', 'mirya', 'काळी मिरी'] },
  { canonical_key: 'cardamom', canonical_name: 'Cardamom', local_name: 'वेलदोडा', category: 'spice', aliases: ['elaichi', 'velchi', 'वेलदोडा', 'वेलची'] },
  { canonical_key: 'cinnamon', canonical_name: 'Cinnamon', local_name: 'दालचिनी', category: 'spice', aliases: ['cinamon', 'cinamon(dalchini)', 'dalchini', 'दालचिनी'] },
  { canonical_key: 'cashewnut', canonical_name: 'Cashewnuts', local_name: 'काजू', category: 'other', aliases: ['cashewnuts', 'cashew', 'kaju', 'काजू'] },
  { canonical_key: 'almond', canonical_name: 'Almond', local_name: 'बदाम', category: 'other', aliases: ['almond(badam)', 'badam', 'बदाम'] },
  { canonical_key: 'arecanut', canonical_name: 'Arecanut (Supari)', local_name: 'सुपारी', category: 'other', aliases: ['arecanut(betelnut/supari)', 'supari', 'betelnut', 'सुपारी'] },

  // Cash Crops & Other
  { canonical_key: 'cotton', canonical_name: 'Cotton', local_name: 'कापूस', category: 'other', aliases: ['kapus', 'kapas', 'कापूस'] },
  { canonical_key: 'jaggery', canonical_name: 'Jaggery (Gur)', local_name: 'गूळ', category: 'other', aliases: ['gur', 'gur(jaggery)', 'gul', 'गूळ'] },
  { canonical_key: 'sugarcane', canonical_name: 'Sugarcane', local_name: 'ऊस', category: 'other', aliases: ['oos', 'gana', 'ऊस'] },
  { canonical_key: 'castor seed', canonical_name: 'Castor Seed', local_name: 'एरंडी', category: 'other', aliases: ['erandi', 'एरंडी'] }
];

const catalogAliasMap = new Map<string, CommoditySeedEntry>();

export function normalizeCommodityToken(raw: string): string {
  const withoutParens = raw.replace(/\([^)]*\)/g, ' ');
  return withoutParens
    .toLowerCase()
    .replace(/['"`.,:;!?/\\]+/g, ' ')
    .replace(/\s+-\s+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildStaticAliasMap() {
  if (catalogAliasMap.size > 0) return;
  for (const entry of COMMODITY_CATALOG) {
    catalogAliasMap.set(entry.canonical_key.toLowerCase(), entry);
    catalogAliasMap.set(normalizeCommodityToken(entry.canonical_name), entry);
    if (entry.local_name) {
      catalogAliasMap.set(entry.local_name.trim().toLowerCase(), entry);
    }
    for (const alias of entry.aliases) {
      const exact = alias.trim().toLowerCase();
      if (exact) catalogAliasMap.set(exact, entry);
      const norm = normalizeCommodityToken(alias);
      if (norm) catalogAliasMap.set(norm, entry);
    }
  }
}

buildStaticAliasMap();

export interface ResolvedCommodity {
  canonical_key: string;
  canonical_name: string;
  local_name: string;
  category: CommodityCategory;
}

export function resolveCanonicalCommodity(
  raw: string,
  runtimeDocs?: ReadonlyArray<{
    canonical_key: string;
    canonical_name: string;
    local_name?: string;
    category: CommodityCategory;
    aliases?: string[];
  }>
): ResolvedCommodity {
  const trimmed = raw.trim();
  const exactLower = trimmed.toLowerCase();
  const strippedTrailingDashQualifier = normalizeCommodityToken(trimmed.replace(/\s+-\s+.*$/, ''));
  const normalized = normalizeCommodityToken(trimmed);

  if (runtimeDocs && runtimeDocs.length > 0) {
    for (const doc of runtimeDocs) {
      const candidates = [
        doc.canonical_key,
        doc.canonical_name,
        doc.local_name ?? '',
        ...(doc.aliases ?? [])
      ]
        .map((c) => c.trim().toLowerCase())
        .filter(Boolean);
      const normCandidates = candidates.map((c) => normalizeCommodityToken(c));
      if (
        candidates.includes(exactLower) ||
        (normalized && normCandidates.includes(normalized)) ||
        (strippedTrailingDashQualifier && normCandidates.includes(strippedTrailingDashQualifier))
      ) {
        return {
          canonical_key: doc.canonical_key,
          canonical_name: doc.canonical_name,
          local_name: doc.local_name ?? '',
          category: doc.category
        };
      }
    }
  }

  for (const key of [exactLower, normalized, strippedTrailingDashQualifier]) {
    if (!key) continue;
    const hit = catalogAliasMap.get(key);
    if (hit) {
      return {
        canonical_key: hit.canonical_key,
        canonical_name: hit.canonical_name,
        local_name: hit.local_name,
        category: hit.category
      };
    }
  }

  // Fallback for unlisted / test commodities: preserve lowercase normalized token (retaining hyphens)
  const fallbackKey = normalized || exactLower;
  const fallbackName = trimmed.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim() || trimmed;
  return {
    canonical_key: fallbackKey,
    canonical_name: fallbackName,
    local_name: '',
    category: 'other'
  };
}

export async function ensureCommoditiesSeeded(): Promise<{ inserted: number; total: number }> {
  const ops = COMMODITY_CATALOG.map((entry) => ({
    updateOne: {
      filter: { canonical_key: entry.canonical_key },
      update: {
        $setOnInsert: {
          canonical_key: entry.canonical_key,
          canonical_name: entry.canonical_name,
          local_name: entry.local_name,
          category: entry.category,
          aliases: entry.aliases,
          is_active: true
        }
      },
      upsert: true
    }
  }));

  const res = ops.length > 0 ? await CommodityMaster.collection.bulkWrite(ops, { ordered: false }) : null;
  const total = await CommodityMaster.countDocuments({});
  return { inserted: res?.upsertedCount ?? 0, total };
}

export async function upsertDiscoveredCommodities(rawCommodities: string[]): Promise<number> {
  if (rawCommodities.length === 0) return 0;
  const existing = await CommodityMaster.find({ is_active: true })
    .select('canonical_key canonical_name local_name category aliases')
    .lean();

  const seenKeys = new Set<string>();
  const ops = [];

  for (const raw of rawCommodities) {
    const clean = raw.trim();
    if (!clean) continue;
    const resolved = resolveCanonicalCommodity(clean, existing);
    if (!resolved.canonical_key || seenKeys.has(resolved.canonical_key)) continue;
    seenKeys.add(resolved.canonical_key);

    ops.push({
      updateOne: {
        filter: { canonical_key: resolved.canonical_key },
        update: {
          $setOnInsert: {
            canonical_key: resolved.canonical_key,
            canonical_name: resolved.canonical_name,
            local_name: resolved.local_name,
            category: resolved.category,
            aliases: clean.toLowerCase() !== resolved.canonical_key ? [clean] : [],
            is_active: true
          }
        },
        upsert: true
      }
    });
  }

  if (ops.length === 0) return 0;
  const res = await CommodityMaster.collection.bulkWrite(ops, { ordered: false });
  return res.upsertedCount ?? 0;
}
