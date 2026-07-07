// Maps uiohook scancodes to characters for the on-device linguistic text
// buffer. uiohook key events carry scancodes plus modifier booleans, never
// characters, so the buffer reconstructs typed text from this table. Assumes a
// US keyboard layout (accepted hackathon limitation; other layouts degrade to
// slightly wrong characters, never to dropped privacy guarantees).

export interface KeyEventModifiers {
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
}

export type KeyAction =
  | { kind: "char"; char: string }
  | { kind: "backspace" }
  | { kind: "delete" }
  | { kind: "enter" }
  | { kind: "cursor"; direction: "left" | "right" | "home" | "end" }
  // Keys after which the buffer's cursor model is no longer trustworthy
  // (navigation we cannot model, shortcuts, paste): finalize the segment.
  | { kind: "flush" }
  | { kind: "ignore" };

const LOWERCASE_BY_KEYCODE: Record<number, string> = {
  30: "a",
  48: "b",
  46: "c",
  32: "d",
  18: "e",
  33: "f",
  34: "g",
  35: "h",
  23: "i",
  36: "j",
  37: "k",
  38: "l",
  50: "m",
  49: "n",
  24: "o",
  25: "p",
  16: "q",
  19: "r",
  31: "s",
  20: "t",
  22: "u",
  47: "v",
  17: "w",
  45: "x",
  21: "y",
  44: "z",
};

const UNSHIFTED_BY_KEYCODE: Record<number, string> = {
  2: "1",
  3: "2",
  4: "3",
  5: "4",
  6: "5",
  7: "6",
  8: "7",
  9: "8",
  10: "9",
  11: "0",
  12: "-",
  13: "=",
  26: "[",
  27: "]",
  39: ";",
  40: "'",
  41: "`",
  43: "\\",
  51: ",",
  52: ".",
  53: "/",
  57: " ",
};

const SHIFTED_BY_KEYCODE: Record<number, string> = {
  2: "!",
  3: "@",
  4: "#",
  5: "$",
  6: "%",
  7: "^",
  8: "&",
  9: "*",
  10: "(",
  11: ")",
  12: "_",
  13: "+",
  26: "{",
  27: "}",
  39: ":",
  40: '"',
  41: "~",
  43: "|",
  51: "<",
  52: ">",
  53: "?",
  57: " ",
};

// Numpad digits assume NumLock on (the common state); NumLock-off navigation
// through these scancodes is an accepted mis-mapping for the hackathon.
const NUMPAD_BY_KEYCODE: Record<number, string> = {
  82: "0",
  79: "1",
  80: "2",
  81: "3",
  75: "4",
  76: "5",
  77: "6",
  71: "7",
  72: "8",
  73: "9",
  83: ".",
  55: "*",
  78: "+",
  74: "-",
  3637: "/",
};

const BACKSPACE_KEYCODE = 14;
const DELETE_KEYCODES = new Set([211, 3667]);
const ENTER_KEYCODES = new Set([28, 3612]);

const CURSOR_DIRECTIONS_BY_KEYCODE: Record<number, "left" | "right" | "home" | "end"> = {
  57419: "left",
  57421: "right",
  3655: "home",
  3663: "end",
};

// Navigation and mode keys that leave the caret somewhere this buffer cannot
// track: up/down arrows, page keys, tab, escape, insert, and function keys.
const FLUSH_KEYCODES = new Set([
  1, 15, 3657, 3665, 3666, 57416, 57424, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 87, 88, 91, 92, 93,
  99, 100, 101, 102, 103, 104, 105, 106, 107,
]);

export function classifyKeyEvent(keycode: number, modifiers: KeyEventModifiers = {}): KeyAction {
  // Any chorded shortcut (copy, paste, select-all, app commands) can rewrite
  // the field in ways the buffer cannot observe, so the segment ends there.
  if (modifiers.ctrlKey || modifiers.altKey || modifiers.metaKey) {
    return { kind: "flush" };
  }

  if (keycode === BACKSPACE_KEYCODE) {
    return { kind: "backspace" };
  }

  if (DELETE_KEYCODES.has(keycode)) {
    return { kind: "delete" };
  }

  if (ENTER_KEYCODES.has(keycode)) {
    return { kind: "enter" };
  }

  const cursorDirection = CURSOR_DIRECTIONS_BY_KEYCODE[keycode];
  if (cursorDirection) {
    return { kind: "cursor", direction: cursorDirection };
  }

  if (FLUSH_KEYCODES.has(keycode)) {
    return { kind: "flush" };
  }

  const letter = LOWERCASE_BY_KEYCODE[keycode];
  if (letter !== undefined) {
    return { kind: "char", char: modifiers.shiftKey ? letter.toUpperCase() : letter };
  }

  const symbol = modifiers.shiftKey ? SHIFTED_BY_KEYCODE[keycode] : UNSHIFTED_BY_KEYCODE[keycode];
  if (symbol !== undefined) {
    return { kind: "char", char: symbol };
  }

  const numpadChar = NUMPAD_BY_KEYCODE[keycode];
  if (numpadChar !== undefined) {
    return { kind: "char", char: numpadChar };
  }

  return { kind: "ignore" };
}
