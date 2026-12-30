import CustomerReviewRate from "../models/CustomerReviewRate.js";
import { hashNetwork } from "./customerReviewConfig.js";

export const HOURLY_LIMIT = 10;
const HOUR_MS = 60 * 60 * 1000;
const MAX_ATTEMPTS = 3;

// Counts one submission for this network in the current clock hour. Kept in
// MongoDB, so a restart or a second server instance shares the same count.
// $inc is atomic: parallel requests each get their own number, and only
// numbers up to the limit are allowed.
export const takeSubmissionSlot = async (ip, now = Date.now()) => {
  const windowStart = Math.floor(now / HOUR_MS) * HOUR_MS;
  const windowEnd = windowStart + HOUR_MS;
  const _id = `${hashNetwork(ip)}:${windowStart}`;

  for (let attempt = 1; ; attempt += 1) {
    try {
      const doc = await CustomerReviewRate.findOneAndUpdate(
        { _id },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(windowEnd + HOUR_MS) } },
        { upsert: true, returnDocument: "after" },
      ).lean();
      return { allowed: doc.count <= HOURLY_LIMIT, retryAfterSeconds: Math.ceil((windowEnd - now) / 1000) };
    } catch (error) {
      // Two first-of-the-hour requests can race to create the document; the
      // loser just counts itself on the winner's.
      if (error?.code !== 11000 || attempt >= MAX_ATTEMPTS) throw error;
    }
  }
};
