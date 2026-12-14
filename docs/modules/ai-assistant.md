# Assistant

Phase 11. Answers staff questions from the business's own records, keeps private conversations, takes feedback on answers, and works out suggestions.

Code: `apps/api/src/modules/ai`. Shared types: `packages/types/src/ai.ts`. Request rules: `packages/validation/src/ai.ts`. Screen: `apps/web/src/app/app/assistant`.

**It is rule-based.** With the default `AI_PROVIDER=heuristic`, no outside service is called and no credentials are needed. There is no language model in it: it recognises a fixed set of question types by their wording, reads the matching records, and fills in a template. It should be described to customers as an assistant that answers from their records, not as generative AI.

**It only reads.** No endpoint here changes a booking, a payment, a price or stock. Answers and suggestions link to the ordinary screens, where the ordinary permissions and confirmations apply.

## What is not here yet

- **OpenAI, Anthropic and local model providers.** `AI_PROVIDER` accepts `openai`, `anthropic` and `local`, but none is implemented. Choosing one falls back to `AI_FALLBACK_PROVIDER`, then to the built-in rules, with a warning in the log. `GET /ai/status` reports the provider actually in use.
- **A customer-facing assistant** on the public booking site. The FAQ answers here are for staff, read from the business's own settings.
- **Memory of earlier questions.** Each question is read on its own; "and last month?" is not understood as a follow-up.
- **Questions outside the fixed set**, free-form analysis, and languages other than English. Wording that matches nothing gets "I am not sure what you are asking", never a guess.
- **Suggestions worked out on a schedule.** They are worked out when someone presses the button.
- **Availability by the hour.** An availability answer covers whole days; for hourly resources it says how many are free for the whole day and points to the calendar.
- **Token counting.** `AI_MAX_RESPONSE_TOKENS` is applied as four characters per token, which is all the built-in provider needs.

## Who can use it

Three switches, all on the server:

1. `AI_ENABLED` for the installation. When off, `/ai/status` says so, and asking a question or working with suggestions is `503 AI_DISABLED`. A person can still read and delete their own earlier conversations.
2. The `ai_assistant` plan feature (Professional and above), else `403 FEATURE_NOT_IN_PLAN`.
3. The `ai.use` permission, held by every built-in staff role and removable per role.

Then, per question, the permission for the records it is about:

| Question type                        | Needs              |
| ------------------------------------ | ------------------ |
| Availability, booking status, demand | `bookings.read`    |
| Overdue rentals                      | `rentals.read`     |
| Inventory, utilization               | `inventory.read`   |
| Revenue                              | `finance.read`     |
| Pricing suggestions                  | `pricing.read`     |
| Maintenance                          | `maintenance.read` |
| Opening hours, policies, contact     | `settings.read`    |
| Summary, how-to, greeting            | none               |

The check happens **before any record is read**. A refused question gets an answer naming the missing permission, with no figures. A summary includes only the blocks the person's role covers.

## How a question is answered

```
question ─▶ IntentDetector ─▶ permission check ─▶ ContextRetrievalService ─▶ RuleEngine
                                                                               │
                         answer ◀─ ConfidenceScorer ◀─ ResponseGenerator ◀─────┘
```

