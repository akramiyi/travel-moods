export interface SearchTrack {
  id: string;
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
    stream_url: 'https://my-cdn.com/kesariya.mp4',
  },
  {
    id: 'track-2',
    title: 'Ilahi',
    artist: 'Arijit Singh',
    artwork: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=400&q=80',
    stream_url: 'https://my-cdn.com/ilahi.mp4',
  },
  {
    id: 'track-3',
    title: 'Safarnama',
    artist: 'Lucky Ali',
    artwork: 'https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=400&q=80',
    stream_url: 'https://my-cdn.com/safarnama.mp4',
  },
  {
    id: 'track-4',
    title: 'Khaabon Ke Parinday',
    artist: 'Mohit Chauhan, Alyssa Mendonsa',
    artwork: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=400&q=80',
    stream_url: 'https://my-cdn.com/khaabon-ke-parinday.mp4',
  },
  {
    id: 'track-5',
    title: 'Kun Faya Kun',
    artist: 'A.R. Rahman, Javed Ali, Mohit Chauhan',
    artwork: 'https://images.unsplash.com/photo-1459749411175-04bf5292ceea?w=400&q=80',
    stream_url: 'https://my-cdn.com/kun-faya-kun.mp4',
  },
  {
    id: 'track-6',
    title: 'Hairat',
    artist: 'Lucky Ali',
    artwork: 'https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?w=400&q=80',
    stream_url: 'https://my-cdn.com/hairat.mp4',
  },
];
