import express from "express";

import { recordAcVisit, getAcVisitReport } from "../controllers/acVisitController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import requireFullAdmin from "../middleware/requireFullAdmin.js";

const router = express.Router();

// Public, best-effort page-view beacon for the Accounting Services pages.
router.post("/visit", recordAcVisit);
// Full Admin only, enforced here on the server (the sidebar hiding is cosmetic).
router.get("/report", authMiddleware, adminMiddleware, requireFullAdmin, getAcVisitReport);

export default router;
