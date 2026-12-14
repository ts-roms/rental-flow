export type VoiceGender = 'female' | 'male';

/** The part of a browser voice this needs, so tests need no browser. */
export interface VoiceLike {
  name: string;
  lang: string;
}

/**
 * Browsers say nothing about whether a voice is a man's or a woman's, so it is read
 * from the name the system gave it. This covers the voices that ship with Windows,
 * macOS, Android and Chrome; a voice that is in neither list is never chosen for a gender.
 */
const FEMALE_NAMES =
  /\b(female|woman|zira|aria|jenny|michelle|ana|eva|hazel|susan|linda|heera|catherine|samantha|karen|moira|tessa|veronica|victoria|allison|ava|serena|fiona|kate|amy|emma|salli|joanna|ivy|kendra|kimberly|nicole|raveena|blessica|rosa|sonia|libby|natasha|clara|leah|google uk english female|google us english)\b/i;
const MALE_NAMES =
  /\b(male|man|david|mark|guy|james|george|richard|ryan|christopher|eric|roger|steven|alex|daniel|fred|tom|oliver|aaron|arthur|rishi|ravi|sean|brian|matthew|joey|justin|kevin|russell|geraint|antoni|google uk english male)\b/i;

/** Whether the voice's name says which it is. "Female" is tested first: it contains "male". */
export function voiceGender(voice: VoiceLike): VoiceGender | null {
  if (/\bfemale\b/i.test(voice.name)) return 'female';
  if (FEMALE_NAMES.test(voice.name)) return 'female';
  if (MALE_NAMES.test(voice.name)) return 'male';
  return null;
}

/** How much higher or lower the system's own voice is spoken when none matches the choice. */
export const FALLBACK_PITCH: Record<VoiceGender, number> = { female: 1.15, male: 0.8 };

export interface ChosenVoice<T extends VoiceLike> {
  /** The voice to use, or none to leave the browser's default. */
  voice: T | null;
  /** Pitch to set: only changed when no voice of the chosen kind was found. */
  pitch: number;
}

/** The best voice of the chosen kind, preferring the language asked for. */
export function chooseVoice<T extends VoiceLike>(
  voices: readonly T[],
  gender: VoiceGender,
  lang: string,
): ChosenVoice<T> {
  const language = lang.toLowerCase();
  const base = language.split('-')[0] ?? language;
  const ofKind = voices.filter((voice) => voiceGender(voice) === gender);
  const rank = (voice: T): number => {
    const own = voice.lang.toLowerCase().replace('_', '-');
    if (own === language) return 0;
    if (own.startsWith(`${base}-`) || own === base) return 1;
    return 2;
  };
  // Only a voice in the right language is worth using; one in another would mispronounce the answer.
  const best = [...ofKind].sort((a, b) => rank(a) - rank(b)).find((voice) => rank(voice) < 2);
  return best ? { voice: best, pitch: 1 } : { voice: null, pitch: FALLBACK_PITCH[gender] };
}
