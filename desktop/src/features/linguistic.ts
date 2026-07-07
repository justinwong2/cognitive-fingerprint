// Linguistic capture path: consumes the same normalized input events as the
// timing trackers, reconstructs typed text into per-field segments, and pools
// each analyzed segment's numeric counts into session-level aggregates. Raw
// text lives only inside TextSegmentBuffer between keystroke and analysis; the
// outputs of this module are numbers only.

import type { CapturedInputEvent } from "./capture";
import { classifyKeyEvent } from "./keycodeText";
import type { LinguisticAnalyzer } from "./linguisticMetrics";
import { TextSegmentBuffer } from "./textBuffer";

export interface SessionLinguisticStats {
  wordCount: number;
  sentenceCount: number;
  propositionCount: number;
  pronounCount: number;
  nounCount: number;
  selfCorrectionCount: number;
  // MATTR pooled as a word-count-weighted sum so day-level rollup can average
  // across sessions without retaining any text.
  mattrWeightedSum: number;
  mattrWordCount: number;
}

export class LinguisticSessionTracker {
  private readonly analyzer: LinguisticAnalyzer;
  private readonly buffer = new TextSegmentBuffer();
  private stats = emptyStats();

  constructor(analyzer: LinguisticAnalyzer) {
    this.analyzer = analyzer;
  }

  ingest(event: CapturedInputEvent): void {
    // A click can move focus or the caret somewhere the buffer cannot track,
    // so the current segment ends at every mouse press.
    if (event.type === "mouse-down") {
      this.flushSegment();
      return;
    }

    if (event.type !== "key-down") {
      return;
    }

    const action = classifyKeyEvent(event.keycode, event);

    if (action.kind === "char") {
      this.buffer.insertChar(action.char);
    } else if (action.kind === "backspace") {
      this.buffer.applyBackspace();
    } else if (action.kind === "delete") {
      this.buffer.applyDelete();
    } else if (action.kind === "cursor") {
      this.buffer.moveCursor(action.direction);
    } else if (action.kind === "enter" || action.kind === "flush") {
      // Enter commits the field content in most inputs; both cases end the
      // segment, compute its metrics, and wipe the text immediately.
      this.flushSegment();
    }
  }

  // Ends the session: flushes any open segment and returns pooled numeric
  // stats, or undefined when the session produced no analyzable text.
  closeSession(): SessionLinguisticStats | undefined {
    this.flushSegment();
    const stats = this.stats;
    this.stats = emptyStats();

    return stats.wordCount > 0 || stats.selfCorrectionCount > 0 ? stats : undefined;
  }

  private flushSegment(): void {
    const segment = this.buffer.flush();
    if (!segment) {
      return;
    }

    const counts = this.analyzer.analyze(segment.text);
    this.stats.wordCount += counts.wordCount;
    this.stats.sentenceCount += counts.sentenceCount;
    this.stats.propositionCount += counts.propositionCount;
    this.stats.pronounCount += counts.pronounCount;
    this.stats.nounCount += counts.nounCount;
    this.stats.selfCorrectionCount += segment.selfCorrectionCount;
    if (counts.mattr !== null) {
      this.stats.mattrWeightedSum += counts.mattr * counts.wordCount;
      this.stats.mattrWordCount += counts.wordCount;
    }
  }
}

export function createLinguisticSessionTracker(
  analyzer: LinguisticAnalyzer,
): LinguisticSessionTracker {
  return new LinguisticSessionTracker(analyzer);
}

function emptyStats(): SessionLinguisticStats {
  return {
    wordCount: 0,
    sentenceCount: 0,
    propositionCount: 0,
    pronounCount: 0,
    nounCount: 0,
    selfCorrectionCount: 0,
    mattrWeightedSum: 0,
    mattrWordCount: 0,
  };
}
