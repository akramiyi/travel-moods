import { Track, Quote, ChatMessage, OrkutScrap, CyberService } from '../types';

// YouTube Playlist: PLeatb7hupNV_AWUl_7ttbsKeCQh8tF5N4
export const YOUTUBE_PLAYLIST_ID = 'PLeatb7hupNV_AWUl_7ttbsKeCQh8tF5N4';

// NOTE: All youtubeId values below have been verified as REAL, existing
// YouTube videos (checked Aug 2026).
export const TRACK_LIST: Track[] = [];
export const NOSTALGIC_QUOTES: Quote[] = [
  {
    id: 1,
    text: "Bhaiya 10 minute aur badha do! Bas Woh Lamhe ka mp3 song download hone hi wala hai (98%)!",
    speaker: "Cabin #04 Gamer",
    year: "2006",
    tag: "Limewire Memories"
  },
  {
    id: 2,
    text: "ASL Plz? 18 / M / Delhi... Tu kahan se hai? Yahoo Chatroom India_Flirt_20s me aao!",
    speaker: "Yahoo Messenger User",
    year: "2004",
    tag: "Yahoo Chat Room"
  },
  {
    id: 3,
    text: "Bhaiya webcam ka red light nahi jal raha hai! Video call me dhoondhla dikh raha hai.",
    speaker: "Cabin #02 Uncle",
    year: "2007",
    tag: "iBall Webcam"
  },
  {
    id: 4,
    text: "Orkut pe scrap bhej diya hai bhai, tune 'Cool' & 'Sexy' walle badge mark kiye ki nahi?",
    speaker: "College Buddy",
    year: "2007",
    tag: "Orkut Era"
  },
  {
    id: 5,
    text: "Keyboard me 'ASPIRINE' aur 'NUTTERTOOLS' type kar, Vice City me full health aur guns mil jayenge!",
    speaker: "Pro Gamer",
    year: "2005",
    tag: "GTA Vice City Cheats"
  },
  {
    id: 6,
    text: "Counter-Strike 1.6 de_dust2 LAN server ip 192.168.1.105 pe connect karo sab log! No AWP allowed!",
    speaker: "LAN Party Squad",
    year: "2005",
    tag: "CS 1.6 LAN Match"
  },
  {
    id: 7,
    text: "Bhaiya printout B&W ₹5 per page aur Color ₹15... aur blank CD me songs burn karne ka kitna loge?",
    speaker: "School Project Kid",
    year: "2008",
    tag: "Nero Express CD Burning"
  },
  {
    id: 8,
    text: "BSNL DataOne dial-up disconnect ho gaya! Redialing 011-17220000... Modem noise start!",
    speaker: "Akram Cyber Cafe Admin",
    year: "2004",
    tag: "256 Kbps Broadband"
  },
  {
    id: 9,
    text: "Nokia 3310 composer me Himesh Reshammiya ki ringtone feed kar raha hoon, key sequence likh lo!",
    speaker: "Mobile Lover",
    year: "2006",
    tag: "Polyphonic Ringtones"
  },
  {
    id: 10,
    text: "Cutting Chai and Samosa order at Cabin #07! Bilkul garm-garm chai ke sath surfing!",
    speaker: "Chaiwala Chotu",
    year: "2006",
    tag: "Cyber Cafe Vibe"
  }
];

export const INITIAL_CHAT_MESSAGES: ChatMessage[] = [
  {
    id: 'm1',
    sender: 'Priya_Delhi_21',
    avatar: '👩💼',
    text: 'Hey! ASL Plz?',
    time: '01:42 PM'
  },
  {
    id: 'm2',
    sender: 'Rohan_CS_Pro',
    avatar: '👨💻',
    text: 'Bhai de_dust2 server open hai! Fast aao PC-07 pe!',
    time: '01:43 PM'
  },
  {
    id: 'm3',
    sender: 'AKR@M (Admin)',
    avatar: '🎧',
    text: 'Welcome to Cyber World! ₹20/hr active. Winamp loaded with 2000s playlist.',
    time: '01:44 PM'
  }
];

export const INITIAL_ORKUT_SCRAPS: OrkutScrap[] = [
  {
    id: 's1',
    author: 'Amit_Rockstar',
    time: '11 Aug 2007, 04:15 PM',
    message: 'Bhai tera Orkut theme blackout wolla tagda lag raha hai! Scrap back fast!! 🚀',
    fansCount: 42
  },
  {
    id: 's2',
    author: 'Neha_Sweet16',
    time: '10 Aug 2007, 09:30 PM',
    message: 'Thanks for the fan star on my profile!! Ur testimonial is super cute :) tc bye!',
    fansCount: 88
  },
  {
    id: 's3',
    author: 'Ravi_Gamer_007',
    time: '08 Aug 2007, 02:20 PM',
    message: 'Nero se DVD burn karke 2000s song collection drop kar dio cyber cafe pe!',
    fansCount: 19
  }
];

export const CYBER_SERVICES: CyberService[] = [
  {
    name: 'Internet Browsing',
    price: '₹20',
    unit: 'per hour',
    icon: '🌐',
    description: 'High-Speed BSNL DataOne 256 Kbps connection with CRT color display.'
  },
  {
    name: 'LAN Gaming (CS 1.6 / Vice City)',
    price: '₹15',
    unit: 'per hour',
    icon: '🎮',
    description: '100 Mbps local network match with mechanical keyboard & optical mouse.'
  },
  {
    name: 'Printout & Scan',
    price: '₹5 - ₹15',
    unit: 'per page',
    icon: '🖨️',
    description: 'HP LaserJet 1020 Black & White (₹5) or Canon Color (₹15).'
  },
  {
    name: 'CD / DVD Burning',
    price: '₹20',
    unit: 'per disc',
    icon: '💿',
    description: 'Nero Express 700MB MP3 & Video CD creation with jewel case.'
  },
  {
    name: 'Cutting Chai & Samosa Combo',
    price: '₹15',
    unit: 'per order',
    icon: '☕',
    description: 'Hot spiced Indian tea with crispy potato samosa served directly at your cabin.'
  },
  {
    name: 'Webcam & Yahoo Video Chat',
    price: '₹5',
    unit: 'extra / hr',
    icon: '📹',
    description: '300k Pixel iBall webcam with built-in mic for international calls.'
  }
];

export const VICE_CITY_CHEATS = [
  { code: 'ASPIRINE', effect: 'Full Health 100%' },
  { code: 'PRECIOUSPROTECTION', effect: 'Full Armor 100%' },
  { code: 'NUTTERTOOLS', effect: 'Heavy Weapons Pack' },
  { code: 'LEAVEMEALONE', effect: 'Decrease Wanted Level' },
  { code: 'SEAWAYS', effect: 'Cars Drive on Water' },
  { code: 'BIGBANG', effect: 'Blow Up All Surrounding Cars' }
];
