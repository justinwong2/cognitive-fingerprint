import { describe, expect, it } from "vitest";

import { TextSegmentBuffer } from "../src/features/textBuffer";

describe("text segment buffer", () => {
  it("accumulates typed characters and returns them once on flush", () => {
    const buffer = new TextSegmentBuffer();
    typeText(buffer, "hello world");

    expect(buffer.flush()).toEqual({ text: "hello world", selfCorrectionCount: 0 });
    expect(buffer.flush()).toBeUndefined();
    expect(buffer.isEmpty()).toBe(true);
  });

  it("does not count in-progress typo fixes before a word is committed", () => {
    const buffer = new TextSegmentBuffer();
    typeText(buffer, "teh");
    buffer.applyBackspace();
    buffer.applyBackspace();
    typeText(buffer, "he");

    expect(buffer.flush()).toEqual({ text: "the", selfCorrectionCount: 0 });
  });

  it("counts a run of backspaces into a committed word as one correction episode", () => {
    const buffer = new TextSegmentBuffer();
    typeText(buffer, "the cat ");
    buffer.applyBackspace();
    buffer.applyBackspace();
    buffer.applyBackspace();
    buffer.applyBackspace();
    typeText(buffer, "dog ");

    expect(buffer.flush()).toEqual({ text: "the dog ", selfCorrectionCount: 1 });
  });

  it("counts separate correction episodes independently", () => {
    const buffer = new TextSegmentBuffer();
    typeText(buffer, "one two ");
    backspaceTimes(buffer, 4);
    typeText(buffer, "six ");
    backspaceTimes(buffer, 4);
    typeText(buffer, "ten ");

    expect(buffer.flush()).toEqual({ text: "one ten ", selfCorrectionCount: 2 });
  });

  it("counts cursor-repositioned edits into committed text", () => {
    const buffer = new TextSegmentBuffer();
    typeText(buffer, "we go now ");
    buffer.moveCursor("home");
    buffer.insertChar("X");
    buffer.moveCursor("end");
    typeText(buffer, "ok");

    expect(buffer.flush()).toEqual({ text: "Xwe go now ok", selfCorrectionCount: 1 });
  });

  it("treats forward-delete into committed text as a correction", () => {
    const buffer = new TextSegmentBuffer();
    typeText(buffer, "old word ");
    buffer.moveCursor("home");
    buffer.applyDelete();
    buffer.applyDelete();

    expect(buffer.flush()).toEqual({ text: "d word ", selfCorrectionCount: 1 });
  });

  it("ignores backspace at the start and delete at the end of the buffer", () => {
    const buffer = new TextSegmentBuffer();
    buffer.applyBackspace();
    typeText(buffer, "a");
    buffer.applyDelete();

    expect(buffer.flush()).toEqual({ text: "a", selfCorrectionCount: 0 });
  });
});

function typeText(buffer: TextSegmentBuffer, text: string): void {
  for (const char of text) {
    buffer.insertChar(char);
  }
}

function backspaceTimes(buffer: TextSegmentBuffer, count: number): void {
  for (let index = 0; index < count; index += 1) {
    buffer.applyBackspace();
  }
}
