import express from "express";
import validateObjectId from "../middleware/validateObjectId.js";
import authMiddleware from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import requirePermission from "../middleware/requirePermission.js";
import requireCronSecret from "../middleware/requireCronSecret.js";
import {
  getFormStatus,
  submitCustomerReview,
  listCustomerReviews,
  getCustomerReview,
  updateCustomerReviewStatus,
  redactCustomerReview,
  markCustomerReviewSeen,
  markAllCustomerReviewsSeen,
  runCustomerReviewCleanup,
} from "../controllers/customerReviewController.js";

const router = express.Router();

router.param("id", validateObjectId);

// Its own permission, not "reviews": these records hold guests' contact
// details, so staff who moderate product reviews don't get them by default.
const guard = [authMiddleware, adminMiddleware, requirePermission("customer-reviews")];

// Public: whether the form is open, and submit (off by default). There is no
// public route that returns reviews.
router.get("/form", getFormStatus);
router.post("/", submitCustomerReview);

// Daily deletion of old data, called by an external scheduler. GET as well as
// POST because the scheduler defaults to GET.
router.post("/cleanup", requireCronSecret, runCustomerReviewCleanup);
router.get("/cleanup", requireCronSecret, runCustomerReviewCleanup);

router.get("/admin", ...guard, listCustomerReviews);
router.get("/admin/:id", ...guard, getCustomerReview);
router.put("/:id/status", ...guard, updateCustomerReviewStatus);
router.put("/:id/redact", ...guard, redactCustomerReview);
router.put("/:id/seen", ...guard, markCustomerReviewSeen);
router.put("/mark-all-read", ...guard, markAllCustomerReviewsSeen);

export default router;
