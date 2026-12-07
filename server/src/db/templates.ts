export interface SeedCategoryTemplate {
  name: string;
  local_name: string;
  group:
    | 'seeds'
    | 'nutrition'
    | 'protection'
    | 'labour'
    | 'machinery'
    | 'irrigation'
    | 'transport'
    | 'packaging'
    | 'selling'
    | 'land'
    | 'other';
  default_bearer: 'both' | 'farmer' | 'partner';
  default_farmer_pct: number;
  default_partner_pct: number;
  is_labour: boolean;
  is_establishment?: boolean;
  sort_order: number;
}

export const GLOBAL_EXPENSE_CATEGORIES: SeedCategoryTemplate[] = [
  { name: 'Seeds', local_name: 'बियाणे', group: 'seeds', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 1 },
  { name: 'Fertiliser', local_name: 'रासायनिक खते', group: 'nutrition', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 2 },
  { name: 'Organic Manure', local_name: 'सेंद्रिय खत', group: 'nutrition', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 3 },
  { name: 'Micronutrients', local_name: 'सूक्ष्म अन्नद्रव्ये', group: 'nutrition', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 4 },
  { name: 'Pesticide', local_name: 'कीटकनाशक', group: 'protection', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 5 },
  { name: 'Fungicide', local_name: 'बुरशीनाशक', group: 'protection', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 6 },
  { name: 'Insecticide', local_name: 'कीडनाशक', group: 'protection', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 7 },
  { name: 'Herbicide', local_name: 'तणनाशक', group: 'protection', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 8 },
  { name: 'Daily Labour', local_name: 'रोजंदारी मजुरी', group: 'labour', default_bearer: 'partner', default_farmer_pct: 0, default_partner_pct: 100, is_labour: true, sort_order: 9 },
  { name: 'Contract Labour', local_name: 'ठेका मजुरी', group: 'labour', default_bearer: 'partner', default_farmer_pct: 0, default_partner_pct: 100, is_labour: true, sort_order: 10 },
  { name: 'Piece Rate Labour', local_name: 'उच्चा मजुरी', group: 'labour', default_bearer: 'partner', default_farmer_pct: 0, default_partner_pct: 100, is_labour: true, sort_order: 11 },
  { name: 'Tractor Hire', local_name: 'ट्रॅक्टर भाडे', group: 'machinery', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 12 },
  { name: 'Fuel', local_name: 'इंधन', group: 'machinery', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 13 },
  { name: 'Electricity', local_name: 'वीज बिल', group: 'irrigation', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 14 },
  { name: 'Pump Repair', local_name: 'पंप दुरुस्ती', group: 'irrigation', default_bearer: 'farmer', default_farmer_pct: 100, default_partner_pct: 0, is_labour: false, sort_order: 15 },
  { name: 'Drip Fittings', local_name: 'ठिबक सिंचन साहित्य', group: 'irrigation', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 16 },
  { name: 'Transport', local_name: 'वाहतूक', group: 'transport', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 17 },
  { name: 'Commission', local_name: 'आडत / कमिशन', group: 'selling', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 18 },
  { name: 'Hamali', local_name: 'हमाली', group: 'selling', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 19 },
  { name: 'Packaging', local_name: 'पॅकेजिंग', group: 'packaging', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 20 },
  { name: 'Land Rent', local_name: 'जमीन भाडे', group: 'land', default_bearer: 'farmer', default_farmer_pct: 100, default_partner_pct: 0, is_labour: false, sort_order: 21 },
  { name: 'Insurance', local_name: 'पीक विमा', group: 'other', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 22 },
  { name: 'Miscellaneous', local_name: 'इतर खर्च', group: 'other', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 23 },
  { name: 'Saplings', local_name: 'रोपे', group: 'seeds', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, is_establishment: true, sort_order: 24 },
  { name: 'Drip & Irrigation Installation', local_name: 'ठिबक व सिंचन उभारणी', group: 'irrigation', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, is_establishment: true, sort_order: 25 },
  { name: 'Fencing', local_name: 'कुंपण', group: 'land', default_bearer: 'farmer', default_farmer_pct: 100, default_partner_pct: 0, is_labour: false, is_establishment: true, sort_order: 26 },
  { name: 'Land Development', local_name: 'जमीन विकास', group: 'land', default_bearer: 'farmer', default_farmer_pct: 100, default_partner_pct: 0, is_labour: false, is_establishment: true, sort_order: 27 },
  { name: 'Initial Soil Preparation', local_name: 'प्रारंभिक जमीन मशागत', group: 'land', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, is_establishment: true, sort_order: 28 }
];

export interface SeedCropTemplate {
  name: string;
  local_name: string;
  default_mode: 'batch' | 'orchard';
  sale_unit: 'kg' | 'quintal' | 'dozen' | 'tonne';
  is_perennial: boolean;
  typical_days: number;
}

export const CROP_MASTER: SeedCropTemplate[] = [
  { name: 'Tomato', local_name: 'टोमॅटो', default_mode: 'batch', sale_unit: 'kg', is_perennial: false, typical_days: 110 },
  { name: 'Cucumber', local_name: 'काकडी', default_mode: 'batch', sale_unit: 'kg', is_perennial: false, typical_days: 65 },
  { name: 'Onion', local_name: 'कांदा', default_mode: 'batch', sale_unit: 'quintal', is_perennial: false, typical_days: 120 },
  { name: 'Grapes', local_name: 'द्राक्षे', default_mode: 'orchard', sale_unit: 'kg', is_perennial: true, typical_days: 150 },
  { name: 'Mango', local_name: 'आंबा', default_mode: 'orchard', sale_unit: 'dozen', is_perennial: true, typical_days: 180 },
  { name: 'Pomegranate', local_name: 'डाळिंब', default_mode: 'orchard', sale_unit: 'kg', is_perennial: true, typical_days: 180 },
  { name: 'Sugarcane', local_name: 'ऊस', default_mode: 'batch', sale_unit: 'tonne', is_perennial: false, typical_days: 365 },
  { name: 'Soybean', local_name: 'सोयाबीन', default_mode: 'batch', sale_unit: 'quintal', is_perennial: false, typical_days: 100 },
  { name: 'Banana', local_name: 'केळी', default_mode: 'orchard', sale_unit: 'quintal', is_perennial: true, typical_days: 300 },
  { name: 'Chilli', local_name: 'मिरची', default_mode: 'batch', sale_unit: 'kg', is_perennial: false, typical_days: 140 }
];
