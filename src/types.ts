export interface TrackArtistRef {
  id: string;
  name: string;
}

export interface Track {
  id: string;
  track_id?: string;
  youtubeId: string;
  audioUrl?: string;
  stream_url?: string;
  rawAudioUrl?: string;
  title: string;
  artist: string;
  artistRefs?: TrackArtistRef[];
  album: string;
  year: string;
  duration: string;
  coverUrl: string;
  lyricsSnippet?: string;
  playCount?: number;
  language?: string;
  sourceChannel?: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  sourceMood?: string;
  source?: 'youtube' | 'jamendo' | 'freetouse' | 'itunes-preview';
  isPreview?: boolean;
}

export interface Quote {
  id: number;
  text: string;
  speaker: string;
  year: string;
  tag: string;
}

export interface ChatMessage {
  id: string;
  sender: string;
  avatar: string;
  text: string;
  time: string;
  isMe?: boolean;
  isBuzz?: boolean;
}

export interface OrkutScrap {
  id: string;
  author: string;
  time: string;
  message: string;
  fansCount: number;
}

export interface CyberService {
  name: string;
  price: string;
  unit: string;
  icon: string;
  description: string;
}
