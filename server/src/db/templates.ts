import type { LocalizedNamesMap } from '../utils/localizedNames.js';

export interface SeedCategoryTemplate {
  name: string;
  names: LocalizedNamesMap;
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
  { name: 'Seeds', names: { en: 'Seeds', mr: 'बियाणे', hi: 'बीज' }, group: 'seeds', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 1 },
  { name: 'Fertiliser', names: { en: 'Fertiliser', mr: 'रासायनिक खते', hi: 'रासायनिक खाद' }, group: 'nutrition', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 2 },
  { name: 'Organic Manure', names: { en: 'Organic Manure', mr: 'सेंद्रिय खत', hi: 'जैविक खाद' }, group: 'nutrition', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 3 },
  { name: 'Micronutrients', names: { en: 'Micronutrients', mr: 'सूक्ष्म अन्नद्रव्ये', hi: 'सूक्ष्म पोषक तत्व' }, group: 'nutrition', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 4 },
  { name: 'Pesticide', names: { en: 'Pesticide', mr: 'कीटकनाशक', hi: 'कीटनाशक' }, group: 'protection', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 5 },
  { name: 'Fungicide', names: { en: 'Fungicide', mr: 'बुरशीनाशक', hi: 'फफूंदनाशक' }, group: 'protection', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 6 },
  { name: 'Insecticide', names: { en: 'Insecticide', mr: 'कीडनाशक', hi: 'कीटनाशक दवा' }, group: 'protection', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 7 },
  { name: 'Herbicide', names: { en: 'Herbicide', mr: 'तणनाशक', hi: 'खरपतवारनाशक' }, group: 'protection', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 8 },
  { name: 'Daily Labour', names: { en: 'Daily Labour', mr: 'रोजंदारी मजुरी', hi: 'दैनिक मजदूरी' }, group: 'labour', default_bearer: 'partner', default_farmer_pct: 0, default_partner_pct: 100, is_labour: true, sort_order: 9 },
  { name: 'Contract Labour', names: { en: 'Contract Labour', mr: 'ठेका मजुरी', hi: 'ठेका मजदूरी' }, group: 'labour', default_bearer: 'partner', default_farmer_pct: 0, default_partner_pct: 100, is_labour: true, sort_order: 10 },
  { name: 'Piece Rate Labour', names: { en: 'Piece Rate Labour', mr: 'उच्चा मजुरी', hi: 'काम-आधारित मजदूरी' }, group: 'labour', default_bearer: 'partner', default_farmer_pct: 0, default_partner_pct: 100, is_labour: true, sort_order: 11 },
  { name: 'Tractor Hire', names: { en: 'Tractor Hire', mr: 'ट्रॅक्टर भाडे', hi: 'ट्रैक्टर किराया' }, group: 'machinery', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 12 },
  { name: 'Fuel', names: { en: 'Fuel', mr: 'इंधन', hi: 'ईंधन' }, group: 'machinery', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 13 },
  { name: 'Electricity', names: { en: 'Electricity', mr: 'वीज बिल', hi: 'बिजली बिल' }, group: 'irrigation', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 14 },
  { name: 'Pump Repair', names: { en: 'Pump Repair', mr: 'पंप दुरुस्ती', hi: 'पंप मरम्मत' }, group: 'irrigation', default_bearer: 'farmer', default_farmer_pct: 100, default_partner_pct: 0, is_labour: false, sort_order: 15 },
  { name: 'Drip Fittings', names: { en: 'Drip Fittings', mr: 'ठिबक सिंचन साहित्य', hi: 'ड्रिप सिंचाई सामग्री' }, group: 'irrigation', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 16 },
  { name: 'Transport', names: { en: 'Transport', mr: 'वाहतूक', hi: 'परिवहन / भाड़ा' }, group: 'transport', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 17 },
  { name: 'Commission', names: { en: 'Commission', mr: 'आडत / कमिशन', hi: 'आढ़त / कमीशन' }, group: 'selling', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 18 },
  { name: 'Hamali', names: { en: 'Hamali', mr: 'हमाली', hi: 'हमाली' }, group: 'selling', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 19 },
  { name: 'Packaging', names: { en: 'Packaging', mr: 'पॅकेजिंग', hi: 'पैकेजिंग' }, group: 'packaging', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 20 },
  { name: 'Land Rent', names: { en: 'Land Rent', mr: 'जमीन भाडे', hi: 'भूमि किराया' }, group: 'land', default_bearer: 'farmer', default_farmer_pct: 100, default_partner_pct: 0, is_labour: false, sort_order: 21 },
  { name: 'Insurance', names: { en: 'Insurance', mr: 'पीक विमा', hi: 'फसल बीमा' }, group: 'other', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 22 },
  { name: 'Miscellaneous', names: { en: 'Miscellaneous', mr: 'इतर खर्च', hi: 'अन्य खर्च' }, group: 'other', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, sort_order: 23 },
  { name: 'Saplings', names: { en: 'Saplings', mr: 'रोपे', hi: 'पौधे' }, group: 'seeds', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, is_establishment: true, sort_order: 24 },
  { name: 'Drip & Irrigation Installation', names: { en: 'Drip & Irrigation Installation', mr: 'ठिबक व सिंचन उभारणी', hi: 'ड्रिप और सिंचाई स्थापना' }, group: 'irrigation', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, is_establishment: true, sort_order: 25 },
  { name: 'Fencing', names: { en: 'Fencing', mr: 'कुंपण', hi: 'बाड़ / तारबंदी' }, group: 'land', default_bearer: 'farmer', default_farmer_pct: 100, default_partner_pct: 0, is_labour: false, is_establishment: true, sort_order: 26 },
  { name: 'Land Development', names: { en: 'Land Development', mr: 'जमीन विकास', hi: 'भूमि विकास' }, group: 'land', default_bearer: 'farmer', default_farmer_pct: 100, default_partner_pct: 0, is_labour: false, is_establishment: true, sort_order: 27 },
  { name: 'Initial Soil Preparation', names: { en: 'Initial Soil Preparation', mr: 'प्रारंभिक जमीन मशागत', hi: 'प्रारंभिक भूमि तैयारी' }, group: 'land', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50, is_labour: false, is_establishment: true, sort_order: 28 }
];

