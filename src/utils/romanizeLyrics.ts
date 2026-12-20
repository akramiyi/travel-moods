// Lightweight client-side Devanagari -> Hinglish (Latin) transliterator for lyrics.

const VOWELS: Record<string, string> = {
  '\u0905': 'a',
  '\u0906': 'aa',
  '\u0907': 'i',
  '\u0908': 'ee',
  '\u0909': 'u',
  '\u090A': 'oo',
  '\u090B': 'ri',
  '\u090F': 'e',
  '\u0910': 'ai',
  '\u0913': 'o',
  '\u0914': 'au',
  '\u090D': 'e',
  '\u0911': 'o',
};

const MATRAS: Record<string, string> = {
  '\u093E': 'aa',
  '\u093F': 'i',
  '\u0940': 'ee',
  '\u0941': 'u',
  '\u0942': 'oo',
  '\u0943': 'ri',
  '\u0947': 'e',
  '\u0948': 'ai',
  '\u094B': 'o',
  '\u094C': 'au',
  '\u0945': 'e',
  '\u0949': 'o',
  '\u094D': '', // halant (virama) suppresses inherent 'a'
};

const CONSONANTS: Record<string, string> = {
  '\u0915': 'k',
  '\u0916': 'kh',
  '\u0917': 'g',
  '\u0918': 'gh',
  '\u0919': 'ng',
  '\u091A': 'ch',
  '\u091B': 'chh',
  '\u091C': 'j',
  '\u091D': 'jh',
  '\u091E': 'ny',
  '\u091F': 't',
  '\u0920': 'th',
  '\u0921': 'd',
  '\u0922': 'dh',
  '\u0923': 'n',
  '\u0924': 't',
  '\u0925': 'th',
  '\u0926': 'd',
  '\u0927': 'dh',
  '\u0928': 'n',
  '\u0929': 'n',
  '\u092A': 'p',
  '\u092B': 'ph',
  '\u092C': 'b',
  '\u092D': 'bh',
  '\u092E': 'm',
  '\u092F': 'y',
  '\u0930': 'r',
  '\u0931': 'r',
  '\u0932': 'l',
  '\u0933': 'l',
  '\u0935': 'v',
  '\u0936': 'sh',
  '\u0937': 'sh',
  '\u0938': 's',
  '\u0939': 'h',
  '\u0958': 'q',
  '\u0959': 'kh',
  '\u095A': 'gh',
  '\u095B': 'z',
  '\u095C': 'd',
  '\u095D': 'dh',
  '\u095E': 'f',
  '\u095F': 'y',
};

const SPECIALS: Record<string, string> = {
  '\u0901': 'n', // chandrabindu
  '\u0902': 'n', // anusvara
  '\u0903': 'h', // visarga
  '\u0964': '.', // danda
  '\u0965': '..',
  '\u0966': '0',
  '\u0967': '1',
  '\u0968': '2',
  '\u0969': '3',
  '\u096A': '4',
  '\u096B': '5',
  '\u096C': '6',
  '\u096D': '7',
  '\u096E': '8',
  '\u096F': '9',
};

const DEVANAGARI_RE = /[\u0900-\u097F]/;

export function hasDevanagariScript(text: string | null | undefined): boolean {
  return Boolean(text && DEVANAGARI_RE.test(text));
}

function transliterateWord(word: string): string {
  if (!word || !DEVANAGARI_RE.test(word)) return word;
  const chars = Array.from(word);
  let out = '';

  for (let i = 0; i < chars.length; i++) {
    let ch = chars[i];
    const next = chars[i + 1];

    // Combine base consonant + nukta when written decomposed
    if (CONSONANTS[ch] && next === '\u093C') {
      const nuktaMap: Record<string, string> = {
        '\u0915': '\u0958',
        '\u0916': '\u0959',
        '\u0917': '\u095A',
        '\u091C': '\u095B',
        '\u0921': '\u095C',
        '\u0922': '\u095D',
        '\u092B': '\u095E',
        '\u092F': '\u095F',
      };
      if (nuktaMap[ch]) {
        ch = nuktaMap[ch];
        i++;
      }
    }

    const lookahead = chars[i + 1];

    if (CONSONANTS[ch]) {
      const base = CONSONANTS[ch];
      if (lookahead && lookahead in MATRAS) {
        out += base + MATRAS[lookahead];
        i++;
      } else if (lookahead === '\u093C') {
        out += base;
        i++;
      } else {
        // Omit trailing schwa at word end unless monosyllabic short consonant
        const atWordEnd = !lookahead || !DEVANAGARI_RE.test(lookahead);
        out += atWordEnd && out.length > 0 ? base : `${base}a`;
      }
      continue;
    }

    if (VOWELS[ch]) {
      out += VOWELS[ch];
      continue;
    }

    if (ch in MATRAS) {
      out += MATRAS[ch];
      continue;
    }

    if (SPECIALS[ch]) {
      if (ch === '\u0902' && lookahead && '\u092A\u092B\u092C\u092D\u092E'.includes(lookahead)) {
        out += 'm';
      } else {
        out += SPECIALS[ch];
      }
      continue;
    }

    out += ch;
  }

  return out;
}

export function romanizeLyricsText(text: string): string {
  if (!text || !DEVANAGARI_RE.test(text)) return text;
  return text
    .split(/(\s+)/)
    .map((token) => transliterateWord(token))
    .join('');
}
