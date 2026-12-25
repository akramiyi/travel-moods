export interface OnboardingLanguageOption {
  id: string;
  label: string;
  nativeLabel: string;
}

export interface OnboardingMoodOption {
  id: string;
  label: string;
  query: string;
}

export interface CuratedArtistOption {
  id: string;
  name: string;
  coverUrl: string;
  role: string;
  languages: string[];
}

export const ONBOARDING_LANGUAGES: OnboardingLanguageOption[] = [
  { id: 'hindi', label: 'Hindi', nativeLabel: 'हिन्दी' },
  { id: 'english', label: 'English', nativeLabel: 'EN' },
  { id: 'punjabi', label: 'Punjabi', nativeLabel: 'ਪੰਜਾਬੀ' },
  { id: 'tamil', label: 'Tamil', nativeLabel: 'தமிழ்' },
  { id: 'telugu', label: 'Telugu', nativeLabel: 'తెలుగు' },
  { id: 'marathi', label: 'Marathi', nativeLabel: 'मराठी' },
  { id: 'bengali', label: 'Bengali', nativeLabel: 'বাংলা' },
  { id: 'bhojpuri', label: 'Bhojpuri', nativeLabel: 'भोजपुरी' },
];

export const ONBOARDING_MOODS: OnboardingMoodOption[] = [
  { id: 'romantic', label: 'Romance', query: 'romantic' },
  { id: 'party', label: 'Party', query: 'party' },
  { id: 'lofi', label: 'Lo-Fi', query: 'chill lofi' },
  { id: 'sad', label: 'Sad', query: 'sad' },
  { id: 'workout', label: 'Workout', query: 'workout' },
  { id: 'retro', label: 'Retro', query: 'retro classic' },
  { id: 'sufi', label: 'Sufi / Devotional', query: 'sufi devotional' },
];

