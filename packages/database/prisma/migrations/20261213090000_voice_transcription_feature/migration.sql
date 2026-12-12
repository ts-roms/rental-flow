-- Recorded voice questions (VOICE_PROVIDER=whisper) become a plan feature.
-- Professional and Enterprise include it; other plans can be given it in the plan editor.
-- Plans an administrator created or changed beyond these two keys are left alone.
UPDATE "subscription_plans"
SET "features" = "features" || '["voice_transcription"]'::jsonb
WHERE "key" IN ('PROFESSIONAL', 'ENTERPRISE')
  AND jsonb_typeof("features") = 'array'
  AND NOT ("features" ? 'voice_transcription');
