import MailLog from "../models/MailLog.js";
import { logMailSkip } from "./mailLog.js";

// Limits for the "we received your enquiry" emails of the IT Services and Accounting Services forms.
//
// Anyone can type someone else's address into a public form, so:
//  - one address gets at most one confirmation per service in 24 hours, counted from a confirmation the email
//    service ACCEPTED. A failed or skipped one, or an earlier enquiry alone, does not count.
//  - both services together send at most 20 confirmations an hour.
//  - if the Email Log cannot be read, nothing is sent: the limits cannot be checked.
// Every confirmation held back is shown in the Email Log as skipped, with its reason.
// Only the confirmation is limited. The enquiry is already saved and the business alert is a separate email.

export const CONFIRMATION_TYPES = ["it_enquiry_confirmation", "ac_enquiry_confirmation"];
export const MAX_CONFIRMATIONS_PER_HOUR = 20;
const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;
const LOG_READ_MS = 5000;

// Confirmations this server process is sending now or has sent in the last 24 hours. The Email Log row is
// written just after a send and its write can fail, so the log alone would let simultaneous enquiries through.
//
// Known limit: this list is not shared between server processes and is empty after a restart. While two
// processes run (for example during a deploy), enquiries arriving in the same moment at both can pass the
// limits once per process. The Email Log is shared, so later enquiries are counted correctly.
const taken = new Map(); // "type address" -> time taken
const keyOf = (type, email) => `${type} ${email}`;

const readLog = async (type, email) => {
  const now = Date.now();
  const accepted = { status: "accepted", role: "to" };
  const [sameAddress, lastHour] = await Promise.all([
    MailLog.exists({ ...accepted, type, recipient: email, createdAt: { $gte: new Date(now - ONE_DAY_MS) } }).maxTimeMS(LOG_READ_MS),
    MailLog.find({ ...accepted, type: { $in: CONFIRMATION_TYPES }, createdAt: { $gte: new Date(now - ONE_HOUR_MS) } })
      .select("type recipient")
      .maxTimeMS(LOG_READ_MS)
      .lean(),
  ]);
  return { sameAddress: Boolean(sameAddress), lastHour: lastHour.map((row) => keyOf(row.type, row.recipient)) };
};

// Decides and takes the place in one step. There must be no "await" in here: that is what keeps
// simultaneous enquiries from all seeing the same free place. Returns the skip reason, or null when taken.
const takePlace = (key, { sameAddress, lastHour }) => {
  const now = Date.now();
  for (const [k, at] of taken) if (now - at > ONE_DAY_MS) taken.delete(k);
  if (sameAddress || taken.has(key)) return "RECENT_CONFIRMATION";
  // Every log row is one email. From the list above, add only those not in the log yet.
  const logged = new Set(lastHour);
  let sent = lastHour.length;
  for (const [k, at] of taken) if (now - at <= ONE_HOUR_MS && !logged.has(k)) sent += 1;
  if (sent >= MAX_CONFIRMATIONS_PER_HOUR) return "HOURLY_LIMIT";
  taken.set(key, now);
  return null;
};

// Called only AFTER the enquiry is saved, with "send" sending the email. Returns true when sent, false when held back.
// Throws if sending fails (the place is given back); the caller must catch.
export const sendLimitedConfirmation = async ({ enquiry, type, send }) => {
  const email = enquiry.email;
  const key = keyOf(type, email);

  let reasonCode;
  try {
    reasonCode = takePlace(key, await readLog(type, email));
  } catch (error) {
    // Name and code only: the message of a database error can contain the address.
    console.error("Enquiry confirmation held back: Email Log not readable", { error: error?.name || "Error", code: error?.code ?? null });
    reasonCode = "LOG_UNAVAILABLE";
  }
  if (reasonCode) {
    logMailSkip({ sendId: `${type}-${enquiry._id}`, type, recipient: email, reasonCode });
    return false;
  }

  try {
    await send();
    return true;
  } catch (error) {
    taken.delete(key);
    throw error;
  }
};
