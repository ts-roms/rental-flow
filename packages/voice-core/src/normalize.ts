const DIGIT_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
};
const TEEN_WORDS: Record<string, number> = {
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};
const TENS_WORDS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const FILLERS = /\b(?:um+|uh+|erm+|hmm+|uhm+)\b/gi;
/** A reference is spelled out one character at a time, so it stops at the first word that is not one. */
const MAX_REFERENCE_PARTS = 14;

const isNumberWord = (w: string) => w in DIGIT_WORDS || w in TEEN_WORDS || w in TENS_WORDS;

/** Value of a run of number words, or null when the run is not a plain number. */
function runValue(words: string[]): number | null {
  const [first, second, ...rest] = words;
  if (first === undefined || rest.length > 0) return null;
  if (second === undefined) {
    return DIGIT_WORDS[first] ?? TEEN_WORDS[first] ?? TENS_WORDS[first] ?? null;
  }
  const tens = TENS_WORDS[first];
  const unit = DIGIT_WORDS[second];
  return tens !== undefined && unit !== undefined && unit > 0 ? tens + unit : null;
}

function convertNumberWords(tokens: string[]): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const token = (tokens[i] ?? '').toLowerCase();
    if (!isNumberWord(token)) {
      out.push(tokens[i] ?? '');
      i += 1;
      continue;
    }
    // Take at most "twenty one": longer runs are read as separate numbers.
    const next = (tokens[i + 1] ?? '').toLowerCase();
    const pair = token in TENS_WORDS && next in DIGIT_WORDS && DIGIT_WORDS[next] !== 0;
    const run = pair ? [token, next] : [token];
    const value = runValue(run);
    const after = (tokens[i + run.length] ?? '').toLowerCase();
    // A lone "one" is usually a pronoun ("which one is late"), so it only
    // becomes 1 when a time of day follows.
    const keepWord =
      run.length === 1 && token === 'one' && !/^(?:am|pm|a\.m\.|p\.m\.)$/.test(after);
    if (value === null || keepWord) out.push(tokens[i] ?? '');
    else out.push(String(value));
    i += run.length;
  }
  return out;
}

/** "bk dash a b c 1 2 3 4" becomes "bk-abc1234": booking references are spelled out when spoken. */
function joinSpokenReferences(tokens: string[]): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const word = (tokens[i] ?? '').toLowerCase();
    const spelledBk = word === 'b' && (tokens[i + 1] ?? '').toLowerCase() === 'k';
    const start = spelledBk ? i + 2 : word === 'bk' ? i + 1 : -1;
    const joiner = (tokens[start] ?? '').toLowerCase();
    if (start < 0 || (joiner !== 'dash' && joiner !== 'hyphen')) {
      out.push(tokens[i] ?? '');
      i += 1;
      continue;
    }
    const parts: string[] = [];
    let j = start + 1;
    while (j < tokens.length && parts.length < MAX_REFERENCE_PARTS) {
      const part = (tokens[j] ?? '').toLowerCase();
      const digit = DIGIT_WORDS[part];
      if (digit !== undefined) parts.push(String(digit));
      else if (/^[a-z0-9]$/.test(part)) parts.push(part);
      else if (parts.length === 0 && /^(?=.*\d)[a-z0-9]{4,}$/.test(part)) {
        parts.push(part);
        j += 1;
        break;
      } else break;
      j += 1;
    }
    if (parts.length === 0) {
      out.push(tokens[i] ?? '');
      i += 1;
      continue;
    }
    out.push(`bk-${parts.join('')}`);
    i = j;
  }
  return out;
}

export interface NormalizeOptions {
  /** Phrases that wake the assistant, such as "hey rentflow". Removed from the start. */
  wakePhrases?: string[];
  /** Longest message passed on, in characters. */
  maxLength?: number;
}

/**
 * Tidies what a speech recogniser wrote so the same question reads the same
 * whether it was spoken or typed: filler sounds and the wake phrase are
 * removed, spoken numbers become digits and spelled-out booking references are
 * joined. Anything it does not recognise is left exactly as it was.
 */
export function normalizeTranscript(raw: string, options: NormalizeOptions = {}): string {
  let text = raw.replace(FILLERS, ' ').replace(/\s+/g, ' ').trim();
  for (const phrase of options.wakePhrases ?? []) {
    const escaped = phrase.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (escaped) text = text.replace(new RegExp(`^${escaped}\\b[\\s,.:;!-]*`, 'i'), '');
  }
  const tokens = text.split(' ').filter(Boolean);
  const spoken = convertNumberWords(joinSpokenReferences(tokens));
  text = spoken.join(' ').trim();
  if (options.maxLength !== undefined && text.length > options.maxLength) {
    text = text.slice(0, options.maxLength).trimEnd();
  }
  return text;
}
