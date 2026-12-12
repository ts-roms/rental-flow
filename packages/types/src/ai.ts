import type { PermissionKey } from './access.js';

/** What a question can be taken to mean. One per assistant feature, plus the fallbacks. */
export const AI_INTENTS = {
  availability: 'Availability',
  booking_status: 'Booking status',
  inventory: 'Inventory',
  overdue: 'Overdue rentals',
  revenue: 'Revenue',
  pricing: 'Pricing suggestions',
  demand: 'Demand',
  utilization: 'Utilization',
  maintenance: 'Maintenance',
  faq: 'Customer questions',
  summary: 'Summary',
  how_to: 'How to',
  greeting: 'Greeting',
  unknown: 'Not understood',
} as const;
export type AiIntent = keyof typeof AI_INTENTS;

export type AiProviderName = 'heuristic' | 'openai' | 'anthropic' | 'local';

export interface AiFact {
  label: string;
  value: string;
}

export interface AiLink {
  label: string;
  /** A path inside the staff application. */
  href: string;
}

export interface AiMessageInfo {
  id: string;
  role: 'USER' | 'ASSISTANT';
  content: string;
  /** Answers only. */
  intent: AiIntent | null;
  /** Answers only: 0 to 1, two decimals. */
  confidence: string | null;
  provider: string | null;
  facts: AiFact[];
  links: AiLink[];
  /** Questions that could be asked next. */
  suggestions: string[];
  /** The asker's own rating of an answer. */
  feedback: 'HELPFUL' | 'NOT_HELPFUL' | null;
  createdAt: string;
}

export interface AiConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
}

export interface AiConversationDetail extends AiConversationSummary {
  messages: AiMessageInfo[];
}

export interface AiChatReply {
  conversation: AiConversationSummary;
  question: AiMessageInfo;
  answer: AiMessageInfo;
}

export interface AiStatus {
  enabled: boolean;
  provider: AiProviderName;
  /** True when answers come from rules over the business's own records, with no outside service. */
  builtIn: boolean;
  /** Questions this person can ask, by what they may see. */
  examples: string[];
  /** What turns speech into text: the browser's own, or recordings sent to the server. */
  voice: 'browser' | 'whisper';
}

export interface AiTranscript {
  /** Empty when nothing was heard. */
  text: string;
}

export type AiRecommendationKind =
  | 'pricing_raise'
  | 'pricing_lower'
  | 'underused_product'
  | 'overdue_rentals'
  | 'maintenance_repeat'
  | 'maintenance_overdue'
  | 'pending_bookings';

export interface AiRecommendationInfo {
  id: string;
  kind: AiRecommendationKind;
  title: string;
  detail: string;
  facts: AiFact[];
  link: string;
  status: 'OPEN' | 'DISMISSED' | 'DONE';
  createdAt: string;
}

/** The permission each intent needs. Null: anyone who may use the assistant. */
export const AI_INTENT_PERMISSIONS: Record<AiIntent, PermissionKey | null> = {
  availability: 'bookings.read',
  booking_status: 'bookings.read',
  inventory: 'inventory.read',
  overdue: 'rentals.read',
  revenue: 'finance.read',
  pricing: 'pricing.read',
  demand: 'bookings.read',
  utilization: 'inventory.read',
  maintenance: 'maintenance.read',
  faq: 'settings.read',
  summary: null,
  how_to: null,
  greeting: null,
  unknown: null,
};

export const AiErrorCodes = {
  AI_DISABLED: 'AI_DISABLED',
  VOICE_UNAVAILABLE: 'VOICE_UNAVAILABLE',
  TRANSCRIPTION_FAILED: 'TRANSCRIPTION_FAILED',
} as const;

export const AI_MESSAGE_MAX_LENGTH = 500;

/** The longest spoken question that is recorded and sent, in seconds. */
export const AI_VOICE_MAX_SECONDS = 20;
