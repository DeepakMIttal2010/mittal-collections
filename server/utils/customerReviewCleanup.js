import CustomerReview from "../models/CustomerReview.js";
import { RETENTION } from "./customerReviewConfig.js";

// Deletes customer reviews and contact details that are past their retention
// period. Called once a day by an external scheduler; safe to run again.
//
// Every condition is part of the delete itself, so a review that an admin
// changes at the same moment is judged by its newest state.

const DAY = 24 * 60 * 60 * 1000;

// safetyDays early, so a promise such as "within 30 days" still holds when
// the daily job runs late or misses a day.
const cutoff = (now, days) => new Date(now.getTime() - (days - RETENTION.safetyDays) * DAY);

export const cleanUpCustomerReviews = async ({ dryRun = false, now = new Date() } = {}) => {
  const rules = {
    customerRequest: { removalRequestedAt: { $ne: null, $lte: cutoff(now, RETENTION.customerRequestDays) } },
    rejectedOrDeleted: {
      status: { $in: ["rejected", "deleted"] },
      closedAt: { $ne: null, $lte: cutoff(now, RETENTION.closedDays) },
    },
    // Everything except a review that is on the website right now.
    tooOld: {
      createdAt: { $lte: cutoff(now, RETENTION.generalDays) },
      $or: [{ status: { $ne: "approved" } }, { publishedAt: null }],
    },
  };

  const report = { dryRun, deleted: {}, deletedTotal: 0, contactsCleared: 0 };
  const earlier = [];
  for (const [name, rule] of Object.entries(rules)) {
    // Each review counts under the first rule it meets, so a dry run shows
    // the same numbers as the real run.
    const filter = earlier.length ? { ...rule, $nor: [...earlier] } : rule;
    const count = dryRun
      ? await CustomerReview.countDocuments(filter)
      : (await CustomerReview.deleteMany(filter)).deletedCount;
    report.deleted[name] = count;
    report.deletedTotal += count;
    earlier.push(rule);
  }

  // What is kept longer (published reviews) still loses its contact details.
  const oldContacts = {
    createdAt: { $lte: cutoff(now, RETENTION.generalDays) },
    $or: [{ mobile: { $ne: "" } }, { email: { $ne: "" } }, { orderNumber: { $ne: "" } }],
    $nor: earlier,
  };
  report.contactsCleared = dryRun
    ? await CustomerReview.countDocuments(oldContacts)
    : (
        await CustomerReview.updateMany(oldContacts, {
          $set: { mobile: "", email: "", orderNumber: "" },
          $push: { history: { action: "contact_cleared", byName: "automatic cleanup", at: now } },
        })
      ).modifiedCount;

  return report;
};
