// The shop Contact form and the server agree on the longest message.  Run:  node --test scripts/contact-form-limits.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { CONTACT_LIMITS } from "../../server/utils/contactValidation.js";

test("shop Contact page: the message box stops at the server's message limit", () => {
  const page = fs.readFileSync(new URL("../src/pages/Contact.jsx", import.meta.url), "utf8");
  const box = page.match(/<textarea[\s\S]*?\/>/)[0];
  assert.match(box, /name="message"/);
  assert.equal(Number(box.match(/maxLength=\{(\d+)\}/)?.[1]), CONTACT_LIMITS.message);
});
