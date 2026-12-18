import express from "express";

import { recordCsVisit, getCsVisitReport } from "../controllers/csVisitController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import requireFullAdmin from "../middleware/requireFullAdmin.js";

const router = express.Router();

// Public, best-effort page-view beacon for the CS Geetika Mittal site.
router.post("/visit", recordCsVisit);
// Full Admin only (owner decision: the profile owner does not see this log).
router.get("/report", authMiddleware, adminMiddleware, requireFullAdmin, getCsVisitReport);

export default router;
