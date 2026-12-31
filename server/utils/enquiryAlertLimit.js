import EnquiryAlertRate from "../models/EnquiryAlertRate.js";
import { logMailSkip } from "./mailLog.js";

// Limit for the alert emails to the business about IT Services and Accounting Services enquiries: both forms
// together send at most 20 in any 60 minutes, whatever the number of senders. It keeps a flood of enquiries from
// filling the inbox and using up the email quota.
//
// Only the alert is limited. The enquiry is already saved (Admin > Messages), and the customer's confirmation has
// its own limit (enquiryConfirmationLimit.js). An alert held back is shown in the Email Log as skipped.

export const MAX_ALERTS_PER_HOUR = 20;
const ONE_HOUR_MS = 60 * 60 * 1000;
const COUNTER_ID = "enquiry-alerts";
const MAX_ATTEMPTS = 3;
const COUNTER_MS = 5000;

// Drops the entries older than an hour and, if a place is free, adds this enquiry: one atomic step in MongoDB, so
// enquiries arriving together, a restart or a second server process cannot take more than 20 places.
const takePlace = async (enquiry) => {
  const now = Date.now();
  const recent = { $filter: { input: { $ifNull: ["$sent", []] }, cond: { $gt: ["$$this.at", new Date(now - ONE_HOUR_MS)] } } };
  const update = [
    { $set: { sent: recent } },
    {
      $set: {
        sent: {
          $cond: [
            { $lt: [{ $size: "$sent" }, MAX_ALERTS_PER_HOUR] },
            { $concatArrays: ["$sent", [{ enquiry, at: new Date(now) }]] },
            "$sent",
          ],
        },
      },
    },
  ];
  for (let attempt = 1; ; attempt += 1) {
    try {
      const doc = await EnquiryAlertRate.findOneAndUpdate({ _id: COUNTER_ID }, update, {
        upsert: true,
        returnDocument: "after",
        updatePipeline: true,
        maxTimeMS: COUNTER_MS,
      }).lean();
      return doc.sent.some((entry) => entry.enquiry === enquiry);
    } catch (error) {
      // The very first alerts can race to create the document; the loser tries again on the winner's.
      if (error?.code !== 11000 || attempt >= MAX_ATTEMPTS) throw error;
    }
  }
};

// Name and code only: the message of a database error is not logged.
const logCounterError = (label, error) => console.error(label, { error: error?.name || "Error", code: error?.code ?? null });

// Called only AFTER the enquiry is saved, with "send" sending the email. Returns true when sent, false when held back.
// Throws if sending fails (the place is given back); the caller must catch.
export const sendLimitedAlert = async ({ enquiry, type, to, send }) => {
  const id = String(enquiry._id);
  let allowed;
  try {
    allowed = await takePlace(id);
  } catch (error) {
    // The enquiry was saved a moment ago, so this is rare. Missing a real enquiry would be worse than one extra email.
    logCounterError("Enquiry alert limit not checked", error);
    allowed = true;
  }
  if (!allowed) {
    logMailSkip({ sendId: `${type}-${id}`, type, recipient: to[0], audience: "admin", reasonCode: "HOURLY_LIMIT" });
    return false;
  }

  try {
    await send();
    return true;
  } catch (error) {
    await EnquiryAlertRate.updateOne({ _id: COUNTER_ID }, { $pull: { sent: { enquiry: id } } }).catch((e) =>
      logCounterError("Enquiry alert place not given back", e),
    );
    throw error;
  }
};
