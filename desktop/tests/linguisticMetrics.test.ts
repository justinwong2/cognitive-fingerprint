import { describe, expect, it } from "vitest";

import {
  createWinkLinguisticAnalyzer,
  movingAverageTypeTokenRatio,
} from "../src/features/linguisticMetrics";

describe("wink linguistic analyzer", () => {
  const analyzer = createWinkLinguisticAnalyzer();

  it("computes numeric sufficient statistics from a text segment", () => {
    const counts = analyzer.analyze("I quickly ran to the big store. It was closed.");

    // Tokens: I/PRON quickly/ADV ran/VERB to/ADP the/DET big/ADJ store/NOUN
    // It/PRON was/AUX closed/VERB — 10 words, 2 sentences.
    expect(counts.wordCount).toBe(10);
    expect(counts.sentenceCount).toBe(2);
    expect(counts.propositionCount).toBe(6);
    expect(counts.pronounCount).toBe(2);
    expect(counts.nounCount).toBe(1);
    expect(counts.mattr).toBe(1);
  });

  it("returns zero counts and null MATTR for wordless text", () => {
    expect(analyzer.analyze("... !!!")).toEqual({
      wordCount: 0,
      sentenceCount: 0,
      propositionCount: 0,
      pronounCount: 0,
      nounCount: 0,
      mattr: null,
    });
  });

  it("lowers MATTR for repetitive text", () => {
    const repetitive = analyzer.analyze("the cat and the cat and the cat sat.");
    const varied = analyzer.analyze("the quick fox jumped over a lazy sleeping dog.");

    expect(repetitive.mattr).not.toBeNull();
    expect(varied.mattr).not.toBeNull();
    expect(repetitive.mattr ?? 0).toBeLessThan(varied.mattr ?? 0);
  });
});

describe("moving-average type-token ratio", () => {
  it("returns null for no words and plain TTR under the window size", () => {
    expect(movingAverageTypeTokenRatio([], 50)).toBeNull();
    expect(movingAverageTypeTokenRatio(["a", "b", "a", "c"], 50)).toBe(0.75);
  });

  it("averages the ratio over sliding windows above the window size", () => {
    // Windows of 3 over [a,b,a,a,c]: {a,b,a}=2/3, {b,a,a}=2/3, {a,a,c}=2/3.
    expect(movingAverageTypeTokenRatio(["a", "b", "a", "a", "c"], 3)).toBeCloseTo(2 / 3, 10);
    expect(movingAverageTypeTokenRatio(["x", "x", "x", "x"], 2)).toBe(0.5);
  });
});
