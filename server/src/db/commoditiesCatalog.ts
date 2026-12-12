import { normalizeLocalizedNames, type LocalizedNamesMap } from '../utils/localizedNames.js';
import CommodityMaster, { type CommodityCategory } from './models/CommodityMaster.js';

export interface CommoditySeedEntry {
  canonical_key: string;
  canonical_name: string;
  names: LocalizedNamesMap;
  category: CommodityCategory;
  aliases: string[];
}

export const COMMODITY_CATALOG: readonly CommoditySeedEntry[] = [
  // Vegetables
  { canonical_key: 'tomato', canonical_name: 'Tomato', names: { en: 'Tomato', mr: 'टोमॅटो', hi: 'टमाटर' }, category: 'vegetable', aliases: ['tomatoes', 'tomato hybrid', 'टोमॅटो', 'टमाटर'] },
  { canonical_key: 'onion', canonical_name: 'Onion', names: { en: 'Onion', mr: 'कांदा', hi: 'प्याज' }, category: 'vegetable', aliases: ['onions', 'red onion', 'onion green', 'कांदा', 'प्याज'] },
  { canonical_key: 'potato', canonical_name: 'Potato', names: { en: 'Potato', mr: 'बटाटा', hi: 'आलू' }, category: 'vegetable', aliases: ['potatoes', 'बटाटा', 'आलू'] },
  { canonical_key: 'brinjal', canonical_name: 'Brinjal', names: { en: 'Brinjal', mr: 'वांगी', hi: 'बैंगन' }, category: 'vegetable', aliases: ['eggplant', 'aubergine', 'baingan', 'वांगी', 'वांगे', 'बैंगन'] },
  { canonical_key: 'bhindi', canonical_name: 'Okra (Bhindi)', names: { en: 'Okra (Bhindi)', mr: 'भेंडी', hi: 'भिंडी' }, category: 'vegetable', aliases: ['bhindi', 'ladies finger', 'okra', 'bhindi(ladies finger)', 'भेंडी', 'भिंडी'] },
  { canonical_key: 'cabbage', canonical_name: 'Cabbage', names: { en: 'Cabbage', mr: 'कोबी', hi: 'पत्तागोभी' }, category: 'vegetable', aliases: ['पत्ता कोबी', 'कोबी', 'पत्तागोभी'] },
  { canonical_key: 'cauliflower', canonical_name: 'Cauliflower', names: { en: 'Cauliflower', mr: 'फुलकोबी', hi: 'फूलगोभी' }, category: 'vegetable', aliases: ['फुलकोबी', 'फ्लॉवर', 'गोभी', 'फूलगोभी'] },
  { canonical_key: 'green chilli', canonical_name: 'Green Chilli', names: { en: 'Green Chilli', mr: 'हिरवी मिरची', hi: 'हरी मिर्च' }, category: 'vegetable', aliases: ['chilly', 'chillies', 'green chili', 'हिरवी मिरची', 'मिरची', 'हरी मिर्च'] },
  { canonical_key: 'capsicum', canonical_name: 'Capsicum', names: { en: 'Capsicum', mr: 'ढोबळी मिरची', hi: 'शिमला मिर्च' }, category: 'vegetable', aliases: ['chilly capsicum', 'shimla mirch', 'bell pepper', 'ढोबळी मिरची', 'शिमला मिरची', 'शिमला मिर्च'] },
  { canonical_key: 'bitter gourd', canonical_name: 'Bitter Gourd', names: { en: 'Bitter Gourd', mr: 'कारले', hi: 'करेला' }, category: 'vegetable', aliases: ['bittergourd', 'karela', 'कारले', 'कारली', 'करेला'] },
  { canonical_key: 'bottle gourd', canonical_name: 'Bottle Gourd', names: { en: 'Bottle Gourd', mr: 'दुधी भोपळा', hi: 'लौकी' }, category: 'vegetable', aliases: ['bottlegourd', 'lauki', 'dudhi', 'दुधी', 'दुधी भोपळा', 'लौकी'] },
  { canonical_key: 'ridge gourd', canonical_name: 'Ridge Gourd', names: { en: 'Ridge Gourd', mr: 'दोडका', hi: 'तोरई' }, category: 'vegetable', aliases: ['ridgeguard', 'ridgeguard(tori)', 'tori', 'dodka', 'दोडका', 'तोरई'] },
  { canonical_key: 'snake gourd', canonical_name: 'Snake Gourd', names: { en: 'Snake Gourd', mr: 'पडवळ', hi: 'चिचिंडा' }, category: 'vegetable', aliases: ['snakeguard', 'padwal', 'पडवळ', 'चिचिंडा'] },
  { canonical_key: 'pointed gourd', canonical_name: 'Pointed Gourd', names: { en: 'Pointed Gourd', mr: 'परवर', hi: 'परवल' }, category: 'vegetable', aliases: ['parval', 'pointed gourd(parval)', 'परवर', 'परवल'] },
  { canonical_key: 'little gourd', canonical_name: 'Little Gourd', names: { en: 'Little Gourd', mr: 'तोंडली', hi: 'कुंदरू' }, category: 'vegetable', aliases: ['kundru', 'tendli', 'little gourd(kundru)', 'तोंडली', 'कुंदरू'] },
  { canonical_key: 'pumpkin', canonical_name: 'Pumpkin', names: { en: 'Pumpkin', mr: 'लाल भोपळा', hi: 'कद्दू' }, category: 'vegetable', aliases: ['red pumpkin', 'भोपळा', 'लाल भोपळा', 'काशीफळ', 'कद्दू'] },
  { canonical_key: 'cucumber', canonical_name: 'Cucumber', names: { en: 'Cucumber', mr: 'काकडी', hi: 'खीरा' }, category: 'vegetable', aliases: ['cucumbar', 'cucumbar(kheera)', 'kheera', 'kakdi', 'काकडी', 'खीरा'] },
  { canonical_key: 'carrot', canonical_name: 'Carrot', names: { en: 'Carrot', mr: 'गाजर', hi: 'गाजर' }, category: 'vegetable', aliases: ['gajar', 'गाजर'] },
  { canonical_key: 'beetroot', canonical_name: 'Beetroot', names: { en: 'Beetroot', mr: 'बीट', hi: 'चुकंदर' }, category: 'vegetable', aliases: ['beet root', 'beet', 'बीट', 'चुकंदर'] },
  { canonical_key: 'radish', canonical_name: 'Radish', names: { en: 'Radish', mr: 'मुळा', hi: 'मूली' }, category: 'vegetable', aliases: ['raddish', 'mula', 'mooli', 'मुळा', 'मूली'] },
  { canonical_key: 'sweet potato', canonical_name: 'Sweet Potato', names: { en: 'Sweet Potato', mr: 'रताळे', hi: 'शकरकंद' }, category: 'vegetable', aliases: ['ratale', 'shakarkand', 'रताळे', 'शकरकंद'] },
  { canonical_key: 'drumstick', canonical_name: 'Drumstick', names: { en: 'Drumstick', mr: 'शेवगा', hi: 'सहजन' }, category: 'vegetable', aliases: ['moringa', 'shevga', 'शेवगा', 'शेवग्याच्या शेंगा', 'सहजन'] },
  { canonical_key: 'cluster beans', canonical_name: 'Cluster Beans (Guar)', names: { en: 'Cluster Beans (Guar)', mr: 'गवार', hi: 'ग्वार फली' }, category: 'vegetable', aliases: ['guar', 'gavar', 'गवार', 'ग्वार फली'] },
  { canonical_key: 'french beans', canonical_name: 'French Beans', names: { en: 'French Beans', mr: 'फरसबी', hi: 'फ्रेंच बीन्स' }, category: 'vegetable', aliases: ['french beans(frasbean)', 'frasbean', 'beans', 'फरसबी', 'घेवडा', 'फ्रेंच बीन्स'] },
  { canonical_key: 'green peas', canonical_name: 'Green Peas', names: { en: 'Green Peas', mr: 'मटार', hi: 'हरी मटर' }, category: 'vegetable', aliases: ['peas', 'matar', 'मटार', 'वाटाणा', 'हरी मटर'] },
  { canonical_key: 'spinach', canonical_name: 'Spinach', names: { en: 'Spinach', mr: 'पालक', hi: 'पालक' }, category: 'vegetable', aliases: ['palak', 'पालक'] },
  { canonical_key: 'fenugreek leaves', canonical_name: 'Fenugreek (Methi)', names: { en: 'Fenugreek (Methi)', mr: 'मेथी', hi: 'मेथी पत्ता' }, category: 'vegetable', aliases: ['methi', 'methi(leaves)', 'मेथी'] },
  { canonical_key: 'coriander leaves', canonical_name: 'Coriander Leaves', names: { en: 'Coriander Leaves', mr: 'कोथिंबीर', hi: 'हरा धनिया' }, category: 'vegetable', aliases: ['coriander(leaves)', 'kothimbir', 'dhaniya leaves', 'कोथिंबीर', 'हरा धनिया'] },
  { canonical_key: 'elephant yam', canonical_name: 'Elephant Yam (Suran)', names: { en: 'Elephant Yam (Suran)', mr: 'सुरण', hi: 'जिमीकंद (सूरन)' }, category: 'vegetable', aliases: ['elephant yam(suran)/amorphophallus', 'suran', 'amorphophallus', 'सुरण', 'सूरन'] },
  { canonical_key: 'garlic', canonical_name: 'Garlic', names: { en: 'Garlic', mr: 'लसूण', hi: 'लहसुन' }, category: 'spice', aliases: ['lasun', 'lahsun', 'लसूण', 'लहसुन'] },
  { canonical_key: 'ginger', canonical_name: 'Ginger', names: { en: 'Ginger', mr: 'आले', hi: 'अदरक' }, category: 'spice', aliases: ['ginger(green)', 'adrak', 'ale', 'आले', 'अद्रक', 'अदरक'] },
  { canonical_key: 'lemon', canonical_name: 'Lemon / Lime', names: { en: 'Lemon / Lime', mr: 'लिंबू', hi: 'नींबू' }, category: 'fruit', aliases: ['lime', 'nimbu', 'limbu', 'लिंबू', 'नींबू'] },

  // Fruits
  { canonical_key: 'mango', canonical_name: 'Mango', names: { en: 'Mango', mr: 'आंबा', hi: 'आम' }, category: 'fruit', aliases: ['mango(raw-ripe)', 'mangoes', 'kesar mango', 'alphonso', 'आंबा', 'आम'] },
  { canonical_key: 'grapes', canonical_name: 'Grapes', names: { en: 'Grapes', mr: 'द्राक्षे', hi: 'अंगूर' }, category: 'fruit', aliases: ['grape', 'angoor', 'द्राक्षे', 'अंगूर'] },
  { canonical_key: 'pomegranate', canonical_name: 'Pomegranate', names: { en: 'Pomegranate', mr: 'डाळिंब', hi: 'अनार' }, category: 'fruit', aliases: ['anar', 'dalimb', 'डाळिंब', 'अनार'] },
  { canonical_key: 'banana', canonical_name: 'Banana', names: { en: 'Banana', mr: 'केळी', hi: 'केला' }, category: 'fruit', aliases: ['banana - green', 'banana green', 'keli', 'kela', 'केळी', 'केला'] },
  { canonical_key: 'papaya', canonical_name: 'Papaya', names: { en: 'Papaya', mr: 'पपई', hi: 'पपीता' }, category: 'fruit', aliases: ['papita', 'papai', 'पपई', 'पपीता'] },
  { canonical_key: 'watermelon', canonical_name: 'Watermelon', names: { en: 'Watermelon', mr: 'कलिंगड', hi: 'तरबूज' }, category: 'fruit', aliases: ['water melon', 'tarbooj', 'kalingad', 'कलिंगड', 'टरबूज', 'तरबूज'] },
  { canonical_key: 'muskmelon', canonical_name: 'Muskmelon', names: { en: 'Muskmelon', mr: 'खरबूज', hi: 'खरबूजा' }, category: 'fruit', aliases: ['karbuja', 'karbuja(musk melon)', 'kharbuja', 'खरबूज', 'खरबूजा'] },
  { canonical_key: 'guava', canonical_name: 'Guava', names: { en: 'Guava', mr: 'पेरू', hi: 'अमरूद' }, category: 'fruit', aliases: ['peru', 'amrood', 'पेरू', 'अमरूद'] },
  { canonical_key: 'sapota', canonical_name: 'Sapota (Chikoo)', names: { en: 'Sapota (Chikoo)', mr: 'चिकू', hi: 'चीकू' }, category: 'fruit', aliases: ['chikoos', 'chikoos(sapota)', 'chikoo', 'चिकू', 'चीकू'] },
  { canonical_key: 'sweet lime', canonical_name: 'Sweet Lime (Mosambi)', names: { en: 'Sweet Lime (Mosambi)', mr: 'मोसंबी', hi: 'मौसंबी' }, category: 'fruit', aliases: ['mousambi', 'mousambi(sweet lime)', 'mosambi', 'मोसंबी', 'मौसंबी'] },
  { canonical_key: 'orange', canonical_name: 'Orange', names: { en: 'Orange', mr: 'संत्रा', hi: 'संतरा' }, category: 'fruit', aliases: ['santra', 'nagpur orange', 'संत्रा', 'संत्रे', 'संतरा'] },
  { canonical_key: 'custard apple', canonical_name: 'Custard Apple', names: { en: 'Custard Apple', mr: 'सीताफळ', hi: 'शरीफा / सीताफल' }, category: 'fruit', aliases: ['seetapal', 'sitaphal', 'सीताफळ', 'शरीफा', 'सीताफल'] },
  { canonical_key: 'apple', canonical_name: 'Apple', names: { en: 'Apple', mr: 'सफरचंद', hi: 'सेब' }, category: 'fruit', aliases: ['seb', 'सफरचंद', 'सेब'] },
  { canonical_key: 'pineapple', canonical_name: 'Pineapple', names: { en: 'Pineapple', mr: 'अननस', hi: 'अनानास' }, category: 'fruit', aliases: ['ananas', 'अननस', 'अनानास'] },
  { canonical_key: 'pear', canonical_name: 'Pear', names: { en: 'Pear', mr: 'नासपती', hi: 'नाशपाती' }, category: 'fruit', aliases: ['pear(marasebu)', 'marasebu', 'नासपती', 'नाशपाती'] },
  { canonical_key: 'amla', canonical_name: 'Amla', names: { en: 'Amla', mr: 'आवळा', hi: 'आंवला' }, category: 'fruit', aliases: ['amla(nelli kai)', 'nelli kai', 'avla', 'आवळा', 'आंवला'] },
  { canonical_key: 'jackfruit', canonical_name: 'Jackfruit', names: { en: 'Jackfruit', mr: 'फणस', hi: 'कटहल' }, category: 'fruit', aliases: ['jack fruit', 'jack fruit(ripe)', 'phanas', 'फणस', 'कटहल'] },
  { canonical_key: 'coconut', canonical_name: 'Coconut', names: { en: 'Coconut', mr: 'नारळ', hi: 'नारियल' }, category: 'fruit', aliases: ['nariyal', 'naral', 'नारळ', 'नारियल'] },

  // Grains & Cereals
  { canonical_key: 'wheat', canonical_name: 'Wheat', names: { en: 'Wheat', mr: 'गहू', hi: 'गेहूं' }, category: 'grain', aliases: ['gehu', 'gahu', 'गहू', 'गेहूं'] },
  { canonical_key: 'rice', canonical_name: 'Rice / Paddy (Pohe)', names: { en: 'Rice / Paddy (Pohe)', mr: 'तांदूळ / भात / पोहे', hi: 'चावल / धान / पोहा' }, category: 'grain', aliases: ['paddy', 'paddy(common)', 'poha', 'pohe', 'flattened rice', 'भात', 'तांदूळ', 'पोहे', 'चावल', 'धान', 'पोहा'] },
  { canonical_key: 'jowar', canonical_name: 'Jowar (Sorghum)', names: { en: 'Jowar (Sorghum)', mr: 'ज्वारी', hi: 'ज्वार' }, category: 'grain', aliases: ['jowar(sorghum)', 'sorghum', 'jwari', 'ज्वारी', 'ज्वार'] },
  { canonical_key: 'bajra', canonical_name: 'Bajra (Pearl Millet)', names: { en: 'Bajra (Pearl Millet)', mr: 'बाजरी', hi: 'बाजरा' }, category: 'grain', aliases: ['bajra(pearl millet/cumbu)', 'pearl millet', 'bajri', 'बाजरी', 'बाजरा'] },
  { canonical_key: 'maize', canonical_name: 'Maize (Corn)', names: { en: 'Maize (Corn)', mr: 'मका', hi: 'मक्का' }, category: 'grain', aliases: ['corn', 'maka', 'makka', 'मका', 'मक्का'] },

  // Pulses & Oilseeds
  { canonical_key: 'soybean', canonical_name: 'Soybean', names: { en: 'Soybean', mr: 'सोयाबीन', hi: 'सोयाबीन' }, category: 'pulse', aliases: ['soyabean', 'soyabeans', 'soya', 'सोयाबीन'] },
  { canonical_key: 'tur', canonical_name: 'Tur / Arhar (Red Gram)', names: { en: 'Tur / Arhar (Red Gram)', mr: 'तूर', hi: 'अरहर / तूर' }, category: 'pulse', aliases: ['red gram', 'red gram/arhar/tur(whole)', 'arhar', 'pigeon pea', 'toor', 'तूर', 'तूर डाळ', 'अरहर'] },
  { canonical_key: 'gram', canonical_name: 'Bengal Gram (Chana)', names: { en: 'Bengal Gram (Chana)', mr: 'हरभरा / चणा', hi: 'चना' }, category: 'pulse', aliases: ['bengal gram', 'bengal gram(gram)(whole)', 'bengal gram dal(chana dal)', 'chana', 'harbhara', 'हरभरा', 'चणा', 'चणा डाळ', 'चना'] },
  { canonical_key: 'moong', canonical_name: 'Green Gram (Moong)', names: { en: 'Green Gram (Moong)', mr: 'मूग', hi: 'मूंग' }, category: 'pulse', aliases: ['green gram', 'green gram(moong)(whole)', 'green gram dal(moong dal)', 'mung', 'मूग', 'मुग डाळ', 'मूंग'] },
  { canonical_key: 'urad', canonical_name: 'Black Gram (Urad)', names: { en: 'Black Gram (Urad)', mr: 'उडीद', hi: 'उड़द' }, category: 'pulse', aliases: ['black gram', 'black gram(urd beans)(whole)', 'black gram dal(urd dal)', 'urd', 'उडीद', 'उडद डाळ', 'उड़द'] },
  { canonical_key: 'masoor', canonical_name: 'Lentil (Masoor)', names: { en: 'Lentil (Masoor)', mr: 'मसूर', hi: 'मसूर' }, category: 'pulse', aliases: ['lentil', 'lentil(masur)(whole)', 'masur', 'मसूर'] },
  { canonical_key: 'cowpea', canonical_name: 'Cowpea (Chavli)', names: { en: 'Cowpea (Chavli)', mr: 'चवळी', hi: 'लोबिया' }, category: 'pulse', aliases: ['cowpea(lobia/karamani)', 'lobia', 'chavli', 'चवळी', 'लोबिया'] },
  { canonical_key: 'groundnut', canonical_name: 'Groundnut', names: { en: 'Groundnut', mr: 'भुईमूग / शेंगदाणे', hi: 'मूंगफली' }, category: 'pulse', aliases: ['ground nut seed', 'peanut', 'bhuimug', 'shengdane', 'भुईमूग', 'शेंगदाणे', 'मूंगफली'] },
  { canonical_key: 'safflower', canonical_name: 'Safflower (Kardi)', names: { en: 'Safflower (Kardi)', mr: 'करडई', hi: 'कुसुम (करडी)' }, category: 'pulse', aliases: ['kardi', 'karadai', 'करडई', 'कुसुम'] },

  // Spices & Dry Fruits
  { canonical_key: 'red chilli', canonical_name: 'Red Chilli', names: { en: 'Red Chilli', mr: 'लाल मिरची', hi: 'लाल मिर्च' }, category: 'spice', aliases: ['chili red', 'dry chilli', 'lal mirchi', 'लाल मिरची', 'लाल मिर्च'] },
  { canonical_key: 'turmeric', canonical_name: 'Turmeric', names: { en: 'Turmeric', mr: 'हळद', hi: 'हल्दी' }, category: 'spice', aliases: ['haldi', 'halad', 'हळद', 'हल्दी'] },
  { canonical_key: 'coriander seed', canonical_name: 'Coriander Seed (Dhane)', names: { en: 'Coriander Seed (Dhane)', mr: 'धणे', hi: 'साबुत धनिया' }, category: 'spice', aliases: ['corriander seed', 'coriander seed', 'dhaniya', 'dhane', 'धणे', 'धनिया'] },
  { canonical_key: 'cumin', canonical_name: 'Cumin (Jeera)', names: { en: 'Cumin (Jeera)', mr: 'जिरे', hi: 'जीरा' }, category: 'spice', aliases: ['cummin seed', 'cummin seed(jeera)', 'jeera', 'jire', 'जिरे', 'जीरा'] },
  { canonical_key: 'black pepper', canonical_name: 'Black Pepper', names: { en: 'Black Pepper', mr: 'काळी मिरी', hi: 'काली मिर्च' }, category: 'spice', aliases: ['kali miri', 'mirya', 'काळी मिरी', 'काली मिर्च'] },
  { canonical_key: 'cardamom', canonical_name: 'Cardamom', names: { en: 'Cardamom', mr: 'वेलदोडा', hi: 'इलायची' }, category: 'spice', aliases: ['elaichi', 'velchi', 'वेलदोडा', 'वेलची', 'इलायची'] },
  { canonical_key: 'cinnamon', canonical_name: 'Cinnamon', names: { en: 'Cinnamon', mr: 'दालचिनी', hi: 'दालचीनी' }, category: 'spice', aliases: ['cinamon', 'cinamon(dalchini)', 'dalchini', 'दालचिनी', 'दालचीनी'] },
  { canonical_key: 'cashewnut', canonical_name: 'Cashewnuts', names: { en: 'Cashewnuts', mr: 'काजू', hi: 'काजू' }, category: 'other', aliases: ['cashewnuts', 'cashew', 'kaju', 'काजू'] },
  { canonical_key: 'almond', canonical_name: 'Almond', names: { en: 'Almond', mr: 'बदाम', hi: 'बादाम' }, category: 'other', aliases: ['almond(badam)', 'badam', 'बदाम', 'बादाम'] },
  { canonical_key: 'arecanut', canonical_name: 'Arecanut (Supari)', names: { en: 'Arecanut (Supari)', mr: 'सुपारी', hi: 'सुपारी' }, category: 'other', aliases: ['arecanut(betelnut/supari)', 'supari', 'betelnut', 'सुपारी'] },

  // Cash Crops & Other
  { canonical_key: 'cotton', canonical_name: 'Cotton', names: { en: 'Cotton', mr: 'कापूस', hi: 'कपास' }, category: 'other', aliases: ['kapus', 'kapas', 'कापूस', 'कपास'] },
  { canonical_key: 'jaggery', canonical_name: 'Jaggery (Gur)', names: { en: 'Jaggery (Gur)', mr: 'गूळ', hi: 'गुड़' }, category: 'other', aliases: ['gur', 'gur(jaggery)', 'gul', 'गूळ', 'गुड़'] },
  { canonical_key: 'sugarcane', canonical_name: 'Sugarcane', names: { en: 'Sugarcane', mr: 'ऊस', hi: 'गन्ना' }, category: 'other', aliases: ['oos', 'gana', 'ऊस', 'गन्ना'] },
  { canonical_key: 'castor seed', canonical_name: 'Castor Seed', names: { en: 'Castor Seed', mr: 'एरंडी', hi: 'अरंडी' }, category: 'other', aliases: ['erandi', 'एरंडी', 'अरंडी'] }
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
    for (const loc of [entry.names.mr, entry.names.hi, entry.names.en]) {
      if (loc.trim()) {
        catalogAliasMap.set(loc.trim().toLowerCase(), entry);
      }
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
  names: LocalizedNamesMap;
  category: CommodityCategory;
}

export function resolveCanonicalCommodity(
  raw: string,
  runtimeDocs?: ReadonlyArray<{
    canonical_key: string;
    canonical_name: string;
    names?: Partial<LocalizedNamesMap> | null;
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
      const resolvedNames = normalizeLocalizedNames({
        names: doc.names,
        canonical_name: doc.canonical_name
      });
      const candidates = [
        doc.canonical_key,
        doc.canonical_name,
        resolvedNames.en,
        resolvedNames.mr,
        resolvedNames.hi,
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
          names: resolvedNames,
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
        names: { ...hit.names },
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
    names: { en: fallbackName, mr: '', hi: '' },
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
          names: entry.names,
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
    .select('canonical_key canonical_name names category aliases')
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
            names: resolved.names,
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
