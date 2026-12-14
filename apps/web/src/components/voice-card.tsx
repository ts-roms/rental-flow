'use client';

import { Alert, Button, Card, CardContent, RadioGroup } from '@rentflow/ui';
import { useSpeechSynthesis, type VoiceGender } from '@rentflow/voice-react';
import { Volume2 } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { SectionHeader, SECTIONS } from '@/app/app/settings/sections';
import {
  setVoicePreference,
  subscribeToVoicePreference,
  voicePreference,
  VOICE_CHOICES,
} from '@/lib/voice-preference';

const SAMPLE = 'Hello, this is how I will sound.';

const noSubscription = () => () => undefined;
const browserCanSpeak = () => 'speechSynthesis' in window;

/** The voice the assistant reads answers in, kept in this browser. */
export function VoiceCard() {
  const gender = useSyncExternalStore(
    subscribeToVoicePreference,
    voicePreference,
    (): VoiceGender => 'female',
  );
  // Assumed until the page is in the browser, so the note below does not flash.
  const canSpeak = useSyncExternalStore(noSubscription, browserCanSpeak, () => true);
  const synthesis = useSpeechSynthesis('en-PH', gender);

  return (
    <Card>
      <SectionHeader
        section={SECTIONS.voice}
        description="The voice the assistant reads its answers in, such as the morning brief or an answer to a question you spoke. It is kept in this browser; nobody else is affected."
      />
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <RadioGroup
            legend="Voice for spoken answers"
            layout="segmented"
            options={VOICE_CHOICES}
            value={gender}
            disabled={!canSpeak}
            onChange={(next) => {
              setVoicePreference(next);
              // Voices differ from one device to the next, so a sample is spoken on a change.
              synthesis.speak(SAMPLE, next);
            }}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={!canSpeak}
            onClick={() => synthesis.speak(SAMPLE)}
          >
            <Volume2 aria-hidden="true" />
            Play a sample
          </Button>
        </div>
        {canSpeak ? (
          <p className="text-xs text-muted-foreground">
            Browsers do not say whether a voice is a woman’s or a man’s, so it is chosen by the
            voice’s name. The voices on offer depend on this device.
          </p>
        ) : (
          <Alert variant="warning" title="This browser cannot read answers aloud">
            Answers still appear on screen. Try Chrome, Edge or Safari to hear them.
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
