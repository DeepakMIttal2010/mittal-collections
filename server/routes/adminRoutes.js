import express from "express";
import validateObjectId from "../middleware/validateObjectId.js";

import {
  getDashboardData,
  getNotifications,
  markAllNotificationsRead,
  getReportsData,
  getVisitLog,
  getProductEngagement,
  getProductWishlistUsers,
  getProductCartUsers,
  getProductViewUsers,
  getEngagementDetails,
  getAbandonedCartDetails,
  deleteAbandonedCart,
} from "../controllers/adminController.js";
import { getGoogleReportsData } from "../controllers/googleReportsController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import requirePermission from "../middleware/requirePermission.js";
import requireFullAdmin from "../middleware/requireFullAdmin.js";
import { getAdminAuditLog } from "../controllers/adminAuditLogController.js";
import { getMailLogs, exportMailLogs, getCustomerNotifications, searchCustomers } from "../controllers/adminMailLogController.js";
import { getLoyaltyDetails } from "../controllers/loyaltyDetailsController.js";
import { getSalesDetails } from "../controllers/salesDetailsController.js";
import { getTrafficDetails } from "../controllers/trafficDetailsController.js";

const router = express.Router();

router.param("id", validateObjectId);
router.param("productId", validateObjectId);
const dashboardPerm = requirePermission("dashboard");
const reportsPerm = requirePermission("reports");

// Sabhi admin routes: pehle login check, phir admin-role check
router.get("/dashboard", authMiddleware, adminMiddleware, dashboardPerm, getDashboardData);

// PR-9a: admin audit log -- read-only, Full Admin only (restricted staff
// are refused whatever their role grants). No write routes on purpose.
router.get("/audit-log", authMiddleware, adminMiddleware, requireFullAdmin, getAdminAuditLog);

// A2 Communication History: which emails went to a customer, which failed or
// were skipped (and why), and the customer's bell notifications. Read-only,
// Full Admin only. No write routes on purpose.
router.get("/mail-logs", authMiddleware, adminMiddleware, requireFullAdmin, getMailLogs);
router.get("/mail-logs/export", authMiddleware, adminMiddleware, requireFullAdmin, exportMailLogs);
// The customer pickers on that page: up to 8 suggestions (id, name, email only).
router.get("/customer-search", authMiddleware, adminMiddleware, requireFullAdmin, searchCustomers);
router.get("/customer-notifications", authMiddleware, adminMiddleware, requireFullAdmin, getCustomerNotifications);

// The notification bell is a persistent header widget every admin
// account sees, not a distinct section a role can be granted/denied —
// deliberately left ungated beyond the existing admin-only check.
router.get(
  "/notifications",
  authMiddleware,
  adminMiddleware,
  getNotifications,
);

router.put(
  "/notifications/mark-all-read",
  authMiddleware,
  adminMiddleware,
  markAllNotificationsRead,
);

router.get("/reports", authMiddleware, adminMiddleware, reportsPerm, getReportsData);
// SC-1: the rows behind each Loyalty & Referral tile (see the controller).
router.get("/reports/loyalty-details", authMiddleware, adminMiddleware, reportsPerm, getLoyaltyDetails);
// SC-2: the records behind the Revenue, Orders and AOV tiles.
router.get("/reports/sales-details", authMiddleware, adminMiddleware, reportsPerm, getSalesDetails);
// SC-3b: the records behind the traffic sections (funnel, pages, devices,
// locations, searches). No visitor identity is ever returned.
router.get("/reports/traffic-details", authMiddleware, adminMiddleware, reportsPerm, getTrafficDetails);

router.get(
  "/reports/google",
  authMiddleware,
  adminMiddleware,
  reportsPerm,
  getGoogleReportsData,
);

router.get("/visits", authMiddleware, adminMiddleware, reportsPerm, getVisitLog);

router.get(
  "/product-engagement",
  authMiddleware,
  adminMiddleware,
  reportsPerm,
  getProductEngagement,
);

router.get(
  "/product-engagement/:productId/wishlist-users",
  authMiddleware,
  adminMiddleware,
  reportsPerm,
  getProductWishlistUsers,
);

router.get(
  "/product-engagement/:productId/cart-users",
  authMiddleware,
  adminMiddleware,
  reportsPerm,
  getProductCartUsers,
);

router.get(
  "/product-engagement/:productId/view-users",
  authMiddleware,
  adminMiddleware,
  reportsPerm,
  getProductViewUsers,
);

router.get(
  "/product-engagement/details",
  authMiddleware,
  adminMiddleware,
  reportsPerm,
  getEngagementDetails,
);

router.get(
  "/abandoned-carts",
  authMiddleware,
  adminMiddleware,
  reportsPerm,
  getAbandonedCartDetails,
);

router.delete(
  "/abandoned-carts/:id",
  authMiddleware,
  adminMiddleware,
  reportsPerm,
  deleteAbandonedCart,
);

export default router;
