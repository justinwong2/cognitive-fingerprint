// wink-nlp-backed linguistic analysis for one text segment. Runs entirely in
// the Electron main process (pure JS, no sidecar). Input text is consumed
// synchronously and only numeric sufficient statistics are returned, so daily
// metrics can be pooled across segments after the text itself is discarded.

import winkNLP, { type ItemSentence, type ItemToken } from "wink-nlp";
import model from "wink-eng-lite-web-model";

export interface SegmentLinguisticCounts {
  wordCount: number;
  sentenceCount: number;
  propositionCount: number;
  pronounCount: number;
  nounCount: number;
  // Moving-average type-token ratio; null when the segment has no words.
  mattr: number | null;
}

export interface LinguisticAnalyzer {
  analyze: (text: string) => SegmentLinguisticCounts;
}

// Propositional (idea) density counts verbs, adjectives, adverbs,
// prepositions, and conjunctions per CPIDR-style approximations of the
// Snowdon idea-density measure.
const PROPOSITION_POS = new Set(["VERB", "AUX", "ADJ", "ADV", "ADP", "CCONJ", "SCONJ"]);
const NOUN_POS = new Set(["NOUN", "PROPN"]);

export const MATTR_WINDOW_WORDS = 50;

export function createWinkLinguisticAnalyzer(): LinguisticAnalyzer {
  const nlp = winkNLP(model);
  const its = nlp.its;
  // wink-nlp's out() dispatches on the identity of the helper function, so the
  // helpers must be passed unbound; they hold no `this` state.
  /* eslint-disable @typescript-eslint/unbound-method */
  const tokenType = its.type;
  const tokenPos = its.pos;
  /* eslint-enable @typescript-eslint/unbound-method */

  return {
    analyze(text: string): SegmentLinguisticCounts {
      const doc = nlp.readDoc(text);
      const words: string[] = [];
      let propositionCount = 0;
      let pronounCount = 0;
      let nounCount = 0;

      doc.tokens().each((token: ItemToken) => {
        if (token.out(tokenType) !== "word") {
          return;
        }

        words.push(token.out().toLowerCase());
        const pos = token.out(tokenPos);
        if (PROPOSITION_POS.has(pos)) {
          propositionCount += 1;
        }
        if (pos === "PRON") {
          pronounCount += 1;
        }
        if (NOUN_POS.has(pos)) {
          nounCount += 1;
        }
      });

      let sentenceCount = 0;
      doc.sentences().each((sentence: ItemSentence) => {
        const sentenceWordCount = sentence
          .tokens()
          .filter((token: ItemToken) => token.out(tokenType) === "word")
          .length();
        if (sentenceWordCount > 0) {
          sentenceCount += 1;
        }
      });

      return {
        wordCount: words.length,
        sentenceCount,
        propositionCount,
        pronounCount,
        nounCount,
        mattr: movingAverageTypeTokenRatio(words, MATTR_WINDOW_WORDS),
      };
    },
  };
}

// Standard MATTR: mean type-token ratio over a sliding window; plain TTR when
// the text is shorter than the window.
export function movingAverageTypeTokenRatio(words: string[], windowSize: number): number | null {
  if (words.length === 0) {
    return null;
  }

  if (words.length <= windowSize) {
    return new Set(words).size / words.length;
  }

  const countsInWindow = new Map<string, number>();
  let ratioSum = 0;
  let windowCount = 0;

  for (let index = 0; index < words.length; index += 1) {
    const entering = words[index];
    if (entering === undefined) {
      continue;
    }
    countsInWindow.set(entering, (countsInWindow.get(entering) ?? 0) + 1);

    if (index >= windowSize) {
      const leaving = words[index - windowSize];
      if (leaving !== undefined) {
        const remaining = (countsInWindow.get(leaving) ?? 1) - 1;
        if (remaining === 0) {
          countsInWindow.delete(leaving);
        } else {
          countsInWindow.set(leaving, remaining);
        }
      }
    }

    if (index >= windowSize - 1) {
      ratioSum += countsInWindow.size / windowSize;
      windowCount += 1;
    }
  }

  return windowCount > 0 ? ratioSum / windowCount : null;
}
