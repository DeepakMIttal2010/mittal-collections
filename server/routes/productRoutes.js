import express from "express";
import validateObjectId from "../middleware/validateObjectId.js";
import { uploadProductMedia } from "../middleware/uploadMiddleware.js";
import imageOptimizer from "../middleware/imageOptimizer.js";
import authMiddleware from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import requirePermission from "../middleware/requirePermission.js";
import requireWriteAccess from "../middleware/requireWriteAccess.js";
import { searchLimiter, suggestionsLimiter } from "../middleware/searchLimiter.js";
import { emailTriggerLimiter } from "../middleware/emailTriggerLimiter.js";

import {
  getProducts,
  getAllProductsAdmin,
  getProductByIdAdmin,
  duplicateProduct,
  decodeProductNumberController,
  getTrendingProducts,
  getTrendingProductsByCategory,
  getNewArrivalProducts,
  getNewArrivalsByCategory,
  getGiftingProductsByCategory,
  getBestSellers,
  getBigSavingsProducts,
  getSearchSuggestions,
  getProductById,
  getRelatedProducts,
  getProductsByIds,
  addProduct,
  updateProduct,
  restoreProduct,
  updateProductTrending,
  deleteProduct,
  permanentlyDeleteProduct,
  subscribeStockAlert,
} from "../controllers/productController.js";

const router = express.Router();

router.param("id", validateObjectId);
const perm = requirePermission("products");
const canCreate = requireWriteAccess("products", "new");
const canModify = requireWriteAccess("products", "modified");

// Public routes — koi bhi dekh sakta hai
router.get("/", searchLimiter, getProducts);
router.get("/trending", getTrendingProducts);
router.get("/trending-by-category", getTrendingProductsByCategory);
router.get("/new-arrivals", getNewArrivalProducts);
router.get("/new-arrivals-by-category", getNewArrivalsByCategory);
router.get("/gifting", getGiftingProductsByCategory);
router.get("/best-sellers", getBestSellers);
router.get("/big-savings", getBigSavingsProducts);
router.get("/suggestions", suggestionsLimiter, getSearchSuggestions);

// Admin-only routes — login + admin role dono zaroori (must come before /:id)
router.get("/admin", authMiddleware, adminMiddleware, perm, getAllProductsAdmin);
router.get(
  "/decode-number",
  authMiddleware,
  adminMiddleware,
  perm,
  decodeProductNumberController,
);

// Before "/:id", or "batch" would be read as a product id.
router.get("/batch", getProductsByIds);
router.get("/:id", getProductById);
router.get("/:id/related", getRelatedProducts);
router.get("/:id/admin", authMiddleware, adminMiddleware, perm, getProductByIdAdmin);
// Reuses emailTriggerLimiter (see its own header comment) -- this stores
// an alert for a FUTURE back-in-stock email rather than sending one
// immediately, but it's the same public, unauthenticated, no-ownership-
// check shape as the routes that limiter already covers: unthrottled, a
// script could mass-subscribe scraped/guessed third-party emails to
// unsolicited "back in stock" mail (deep bug sweep, 2026-10-20).
router.post("/:id/notify", emailTriggerLimiter, subscribeStockAlert);

const productMediaFields = uploadProductMedia.fields([
  { name: "images", maxCount: 6 },
  { name: "videos", maxCount: 2 },
]);

router.post(
  "/",
  authMiddleware,
  adminMiddleware,
  perm,
  canCreate,
  productMediaFields,
  imageOptimizer,
  addProduct,
);

router.post(
  "/:id/duplicate",
  authMiddleware,
  adminMiddleware,
  perm,
  canCreate,
  duplicateProduct,
);

router.put(
  "/:id",
  authMiddleware,
  adminMiddleware,
  perm,
  canModify,
  productMediaFields,
  imageOptimizer,
  updateProduct,
);

router.put(
  "/:id/restore",
  authMiddleware,
  adminMiddleware,
  perm,
  canModify,
  restoreProduct,
);

// Trending flags only -- no full-form replace (see updateProductTrending).
router.patch(
  "/:id/trending",
  authMiddleware,
  adminMiddleware,
  perm,
  canModify,
  updateProductTrending,
);

router.delete("/:id", authMiddleware, adminMiddleware, perm, canModify, deleteProduct);
router.delete(
  "/:id/permanent",
  authMiddleware,
  adminMiddleware,
  perm,
  canModify,
  permanentlyDeleteProduct,
);

export default router;
