export interface MaharashtraPlacePreset {
  name: string;
  district: string;
  state: string;
  lat: number;
  lng: number;
}

export const MAHARASHTRA_PLACES: MaharashtraPlacePreset[] = [
  { name: 'Pune', district: 'Pune', state: 'Maharashtra', lat: 18.5204, lng: 73.8567 },
  { name: 'Baramati', district: 'Pune', state: 'Maharashtra', lat: 18.1517, lng: 74.5764 },
  { name: 'Indapur', district: 'Pune', state: 'Maharashtra', lat: 18.1135, lng: 75.0273 },
  { name: 'Junnar', district: 'Pune', state: 'Maharashtra', lat: 19.2089, lng: 73.8744 },
  { name: 'Nashik', district: 'Nashik', state: 'Maharashtra', lat: 19.9975, lng: 73.7898 },
  { name: 'Niphad', district: 'Nashik', state: 'Maharashtra', lat: 20.0756, lng: 74.1095 },
  { name: 'Lasalgaon', district: 'Nashik', state: 'Maharashtra', lat: 20.1456, lng: 74.2286 },
  { name: 'Malegaon', district: 'Nashik', state: 'Maharashtra', lat: 20.5579, lng: 74.5089 },
  { name: 'Satara', district: 'Satara', state: 'Maharashtra', lat: 17.6805, lng: 74.0183 },
  { name: 'Karad', district: 'Satara', state: 'Maharashtra', lat: 17.2896, lng: 74.1818 },
  { name: 'Sangli', district: 'Sangli', state: 'Maharashtra', lat: 16.8524, lng: 74.5815 },
  { name: 'Miraj', district: 'Sangli', state: 'Maharashtra', lat: 16.8222, lng: 74.6509 },
  { name: 'Kolhapur', district: 'Kolhapur', state: 'Maharashtra', lat: 16.705, lng: 74.2433 },
  { name: 'Ahmednagar', district: 'Ahmednagar', state: 'Maharashtra', lat: 19.0948, lng: 74.748 },
  { name: 'Shrirampur', district: 'Ahmednagar', state: 'Maharashtra', lat: 19.6223, lng: 74.6584 },
  { name: 'Rahata', district: 'Ahmednagar', state: 'Maharashtra', lat: 19.7176, lng: 74.4806 },
  { name: 'Solapur', district: 'Solapur', state: 'Maharashtra', lat: 17.6599, lng: 75.9064 },
  { name: 'Pandharpur', district: 'Solapur', state: 'Maharashtra', lat: 17.6795, lng: 75.3249 },
  { name: 'Jalgaon', district: 'Jalgaon', state: 'Maharashtra', lat: 21.0077, lng: 75.5626 },
  { name: 'Aurangabad', district: 'Aurangabad', state: 'Maharashtra', lat: 19.8762, lng: 75.3433 },
  { name: 'Latur', district: 'Latur', state: 'Maharashtra', lat: 18.4088, lng: 76.5604 },
  { name: 'Nagpur', district: 'Nagpur', state: 'Maharashtra', lat: 21.1458, lng: 79.0882 },
  { name: 'Amravati', district: 'Amravati', state: 'Maharashtra', lat: 20.9374, lng: 77.7796 },
  { name: 'Akola', district: 'Akola', state: 'Maharashtra', lat: 20.7002, lng: 77.0082 },
  { name: 'Ratnagiri', district: 'Ratnagiri', state: 'Maharashtra', lat: 16.9902, lng: 73.312 }
];

export function resolveMaharashtraCoords(village?: string, district?: string): {
  label: string;
  lat: number;
  lng: number;
} {
  const candidates = [village, district]
    .map((v) => String(v ?? '').trim().toLowerCase())
    .filter(Boolean);

  for (const term of candidates) {
    const match = MAHARASHTRA_PLACES.find(
      (p) => p.name.toLowerCase() === term || p.district.toLowerCase() === term
    );
    if (match) {
      return {
        label: village?.trim() || match.name,
        lat: match.lat,
        lng: match.lng
      };
    }
  }

  return {
    label: village?.trim() || district?.trim() || 'Pune',
    lat: 18.5204,
    lng: 73.8567
  };
}
