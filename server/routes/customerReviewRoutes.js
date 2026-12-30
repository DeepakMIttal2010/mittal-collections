import express from "express";
import validateObjectId from "../middleware/validateObjectId.js";
import authMiddleware from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import requirePermission from "../middleware/requirePermission.js";
import {
  submitCustomerReview,
  listCustomerReviews,
  getCustomerReview,
  updateCustomerReviewStatus,
  redactCustomerReview,
} from "../controllers/customerReviewController.js";

const router = express.Router();

router.param("id", validateObjectId);

// Its own permission, not "reviews": these records hold guests' contact
// details, so staff who moderate product reviews don't get them by default.
const guard = [authMiddleware, adminMiddleware, requirePermission("customer-reviews")];

// Public: submit only (off by default). There is no public read route yet.
router.post("/", submitCustomerReview);

router.get("/admin", ...guard, listCustomerReviews);
router.get("/admin/:id", ...guard, getCustomerReview);
router.put("/:id/status", ...guard, updateCustomerReviewStatus);
router.put("/:id/redact", ...guard, redactCustomerReview);

export default router;
