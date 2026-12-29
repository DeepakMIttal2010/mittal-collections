import express from "express";
import validateObjectId from "../middleware/validateObjectId.js";

import {
  getProductForPOS,
  lookupCustomerByMobile,
  recordOfflineSale,
  getOfflineSales,
  updateOfflineSale,
  deleteOfflineSale,
  voidOfflineSale,
  addSalePayment,
  removeSalePayment,
} from "../controllers/posController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import upload from "../middleware/uploadMiddleware.js";
import imageOptimizer from "../middleware/imageOptimizer.js";
import requirePermission from "../middleware/requirePermission.js";

const router = express.Router();

router.param("id", validateObjectId);
const perm = requirePermission("pos");

router.get(
  "/product/:id",
  authMiddleware,
  adminMiddleware,
  perm,
  getProductForPOS,
);
router.get("/customer", authMiddleware, adminMiddleware, perm, lookupCustomerByMobile);
router.post(
  "/sale",
  authMiddleware,
  adminMiddleware,
  perm,
  upload.single("paymentProof"),
  imageOptimizer,
  recordOfflineSale,
);
router.get("/sales", authMiddleware, adminMiddleware, perm, getOfflineSales);
router.put(
  "/sales/:id",
  authMiddleware,
  adminMiddleware,
  perm,
  upload.single("paymentProof"),
  imageOptimizer,
  updateOfflineSale,
);
router.delete(
  "/sales/:id",
  authMiddleware,
  adminMiddleware,
  perm,
  deleteOfflineSale,
);
router.post(
  "/sales/:id/void",
  authMiddleware,
  adminMiddleware,
  perm,
  voidOfflineSale,
);
router.post("/sales/:id/payments", authMiddleware, adminMiddleware, perm, addSalePayment);
router.delete("/sales/:id/payments/:paymentId", authMiddleware, adminMiddleware, perm, removeSalePayment);

export default router;
