import express from "express";
import validateObjectId from "../middleware/validateObjectId.js";
import authMiddleware from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import requirePermission from "../middleware/requirePermission.js";
import { businessEnquiryLimiter } from "../middleware/businessEnquiryLimiter.js";
import {
  submitEnquiry,
  listEnquiries,
  getEnquiry,
  updateEnquiry,
  addNote,
} from "../controllers/businessEnquiryController.js";

const router = express.Router();

router.param("id", validateObjectId);
const guard = [authMiddleware, adminMiddleware, requirePermission("business-enquiries")];

// Public: submit only. There is intentionally no public read endpoint.
router.post("/", businessEnquiryLimiter, submitEnquiry);

// Admin (auth + admin + permission enforced on every route).
router.get("/admin", ...guard, listEnquiries);
router.get("/admin/:id", ...guard, getEnquiry);
router.put("/admin/:id", ...guard, updateEnquiry);
router.post("/admin/:id/notes", ...guard, addNote);

export default router;