| Part                      | File                                       | What it does                                                                                                                                       |
| ------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AiService`               | `application/ai.service.ts`                | Entry point: the on/off switch, the response length cap, storing the exchange                                                                      |
| `AiProvider`              | `application/ai-provider.ts`               | The interface a provider implements: `answer(question) → { text, intent, confidence, facts, links, suggestions }`                                  |
| `AiProviderFactory`       | `application/ai-provider.factory.ts`       | Picks the provider from `AI_PROVIDER`, with the fallback                                                                                           |
| `HeuristicProvider`       | `application/heuristic.provider.ts`        | Runs the steps above                                                                                                                               |
| `IntentDetector`          | `domain/intent-detector.ts`                | Pattern matching on the wording. Also finds a booking reference (`BK-…`) and a period ("today", "last week", "last 14 days", a weekday, ISO dates) |
| `ContextRetrievalService` | `application/context-retrieval.service.ts` | Reads the records **as the person asking**, through `ReportsService`, `FinanceReportsService` and `AvailabilityService`                            |
| `RuleEngine`              | `domain/rule-engine.ts`                    | Fixed thresholds: booked ≥ 70% of the time suggests raising a price, ≤ 15% lowering it; three work orders in 90 days is a unit that keeps breaking |
| `ResponseGenerator`       | `domain/response-generator.ts`             | Templates. Every number in an answer comes from the retrieved records; where there are none, the answer says so                                    |
| `ConfidenceScorer`        | `domain/confidence-scorer.ts`              | The pattern's score, lowered when the records could not fully answer (nothing found × 0.95, a detail missing × 0.9)                                |
| `ConversationService`     | `application/conversation.service.ts`      | Conversations and messages                                                                                                                         |
| `FeedbackService`         | `application/feedback.service.ts`          | Helpful / not helpful, with an optional comment                                                                                                    |
| `RecommendationService`   | `application/recommendation.service.ts`    | Suggestions                                                                                                                                        |

An answer scoring under `AI_CONFIDENCE_THRESHOLD` (0.70) is replaced by the "not sure what you are asking" answer. The same question over the same records always gives the same answer and score.

Because retrieval goes through the report and availability services with the caller's own principal, the assistant inherits their tenant scoping, row-level security and branch limits. It has no database access of its own beyond that, and no privileged connection.

### The twelve features

| Feature                 | Example                                    | Answered from                                                     |
| ----------------------- | ------------------------------------------ | ----------------------------------------------------------------- |
| Availability            | "Is the party tent available on Saturday?" | `AvailabilityService.check` per branch the person works at        |
| Booking status          | "Status of BK-7F3K9Q?"                     | The booking, if it is at one of their branches                    |
| Inventory               | "How many assets are damaged?"             | Inventory report                                                  |
| Overdue rentals         | "Which rentals are overdue?"               | Rentals out and past due                                          |
| Revenue insights        | "How much revenue this month?"             | Finance summary (ledger)                                          |
| Pricing recommendations | "Should we change any prices?"             | Utilization + rule engine. Advice only                            |
| Demand analysis         | "What is in demand this month?"            | Bookings report + most booked products                            |
| Asset utilization       | "Which products are underused?"            | Utilization per product                                           |
| Maintenance insights    | "What maintenance is open?"                | Maintenance report                                                |
| Customer FAQ            | "What is our cancellation policy?"         | Business settings: hours, policies, payment instructions, contact |
| Operational summary     | "Give me a summary of today"               | Dashboard figures                                                 |
| Staff assistance        | "How do I check out a rental?"             | Fixed step-by-step instructions for eleven common tasks           |

## Endpoints

All under `/api/v1/ai`, all needing the plan feature and `ai.use`.

| Endpoint                                              | Notes                                                                                                |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET /status`                                         | On or off, the provider in use, and example questions this person's role can ask                     |
| `POST /chat`                                          | `{ message, conversationId? }`, at most 500 characters. 30 per person per minute                     |
| `GET /conversations`, `GET/DELETE /conversations/:id` | The person's own only                                                                                |
| `POST /messages/:id/feedback`                         | `{ rating: HELPFUL \| NOT_HELPFUL, comment? }`. One per person per answer; sending again replaces it |
| `GET /recommendations?status=`                        | `OPEN` (default), `DISMISSED`, `DONE`                                                                |
| `POST /recommendations/refresh`                       | Works them out again. 10 per person per ten minutes                                                  |
| `POST /recommendations/:id/resolve`                   | `{ status: DISMISSED \| DONE }`. Recorded in the audit log. Changes nothing else                     |

## Conversations and privacy

A conversation belongs to the person who started it. Nobody else in the business, whatever their role, can list, read, continue, rate or delete it: every query is by `tenant_id` **and** `user_id`, and a stranger gets `404`. Deleting a conversation deletes its messages and feedback.

Questions and answers are stored (`ai_conversations`, `ai_messages`, `ai_feedback`) under forced row-level security like every tenant table. An answer can contain customer names and amounts the asker was allowed to see at the time; if their role is later narrowed, the stored answer remains readable by them. Nothing is sent outside the installation.

## Suggestions

Seven kinds, each worked out by a fixed rule and each needing a permission to be worked out and to be seen:

| Kind                  | Rule                                                        | Needs              |
| --------------------- | ----------------------------------------------------------- | ------------------ |
| `pricing_raise`       | Booked ≥ 70% of the last 30 days                            | `pricing.read`     |
| `pricing_lower`       | Booked ≤ 15% of the last 30 days, with at least one booking | `pricing.read`     |
| `underused_product`   | Units to rent and no bookings in 30 days                    | `inventory.read`   |
| `overdue_rentals`     | Any rental out and past due                                 | `rentals.read`     |
| `pending_bookings`    | Any booking waiting to be confirmed                         | `bookings.read`    |
| `maintenance_overdue` | Open work orders past their planned finish                  | `maintenance.read` |
| `maintenance_repeat`  | A unit with three or more work orders in 90 days            | `maintenance.read` |

