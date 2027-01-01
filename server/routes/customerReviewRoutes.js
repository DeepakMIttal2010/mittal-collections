import express from "express";
import validateObjectId from "../middleware/validateObjectId.js";
import authMiddleware from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import requirePermission from "../middleware/requirePermission.js";
import requireCronSecret from "../middleware/requireCronSecret.js";
import {
  getFormStatus,
  getPublicCustomerReviews,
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

// Public: whether the form is open, submit (off by default), and the approved
// reviews whose customers agreed to be shown.
router.get("/form", getFormStatus);
router.get("/public", getPublicCustomerReviews);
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
