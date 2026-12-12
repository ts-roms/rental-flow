/** A line of detail shown beside an answer, such as "Overdue: 3". */
export interface VoiceFact {
  label: string;
  value: string;
}

/** Somewhere in the host application the answer points to. */
export interface VoiceLink {
  label: string;
  href: string;
}

/**
 * A change the assistant proposes. Voice never makes the change itself: the
 * host application shows `summary` on screen and runs it only after the person
 * confirms there, through its normal authorised code path.
 */
export interface VoiceProposedAction {
  /** The host's own name for the action, such as "booking.cancel". */
  kind: string;
  /** What will happen, in words the person can check against what they said. */
  summary: string;
}

export interface VoiceAnswer {
  /** What is shown and read aloud. */
  text: string;
  /** The adapter's own name for what was asked, such as "overdue". */
  intent: string;
  /** 0 to 1. */
  confidence: number;
  facts: VoiceFact[];
  links: VoiceLink[];
  suggestions: string[];
  /** Set only when the answer proposes a change. Read-only answers leave it out. */
  proposedAction?: VoiceProposedAction;
}

export interface VoiceRequest<TPrincipal> {
  /** Cleaned transcript, or the typed words. */
  message: string;
  /**
   * Who is asking, as verified by the host application's own authentication.
   * Never built from anything the browser sends.
   */
  principal: TPrincipal;
  now: Date;
}

/**
 * What each product supplies to plug into the voice assistant: it understands
 * its own questions, reads its own data as the asker, and applies its own
 * permissions. The core never sees a database or a user table.
 */
export interface VoiceAdapter<TPrincipal> {
  /** A short stable id such as "rentflow", "pos" or "clinic". */
  readonly id: string;
  answer(request: VoiceRequest<TPrincipal>): Promise<VoiceAnswer>;
}