A suggestion covers either the whole business or one branch. People limited to branches work out and see only their own branches' suggestions; everyone else works out and sees the business-wide ones. A refresh is done as the person asking, for the kinds their role covers, so it cannot surface anything they could not have looked up themselves.

On refresh, open suggestions that no longer hold are removed, ones that still hold are updated, and ones already dismissed or done stay that way for the rest of the month (the month is part of the de-duplication key).

## Voice questions

A microphone button sits beside the question box. A spoken question goes through the same `POST /ai/chat` as a typed one, with `source: 'voice'`: the server first tidies the words (filler sounds removed, spoken numbers and spelled-out booking references turned into digits) with `@rentflow/voice-core`, then the normal provider, permission checks, rate limit and conversation record apply. Answers to spoken questions are also read aloud. A **Voice: Female | Male** card in Settings chooses the voice they are read in (female until chosen; shown to plans with the assistant). It is kept in this browser (`rentflow-voice` in local storage), not on the server, and speaks a short sample when changed. Browsers do not say whether a voice is a woman's or a man's, so `chooseVoice` in `@rentflow/voice-react` reads it from the voice's name (Zira, David, "Google UK English Female" and so on) and only uses voices in the right language. Where none matches, the browser's default voice is used with a higher or lower pitch. Which voices exist depends on the device.

`VOICE_PROVIDER` decides how speech becomes text:

- `browser` (default): the browser's own speech recognition. Free; nothing reaches this server. Chrome and Edge send the audio to the browser vendor's service. Not available in Firefox.
- `whisper`: the browser records up to 20 seconds, the API sends it to an OpenAI-compatible speech-to-text service (`POST /ai/transcribe`) and returns the text. Better for Filipino and mixed English. Needs `VOICE_TRANSCRIBE_API_KEY`. It is also a plan feature (`voice_transcription`, included in Professional and Enterprise): a business without it keeps the browser microphone, `GET /ai/status` reports `voice: 'browser'` for it, and `POST /ai/transcribe` returns `FEATURE_NOT_IN_PLAN`. Set `VOICE_TRANSCRIBE_URL` and `VOICE_TRANSCRIBE_MODEL` to use another compatible service.

Audio is personal data under the Data Privacy Act. The API holds a recording in memory for the one request and never stores or logs it or the words; tell customers which service processes it before switching `whisper` on. Voice only reads: a proposed change would have to be confirmed on screen (`requiresConfirmation` in `@rentflow/voice-core`), and nothing proposes one yet.

## Morning brief

`brief me`, `morning brief`, `start my day`, `what do I need to know` and `what's on today` are the `summary` intent with the topic `brief`. The answer is built by `briefText` in `response-generator.ts` from the same dashboard figures as the plain summary, in the order it needs doing (overdue, due back, bookings starting, waiting for confirmation, work orders late, money), in sentences that read well aloud. The greeting uses the business's own time zone (`partOfDay`). Sections the role cannot see are left out, and a day with nothing late says "Nothing is overdue". The welcome screen's "Brief me on today" button asks it and speaks the answer where the browser can. Browsers only speak after the person has interacted with the page, so the brief is never read out on its own.

## Adding a real model provider

Write a class implementing `AiProvider`, register it in `AiProviderFactory`, and add its credentials to the environment schema. Keep these rules, which the built-in provider follows and the tests check:

- Detect what the question needs and check the permission **before** retrieving anything.
- Retrieve through `ContextRetrievalService` with the caller's principal. Never give a model a database connection or a tool that bypasses it.
- Send a model only the retrieved context for this question. Decide, with the business, what personal data may leave the installation (Data Privacy Act) before enabling it.
- Keep providers read-only. An action must go through the normal endpoints with the person's own confirmation.

## Tests

`apps/api/src/modules/ai/domain/assistant.spec.ts`: wording to intent for every question type, periods, confidence, the pricing rules, product name matching, and that refusals carry no figures. `apps/api/test/reports-ai.integration.spec.ts`: the plan gate; an answer for each feature checked against known records; that asking changes nothing; that staff without `finance.read` get no amounts, a manager limited to one branch hears nothing of another, and another business cannot look up a booking by reference; private conversations and feedback; suggestions by role and branch.