export interface SeedCropTemplate {
  name: string;
  names: LocalizedNamesMap;
  default_mode: 'batch' | 'orchard';
  sale_unit: 'kg' | 'quintal' | 'dozen' | 'tonne';
  is_perennial: boolean;
  typical_days: number;
}

export const CROP_MASTER: SeedCropTemplate[] = [
  { name: 'Tomato', names: { en: 'Tomato', mr: 'टोमॅटो', hi: 'टमाटर' }, default_mode: 'batch', sale_unit: 'kg', is_perennial: false, typical_days: 110 },
  { name: 'Cucumber', names: { en: 'Cucumber', mr: 'काकडी', hi: 'खीरा' }, default_mode: 'batch', sale_unit: 'kg', is_perennial: false, typical_days: 65 },
  { name: 'Onion', names: { en: 'Onion', mr: 'कांदा', hi: 'प्याज' }, default_mode: 'batch', sale_unit: 'quintal', is_perennial: false, typical_days: 120 },
  { name: 'Grapes', names: { en: 'Grapes', mr: 'द्राक्षे', hi: 'अंगूर' }, default_mode: 'orchard', sale_unit: 'kg', is_perennial: true, typical_days: 150 },
  { name: 'Mango', names: { en: 'Mango', mr: 'आंबा', hi: 'आम' }, default_mode: 'orchard', sale_unit: 'dozen', is_perennial: true, typical_days: 180 },
  { name: 'Pomegranate', names: { en: 'Pomegranate', mr: 'डाळिंब', hi: 'अनार' }, default_mode: 'orchard', sale_unit: 'kg', is_perennial: true, typical_days: 180 },
  { name: 'Sugarcane', names: { en: 'Sugarcane', mr: 'ऊस', hi: 'गन्ना' }, default_mode: 'batch', sale_unit: 'tonne', is_perennial: false, typical_days: 365 },
  { name: 'Soybean', names: { en: 'Soybean', mr: 'सोयाबीन', hi: 'सोयाबीन' }, default_mode: 'batch', sale_unit: 'quintal', is_perennial: false, typical_days: 100 },
  { name: 'Banana', names: { en: 'Banana', mr: 'केळी', hi: 'केला' }, default_mode: 'orchard', sale_unit: 'quintal', is_perennial: true, typical_days: 300 },
  { name: 'Chilli', names: { en: 'Chilli', mr: 'मिरची', hi: 'मिर्च' }, default_mode: 'batch', sale_unit: 'kg', is_perennial: false, typical_days: 140 }
];
