export interface SearchTrack {
  id: string;
  track_id?: string;
  title: string;
  artist: string;
  artwork: string;
  stream_url: string;
}

export const SEARCH_TRACKS: SearchTrack[] = [
  {
    id: 'track-1',
    title: 'Kesariya (Road Trip Mix)',
    artist: 'Arijit Singh',
    artwork: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=400&q=80',
    stream_url: "https://web.saavncdn.com/801/494fac27d2b65823548df09a02a56e78_96.mp4?Expires=1797203571&Signature=p7TljFxV8Z0c0VGdH9apQEL9tYO1Ntu5wqhWhPnTHZ1gH8uz-uml183TC8fLHF2FFNka3VAn98RaV80LpaeFEjok3ElqLCgGSkALOM-XuScsNBTPeSfarRep4JBBjq~rDY3jL2X6XJU-6G8rkwKW1IW~c0gohUbPBst07P0i~GMCYdnbBiHXvbrdVAbDaTd1k3T4HcTFtrFrP5qbUpqOZWRGGc9OPZvhswLvDtRoqJCn8YusxiTtJdD9td3d4moRU-3CR1T2A6VKFR7DJUpd02ekrdYrDKVcilwICcF5fIW11~rJNKS3ohXyXnJ5D1o3uSDQx-DR~O0Ra9Q-z4ynIA__&Key-Pair-Id=APKAJB334VX63D3WJ5ZQ",
    track_id: "RFg6UxVoD1l" // <-- Yahan JioSaavn wali ID daalein
  },
  {
    id: 'track-2',
    track_id: 'ilahi-id',
    title: 'Ilahi',
    artist: 'Arijit Singh',
    artwork: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=400&q=80',
    stream_url: 'https://my-cdn.com/ilahi.mp4',
  },
  {
    id: 'track-3',
    track_id: 'safarnama-id',
    title: 'Safarnama',
    artist: 'Lucky Ali',
    artwork: 'https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=400&q=80',
    stream_url: 'https://my-cdn.com/safarnama.mp4',
  },
  {
    id: 'track-4',
    track_id: 'khaabon-ke-parinday-id',
    title: 'Khaabon Ke Parinday',
    artist: 'Mohit Chauhan, Alyssa Mendonsa',
    artwork: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=400&q=80',
    stream_url: 'https://my-cdn.com/khaabon-ke-parinday.mp4',
  },
  {
    id: 'track-5',
    track_id: 'kun-faya-kun-id',
    title: 'Kun Faya Kun',
    artist: 'A.R. Rahman, Javed Ali, Mohit Chauhan',
    artwork: 'https://images.unsplash.com/photo-1459749411175-04bf5292ceea?w=400&q=80',
    stream_url: 'https://my-cdn.com/kun-faya-kun.mp4',
  },
  {
    id: 'track-6',
    track_id: 'hairat-id',
    title: 'Hairat',
    artist: 'Lucky Ali',
    artwork: 'https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?w=400&q=80',
    stream_url: 'https://my-cdn.com/hairat.mp4',
  },
];
