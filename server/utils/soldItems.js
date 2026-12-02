import Order from "../models/Order.js";
import Product from "../models/Product.js";
import Category from "../models/Category.js";
import { shipDateOf } from "./accountingPosting.js";

// SC-3a: ONE calculation behind the Reports page's "Top Selling Products"
// and "Revenue by Category" sections AND their drill-down lists (owner
// condition 1), so a section row and its list can never disagree.
//
// Basis (owner decision D2, unchanged from the sections): the items of the
// online orders that count as sold in the range -- `soldOrderIds` from
// computeRevenue, i.e. shipped/delivered, not soft-deleted, ship date in
// range -- valued at price x quantity, before any discount. POS sales are
// not included. A product that no longer exists (or has no category) falls
// under "Uncategorized" (categoryId null).

const TOP_PRODUCTS = 10;

export const computeSoldItems = async (soldOrderIds) => {
  const orders = soldOrderIds.length
    ? await Order.find({ _id: { $in: soldOrderIds } })
        .select("orderItems user orderStatus statusHistory updatedAt")
        .lean()
    : [];

  const lines = [];
  for (const order of orders) {
    const shipped = shipDateOf(order);
    (order.orderItems || []).forEach((item, index) => {
      const quantity = Number(item.quantity) || 0;
      const price = Number(item.price) || 0;
      lines.push({
        id: `${order._id}:${index}`,
        orderId: String(order._id),
        userId: order.user ? String(order.user) : null,
        date: shipped,
        productId: item.product ? String(item.product) : null,
        productName: item.name || "",
        quantity,
        unitPrice: price,
        lineTotal: price * quantity,
        categoryId: null,
      });
    });
  }

  const productIds = [...new Set(lines.map((l) => l.productId).filter(Boolean))];
  const products = productIds.length
    ? await Product.find({ _id: { $in: productIds } }).select("category").lean()
    : [];
  const categoryByProduct = new Map(products.map((p) => [String(p._id), p.category ? String(p.category) : null]));
  for (const line of lines) line.categoryId = (line.productId && categoryByProduct.get(line.productId)) || null;

  const categoryIds = [...new Set(lines.map((l) => l.categoryId).filter(Boolean))];
  const categories = categoryIds.length
    ? await Category.find({ _id: { $in: categoryIds } }).select("name").lean()
    : [];
  const categoryName = new Map(categories.map((c) => [String(c._id), c.name]));

  const byProduct = new Map();
  const byCategory = new Map();
  for (const line of lines) {
    const p = byProduct.get(line.productId) || { _id: line.productId, name: line.productName, unitsSold: 0, revenue: 0 };
    p.unitsSold += line.quantity;
    p.revenue += line.lineTotal;
    byProduct.set(line.productId, p);

    const c = byCategory.get(line.categoryId) || {
      _id: line.categoryId,
      name: (line.categoryId && categoryName.get(line.categoryId)) || "Uncategorized",
      revenue: 0,
    };
    c.revenue += line.lineTotal;
    byCategory.set(line.categoryId, c);
  }

  const topProducts = [...byProduct.values()].sort((a, b) => b.revenue - a.revenue).slice(0, TOP_PRODUCTS);
  const revenueByCategory = [...byCategory.values()].sort((a, b) => b.revenue - a.revenue);

  return { lines, topProducts, revenueByCategory };
};

// The lines behind one section row: a product, or a category ("none" =
// the Uncategorized row).
export const soldItemLinesFor = (lines, { productId, categoryId }) =>
  lines.filter((line) => {
    if (productId && line.productId !== productId) return false;
    if (categoryId === "none") return line.categoryId === null;
    if (categoryId && line.categoryId !== categoryId) return false;
    return true;
  });
