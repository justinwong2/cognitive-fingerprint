import { describe, expect, it } from "vitest";

import { classifyKeyEvent } from "../src/features/keycodeText";

describe("keycode text classification", () => {
  it("maps letter keycodes to characters with shift casing", () => {
    expect(classifyKeyEvent(30)).toEqual({ kind: "char", char: "a" });
    expect(classifyKeyEvent(30, { shiftKey: true })).toEqual({ kind: "char", char: "A" });
    expect(classifyKeyEvent(44)).toEqual({ kind: "char", char: "z" });
  });

  it("maps digit and punctuation rows with shift variants", () => {
    expect(classifyKeyEvent(2)).toEqual({ kind: "char", char: "1" });
    expect(classifyKeyEvent(2, { shiftKey: true })).toEqual({ kind: "char", char: "!" });
    expect(classifyKeyEvent(52)).toEqual({ kind: "char", char: "." });
    expect(classifyKeyEvent(53, { shiftKey: true })).toEqual({ kind: "char", char: "?" });
    expect(classifyKeyEvent(40)).toEqual({ kind: "char", char: "'" });
    expect(classifyKeyEvent(57)).toEqual({ kind: "char", char: " " });
  });

  it("classifies editing and cursor keys", () => {
    expect(classifyKeyEvent(14)).toEqual({ kind: "backspace" });
    expect(classifyKeyEvent(3667)).toEqual({ kind: "delete" });
    expect(classifyKeyEvent(211)).toEqual({ kind: "delete" });
    expect(classifyKeyEvent(28)).toEqual({ kind: "enter" });
    expect(classifyKeyEvent(57419)).toEqual({ kind: "cursor", direction: "left" });
    expect(classifyKeyEvent(57421)).toEqual({ kind: "cursor", direction: "right" });
    expect(classifyKeyEvent(3655)).toEqual({ kind: "cursor", direction: "home" });
    expect(classifyKeyEvent(3663)).toEqual({ kind: "cursor", direction: "end" });
  });

  it("flushes on chorded shortcuts and unmodelable navigation", () => {
    expect(classifyKeyEvent(47, { ctrlKey: true })).toEqual({ kind: "flush" });
    expect(classifyKeyEvent(30, { metaKey: true })).toEqual({ kind: "flush" });
    expect(classifyKeyEvent(30, { altKey: true })).toEqual({ kind: "flush" });
    expect(classifyKeyEvent(15)).toEqual({ kind: "flush" });
    expect(classifyKeyEvent(1)).toEqual({ kind: "flush" });
    expect(classifyKeyEvent(57416)).toEqual({ kind: "flush" });
    expect(classifyKeyEvent(57424)).toEqual({ kind: "flush" });
    expect(classifyKeyEvent(3657)).toEqual({ kind: "flush" });
    expect(classifyKeyEvent(59)).toEqual({ kind: "flush" });
  });

  it("ignores bare modifier and lock keys", () => {
    expect(classifyKeyEvent(42)).toEqual({ kind: "ignore" });
    expect(classifyKeyEvent(29)).toEqual({ kind: "ignore" });
    expect(classifyKeyEvent(58)).toEqual({ kind: "ignore" });
    expect(classifyKeyEvent(3675)).toEqual({ kind: "ignore" });
  });
});
