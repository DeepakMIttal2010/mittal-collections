import { describe, expect, it } from "vitest";

// WhatsApp click-to-chat (owner-approved design 2026-12-07): a customer's saved
// mobile becomes the WhatsApp-ready number 91 + 10 digits (an Indian mobile
// starts with 6-9), or null when it is not usable -- never a guessed number.
import { normalizeWhatsappPhone } from "../utils/whatsappPhone.js";

describe("WhatsApp number normalisation (utils/whatsappPhone.js)", () => {
  it.each([
    ["9876543210", "919876543210"],
    ["98765 43210", "919876543210"],
    ["98765-43210", "919876543210"],
    ["+91 98765 43210", "919876543210"],
    ["+919876543210", "919876543210"],
    ["919876543210", "919876543210"],
    ["09876543210", "919876543210"],
    ["0091 9876543210", "919876543210"],
    ["  6000000001  ", "916000000001"],
  ])("W1. %s becomes %s", (raw, expected) => {
    expect(normalizeWhatsappPhone(raw)).toBe(expected);
  });

  it.each([
    [undefined],
    [null],
    [""],
    ["   "],
    ["12345"],
    ["5876543210"], // an Indian mobile starts with 6-9
    ["98765432101"], // 11 digits
    ["+1 415 555 0100"], // another country
    ["98765abc10"],
    ["9876543210; DROP TABLE"],
    [9876543210], // not a string
    [{ $ne: "" }],
    [["9876543210"]],
  ])("W2. %j is not a usable number and gives null", (raw) => {
    expect(normalizeWhatsappPhone(raw)).toBeNull();
  });
});