export const CURATED_ONBOARDING_ARTISTS: CuratedArtistOption[] = [
  {
    id: '459320',
    name: 'Arijit Singh',
    coverUrl: 'https://c.saavncdn.com/artists/Arijit_Singh_004_20241118063717_500x500.jpg',
    role: 'Artist',
    languages: ['hindi', 'bengali', 'marathi'],
  },
  {
    id: '455130',
    name: 'Shreya Ghoshal',
    coverUrl: 'https://c.saavncdn.com/artists/Shreya_Ghoshal_007_20241101074144_500x500.jpg',
    role: 'Artist',
    languages: ['hindi', 'bengali', 'marathi', 'tamil', 'telugu'],
  },
  {
    id: '456269',
    name: 'A.R. Rahman',
    coverUrl: 'https://c.saavncdn.com/artists/AR_Rahman_002_20210120084455_500x500.jpg',
    role: 'Artist',
    languages: ['hindi', 'tamil', 'telugu'],
  },
  {
    id: '456323',
    name: 'Pritam',
    coverUrl: 'https://c.saavncdn.com/artists/Pritam_Chakraborty-20170711073326_500x500.jpg',
    role: 'Artist',
    languages: ['hindi', 'bengali'],
  },
  {
    id: '468245',
    name: 'Diljit Dosanjh',
    coverUrl: 'https://c.saavncdn.com/artists/Diljit_Dosanjh_005_20231025073054_500x500.jpg',
    role: 'Artist',
    languages: ['punjabi', 'hindi'],
  },
  {
    id: '3319750',
    name: 'Sidhu Moose Wala',
    coverUrl: 'https://c.saavncdn.com/artists/Sidhu_Moose_Wala_004_20250617183705_500x500.jpg',
    role: 'Artist',
    languages: ['punjabi', 'hindi'],
  },
  {
    id: '464932',
    name: 'Neha Kakkar',
    coverUrl: 'https://c.saavncdn.com/artists/Neha_Kakkar_007_20241212115832_500x500.jpg',
    role: 'Artist',
    languages: ['hindi', 'punjabi'],
  },
  {
    id: 'atif-aslam',
    name: 'Atif Aslam',
    coverUrl: 'https://cdn-images.dzcdn.net/images/artist/0ea90444148fff9c11d77f06a344724e/500x500-000000-80-0-0.jpg',
    role: 'Artist',
    languages: ['hindi'],
  },
  {
    id: 'rahat-fateh-ali-khan',
    name: 'Rahat Fateh Ali Khan',
    coverUrl: 'https://cdn-images.dzcdn.net/images/artist/8263c6e6e75baf8387ad258459021f78/500x500-000000-80-0-0.jpg',
    role: 'Artist',
    languages: ['hindi', 'punjabi'],
  },
  {
    id: '565990',
    name: 'Taylor Swift',
    coverUrl: 'https://c.saavncdn.com/artists/Taylor_Swift_003_20200226074119_500x500.jpg',
    role: 'Artist',
    languages: ['english'],
  },
  {
    id: '578407',
    name: 'Ed Sheeran',
    coverUrl: 'https://c.saavncdn.com/artists/Ed_Sheeran_002_20250625073038_500x500.jpg',
    role: 'Artist',
    languages: ['english'],
  },
  {
    id: '1335467',
    name: 'Alan Walker',
    coverUrl: 'https://c.saavncdn.com/artists/Alan_Walker_003_20231116095443_500x500.jpg',
    role: 'Artist',
    languages: ['english'],
  },
  {
    id: '881158',
    name: 'Jubin Nautiyal',
    coverUrl: 'https://c.saavncdn.com/artists/Jubin_Nautiyal_003_20231130204020_500x500.jpg',
    role: 'Artist',
    languages: ['hindi'],
  },
  {
    id: '455663',
    name: 'Anirudh Ravichander',
    coverUrl: 'https://c.saavncdn.com/artists/Anirudh_Ravichander_003_20260121134149_500x500.jpg',
    role: 'Artist',
    languages: ['tamil', 'telugu', 'hindi'],
  },
  {
    id: '681966',
    name: 'AP Dhillon',
    coverUrl: 'https://c.saavncdn.com/artists/AP_Dhillon_004_20251023102150_500x500.jpg',
    role: 'Artist',
    languages: ['punjabi', 'hindi'],
  },
  {
    id: '888127',
    name: 'Darshan Raval',
    coverUrl: 'https://c.saavncdn.com/artists/Darshan_Raval_006_20250807060352_500x500.jpg',
    role: 'Artist',
    languages: ['hindi'],
  },
  {
    id: '455782',
    name: 'KK',
    coverUrl: 'https://c.saavncdn.com/artists/KK_500x500.jpg',
    role: 'Artist',
    languages: ['hindi', 'tamil', 'telugu', 'bengali'],
  },
  {
    id: '455125',
    name: 'Sonu Nigam',
    coverUrl: 'https://c.saavncdn.com/artists/Sonu_Nigam_003_20260813182013_500x500.jpg',
    role: 'Artist',
    languages: ['hindi', 'marathi', 'bengali'],
  },
  {
    id: '455129',
    name: 'Sunidhi Chauhan',
    coverUrl: 'https://c.saavncdn.com/artists/Sunidhi_Chauhan_005_20250515061617_500x500.jpg',
    role: 'Artist',
    languages: ['hindi', 'punjabi', 'marathi'],
  },
  {
    id: '456863',
    name: 'Badshah',
    coverUrl: 'https://c.saavncdn.com/artists/Badshah_006_20241118064015_500x500.jpg',
    role: 'Artist',
    languages: ['hindi', 'punjabi'],
  },
  {
    id: '464656',
    name: 'Armaan Malik',
    coverUrl: 'https://c.saavncdn.com/artists/Armaan_Malik_006_20260813132832_500x500.jpg',
    role: 'Artist',
    languages: ['hindi', 'telugu', 'english'],
  },
];
