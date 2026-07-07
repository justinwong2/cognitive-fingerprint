// In-memory text segment buffer for on-device linguistic feature extraction.
// Holds the characters of one input-field segment plus a cursor model, counts
// self-correction episodes, and wipes itself on flush. The buffered text must
// never be logged, persisted, or leave this process; callers may only keep the
// numeric outputs derived from it.

export interface TextSegmentResult {
  text: string;
  selfCorrectionCount: number;
}

// A word or sentence counts as committed once a boundary character has been
// typed after it at the end of the buffer (design decision: self-correction is
// an edit reaching back into committed text, not an in-progress typo fix).
const BOUNDARY_CHARS = new Set([" ", "\t", "\n", ".", ",", "!", "?", ";", ":"]);

export type CursorDirection = "left" | "right" | "home" | "end";

export class TextSegmentBuffer {
  private chars: string[] = [];
  private cursor = 0;
  private committedEnd = 0;
  private inCorrectionEpisode = false;
  private selfCorrectionCount = 0;

  insertChar(char: string): void {
    const isCorrection = this.cursor < this.committedEnd;
    this.chars.splice(this.cursor, 0, char);
    if (isCorrection) {
      this.committedEnd += 1;
    }
    this.cursor += 1;

    if (BOUNDARY_CHARS.has(char) && this.cursor === this.chars.length) {
      this.committedEnd = this.chars.length;
    }

    this.recordEdit(isCorrection);
  }

  applyBackspace(): void {
    if (this.cursor === 0) {
      return;
    }

    const deleteIndex = this.cursor - 1;
    const isCorrection = deleteIndex < this.committedEnd;
    this.chars.splice(deleteIndex, 1);
    if (isCorrection) {
      this.committedEnd -= 1;
    }
    this.cursor -= 1;
    this.recordEdit(isCorrection);
  }

  applyDelete(): void {
    if (this.cursor >= this.chars.length) {
      return;
    }

    const isCorrection = this.cursor < this.committedEnd;
    this.chars.splice(this.cursor, 1);
    if (isCorrection) {
      this.committedEnd -= 1;
    }
    this.recordEdit(isCorrection);
  }

  moveCursor(direction: CursorDirection): void {
    if (direction === "left") {
      this.cursor = Math.max(0, this.cursor - 1);
    } else if (direction === "right") {
      this.cursor = Math.min(this.chars.length, this.cursor + 1);
    } else if (direction === "home") {
      this.cursor = 0;
    } else {
      this.cursor = this.chars.length;
    }
  }

  isEmpty(): boolean {
    return this.chars.length === 0;
  }

  // Returns the segment's text and correction count, then wipes all state.
  flush(): TextSegmentResult | undefined {
    const text = this.chars.join("");
    const selfCorrectionCount = this.selfCorrectionCount;

    this.chars = [];
    this.cursor = 0;
    this.committedEnd = 0;
    this.inCorrectionEpisode = false;
    this.selfCorrectionCount = 0;

    return text.length > 0 ? { text, selfCorrectionCount } : undefined;
  }

  // A run of consecutive correcting edits counts as one self-correction
  // episode; the episode ends at the first edit outside committed text.
  private recordEdit(isCorrection: boolean): void {
    if (!isCorrection) {
      this.inCorrectionEpisode = false;
      return;
    }

    if (!this.inCorrectionEpisode) {
      this.selfCorrectionCount += 1;
      this.inCorrectionEpisode = true;
    }
  }
}
