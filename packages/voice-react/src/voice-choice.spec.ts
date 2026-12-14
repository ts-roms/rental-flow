import { describe, expect, it } from 'vitest';
import { chooseVoice, FALLBACK_PITCH, voiceGender } from './voice-choice';

const voice = (name: string, lang = 'en-US') => ({ name, lang });

describe('voiceGender', () => {
  it('reads a voice as a woman’s or a man’s from its name', () => {
    expect(voiceGender(voice('Microsoft Zira - English (United States)'))).toBe('female');
    expect(voiceGender(voice('Microsoft David - English (United States)'))).toBe('male');
    expect(voiceGender(voice('Google UK English Female'))).toBe('female');
    expect(voiceGender(voice('Google UK English Male'))).toBe('male');
  });

  it('does not take "female" for "male", or "woman" for "man"', () => {
    expect(voiceGender(voice('Some Female Voice'))).toBe('female');
    expect(voiceGender(voice('Some Woman'))).toBe('female');
  });

  it('says nothing about a voice it does not know', () => {
    expect(voiceGender(voice('Bubbles'))).toBeNull();
  });
});

describe('chooseVoice', () => {
  const voices = [
    voice('Microsoft David', 'en-US'),
    voice('Microsoft Zira', 'en-US'),
    voice('Microsoft Rosa', 'fil-PH'),
    voice('Microsoft Guy', 'en-PH'),
    voice('Amelie Female', 'fr-FR'),
  ];

  it('picks a voice of the chosen kind and leaves the pitch alone', () => {
    expect(chooseVoice(voices, 'female', 'en-US')).toEqual({ voice: voices[1], pitch: 1 });
    expect(chooseVoice(voices, 'male', 'en-US')).toEqual({ voice: voices[0], pitch: 1 });
  });

  it('prefers the exact language, then the same language', () => {
    expect(chooseVoice(voices, 'male', 'en-PH').voice).toBe(voices[3]);
    expect(chooseVoice(voices, 'male', 'en-GB').voice).toBe(voices[0]);
  });

  it('never uses a voice in another language', () => {
    expect(chooseVoice(voices, 'female', 'de-DE')).toEqual({
      voice: null,
      pitch: FALLBACK_PITCH.female,
    });
  });

  it('shifts the pitch of the default voice when none of the kind exists', () => {
    expect(chooseVoice([voice('Bubbles')], 'male', 'en-US')).toEqual({
      voice: null,
      pitch: FALLBACK_PITCH.male,
    });
    expect(chooseVoice([], 'female', 'en-US').pitch).toBeGreaterThan(1);
  });
});
