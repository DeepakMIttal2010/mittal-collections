import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { permissionForPath } from "../src/config/adminPermissions.js";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the page has its own permission, not the product-review one", () => {
  assert.equal(permissionForPath("/admin/customer-reviews"), "customer-reviews");
  assert.equal(permissionForPath("/admin/reviews"), "reviews");
  assert.ok(read("../../server/config/adminPermissions.js").includes('key: "customer-reviews"'));
});

test("the admin route and the sidebar entry exist", () => {
  assert.ok(read("../src/routes/AppRoutes.jsx").includes('path="customer-reviews"'));
  assert.ok(read("../src/components/admin/AdminSidebar.jsx").includes('to: "/admin/customer-reviews"'));
});

test("the reasons offered are exactly the ones the server accepts", () => {
  const server = read("../../server/utils/customerReviewConfig.js").match(/REASON_CODES = \[([^\]]+)\]/)[1];
  const client = read("../src/pages/admin/AdminCustomerReviews.jsx").match(/const REASONS = \[([\s\S]+?)\n\];/)[1];
  assert.deepEqual(
    [...client.matchAll(/\["([a-z_]+)"/g)].map((m) => m[1]),
    [...server.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]),
  );
});
