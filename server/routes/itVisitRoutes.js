import express from "express";

import { recordItVisit, getItVisitReport } from "../controllers/itVisitController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import requireFullAdmin from "../middleware/requireFullAdmin.js";

const router = express.Router();

// Public, best-effort page-view beacon for the IT Services pages.
router.post("/visit", recordItVisit);
// Full Admin only, enforced here on the server (the sidebar hiding is cosmetic).
router.get("/report", authMiddleware, adminMiddleware, requireFullAdmin, getItVisitReport);

export default router;
