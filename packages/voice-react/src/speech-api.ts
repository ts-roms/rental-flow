/** The parts of the browser's speech recognition used here. It is not in TypeScript's own typings. */
export interface RecognitionResultLike {
  readonly isFinal: boolean;
  readonly 0: { readonly transcript: string };
}

export interface RecognitionEventLike {
  readonly resultIndex: number;
  readonly results: { readonly length: number; readonly [index: number]: RecognitionResultLike };
}

export interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEventLike) => void) | null;
  onerror: ((event: { readonly error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionConstructor = new () => RecognitionLike;

interface SpeechHost {
  SpeechRecognition?: RecognitionConstructor;
  webkitSpeechRecognition?: RecognitionConstructor;
  speechSynthesis?: unknown;
}

export function recognitionConstructor(
  host: SpeechHost | undefined = typeof window === 'undefined'
    ? undefined
    : (window as unknown as SpeechHost),
): RecognitionConstructor | null {
  return host?.SpeechRecognition ?? host?.webkitSpeechRecognition ?? null;
}

/** What the person is told when recognition stops with an error. */
export function recognitionErrorMessage(code: string): string | null {
  switch (code) {
    case 'no-speech':
      return 'Nothing was heard. Try again.';
    case 'not-allowed':
    case 'service-not-allowed':
      return 'The microphone is blocked. Allow it in the browser to use voice.';
    case 'audio-capture':
      return 'No microphone was found.';
    case 'network':
      return 'Speech recognition needs a connection. Type the question instead.';
    case 'aborted':
      return null;
    default:
      return 'Voice could not be used. Type the question instead.';
  }
}
