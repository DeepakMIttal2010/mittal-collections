import { useState } from "react";
import { NavLink, useNavigate, useLocation } from "react-router-dom";
import {
  FaTachometerAlt,
  FaBoxOpen,
  FaTags,
  FaShoppingCart,
  FaUsers,
  FaChartLine,
  FaRupeeSign,
  FaBalanceScale,
  FaCog,
  FaSignOutAlt,
  FaCommentDots,
  FaPaperPlane,
  FaFileAlt,
  FaNewspaper,
  FaAward,
  FaEnvelopeOpenText,
  FaBriefcase,
  FaLink,
  FaImages,
  FaTag,
  FaPercent,
  FaStar,
  FaQuestionCircle,
  FaFileImport,
  FaTicketAlt,
  FaUndoAlt,
  FaMapMarkedAlt,
  FaQrcode,
  FaBook,
  FaChevronDown,
  FaLayerGroup,
  FaFire,
  FaAngleDoubleLeft,
  FaAngleDoubleRight,
  FaUserShield,
  FaUserLock,
  FaHistory,
  FaGlobe,
  FaLaptopCode,
  FaCalculator,
} from "react-icons/fa";

import { logoutAdmin, getCurrentAdminUser } from "../../services/authService";
import { permissionForPath } from "../../config/adminPermissions";

import "./AdminSidebar.css";

const NAV_GROUPS = [
  {
    label: "Overview",
    items: [
      { to: "/admin", end: true, icon: FaTachometerAlt, label: "Dashboard" },
      { to: "/admin/reports", icon: FaChartLine, label: "Reports" },
      { to: "/admin/expenses", icon: FaRupeeSign, label: "Expenses" },
      { to: "/admin/accounts", icon: FaBalanceScale, label: "Accounts (Books)" },
      { to: "/admin/walkthrough", icon: FaBook, label: "Product Walkthrough" },
    ],
  },
  {
    label: "Catalog & Stock",
    items: [
      { to: "/admin/products", icon: FaBoxOpen, label: "Products & Stock" },
      { to: "/admin/products/bulk-import", icon: FaFileImport, label: "Bulk Import" },
      { to: "/admin/print-labels", icon: FaQrcode, label: "Print QR Labels" },
      { to: "/admin/categories", icon: FaTags, label: "Categories" },
      { to: "/admin/subcategories", icon: FaTags, label: "Sub Categories" },
    ],
  },
  {
    label: "Sales",
    items: [
      { to: "/admin/orders", icon: FaShoppingCart, label: "Orders" },
      { to: "/admin/pos", icon: FaShoppingCart, label: "POS Cart" },
      { to: "/admin/pos/sales", icon: FaShoppingCart, label: "POS Sales" },
      { to: "/admin/coupons", icon: FaPercent, label: "Coupons" },
      { to: "/admin/returns", icon: FaUndoAlt, label: "Returns" },
      { to: "/admin/delivery-demand", icon: FaMapMarkedAlt, label: "Delivery Demand" },
    ],
  },
  {
    label: "Customers",
    items: [
      { to: "/admin/customers", icon: FaUsers, label: "Customers" },
      // Full Admin only: the whole mail history of every customer.
      { to: "/admin/mail-log", icon: FaEnvelopeOpenText, label: "Communication History", fullAdminOnly: true },
      { to: "/admin/rewards-settings", icon: FaAward, label: "Rewards Settings" },
      { to: "/admin/testimonials", icon: FaCommentDots, label: "Testimonials" },
      { to: "/admin/reviews", icon: FaStar, label: "Reviews" },
      { to: "/admin/customer-reviews", icon: FaCommentDots, label: "Customer Reviews" },
      { to: "/admin/questions", icon: FaQuestionCircle, label: "Questions" },
    ],
  },
  {
    label: "Content & Marketing",
    items: [
      { to: "/admin/banners", icon: FaImages, label: "Home Banners" },
      { to: "/admin/trending", icon: FaFire, label: "Top Trending by Category" },
      { to: "/admin/new-arrivals", icon: FaLayerGroup, label: "New Arrivals by Category" },
      { to: "/admin/price-ranges", icon: FaTag, label: "Shop by Price" },
      { to: "/admin/pages", icon: FaFileAlt, label: "Site Content" },
      { to: "/admin/articles", icon: FaNewspaper, label: "Articles" },
      { to: "/admin/footer-links", icon: FaLink, label: "Footer Links" },
      { to: "/admin/newsletter", icon: FaPaperPlane, label: "Newsletter" },
    ],
  },
  {
    label: "Support",
    items: [
      { to: "/admin/messages", icon: FaEnvelopeOpenText, label: "Messages" },
      { to: "/admin/business-enquiries", icon: FaBriefcase, label: "Business Enquiries" },
      { to: "/admin/tickets", icon: FaTicketAlt, label: "Support Tickets" },
    ],
  },
  {
    label: "Team & Access",
    items: [
      { to: "/admin/staff-users", icon: FaUserShield, label: "Staff Users" },
      { to: "/admin/roles", icon: FaUserLock, label: "Roles & Permissions" },
      // Full Admin only, whatever a restricted role grants. (Its path would
      // otherwise fall under the "/admin" dashboard permission.)
      { to: "/admin/audit-log", icon: FaHistory, label: "Audit Log", fullAdminOnly: true },
      { to: "/admin/cs-visits", icon: FaGlobe, label: "CS Site Visits", fullAdminOnly: true },
      { to: "/admin/it-visits", icon: FaLaptopCode, label: "IT Site Visits", fullAdminOnly: true },
      { to: "/admin/ac-visits", icon: FaCalculator, label: "Accounting Site Visits", fullAdminOnly: true },
    ],
  },
  {
    label: "Configuration",
    items: [
      { to: "/admin/settings", icon: FaCog, label: "Settings" },
      {
        to: "/admin/pricing-rules",
        icon: FaCalculator,
        label: "Cost/Price Auto-Fill",
      },
    ],
  },
];

// A user with no adminRole (full/unrestricted admin — every account
// that existed before this feature, including the owner's own) sees
// every group/item unchanged. A restricted staff account only sees
// items whose permission key it was granted; a group left with zero
// visible items is dropped entirely rather than shown as an empty
// header.
function visibleNavGroups(user) {
  if (!user?.adminRole) return NAV_GROUPS;

  const permissions = user.adminRole.permissions || [];

  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) => !item.fullAdminOnly && permissions.includes(permissionForPath(item.to)),
    ),
  })).filter((group) => group.items.length > 0);
}

// A group starts open if the page currently being viewed lives inside it —
// otherwise the sidebar always opens on the first visible group with
// everything else collapsed, defeating the point of grouping.
const groupContainingPath = (groups, pathname) =>
  groups.find((group) =>
    group.items.some((item) =>
      item.end ? pathname === item.to : pathname.startsWith(item.to),
    ),
  )?.label;

function AdminSidebar() {
  const navigate = useNavigate();
  const location = useLocation();

  const user = getCurrentAdminUser();
  const groups = visibleNavGroups(user);

  const [openGroup, setOpenGroup] = useState(
    () => groupContainingPath(groups, location.pathname) || groups[0]?.label,
  );

  // Persisted so it stays collapsed/expanded across page loads, not just
  // for this one session — an admin who prefers the icon-only view
  // (more room for tables/reports) shouldn't have to re-collapse it
  // every time they navigate. This sidebar had zero responsive
  // breakpoints — the full 260px width was the default on every screen
  // size, leaving a 375px phone/small-tablet admin view with only
  // ~115px for actual page content until someone manually hit collapse.
  // First-ever visit (no stored preference yet) now defaults to
  // collapsed on a narrow viewport instead; an explicit prior choice —
  // stored once a person has ever toggled it, on any device — always
  // wins over this guess.
  const [collapsed, setCollapsed] = useState(() => {
    const stored = localStorage.getItem("adminSidebarCollapsed");
    if (stored !== null) return stored === "true";
    return window.innerWidth < 768;
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("adminSidebarCollapsed", String(next));
      return next;
    });
  };

  const handleLogout = () => {
    const confirmLogout = window.confirm("Are you sure you want to logout?");

    if (!confirmLogout) return;

    logoutAdmin();

    navigate("/admin/login");
  };

  return (
    <aside className={`admin-sidebar ${collapsed ? "collapsed" : ""}`}>
      <div className="sidebar-logo">
        {!collapsed && (
          <div className="sidebar-logo-text">
            <h2>Mittal Collections</h2>
            <span>Admin Panel</span>
          </div>
        )}

        <button
          type="button"
          className="sidebar-collapse-btn"
          onClick={toggleCollapsed}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <FaAngleDoubleRight /> : <FaAngleDoubleLeft />}
        </button>
      </div>

      <div className="admin-user">
        <div className="avatar">{user?.name?.charAt(0).toUpperCase()}</div>

        {!collapsed && (
          <div>
            <h4>{user?.name}</h4>

            <p>{user?.role}</p>
          </div>
        )}
      </div>

      <nav>
        {groups.map((group) => {
          const isOpen = !collapsed && openGroup === group.label;

          return (
            <div key={group.label} className="sidebar-group">
              {!collapsed && (
                <button
                  type="button"
                  className="sidebar-group-label"
                  aria-expanded={isOpen}
                  onClick={() => setOpenGroup(isOpen ? null : group.label)}
                >
                  <span>{group.label}</span>
                  <FaChevronDown
                    className={`sidebar-group-chevron ${isOpen ? "open" : ""}`}
                  />
                </button>
              )}

              {/* Collapsed: every item shows as a bare icon (no group
                  header, no accordion — there's no room for the label
                  that would explain the grouping), with the label still
                  reachable via the native title-attribute tooltip. */}
              {(isOpen || collapsed) && (
                <div className="sidebar-group-items">
                  {group.items.map(({ to, end, icon: Icon, label }) => (
                    <NavLink
                      key={to}
                      end={end}
                      to={to}
                      title={collapsed ? label : undefined}
                    >
                      <Icon />
                      {!collapsed && <span>{label}</span>}
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <button
        className="logout-btn"
        onClick={handleLogout}
        title={collapsed ? "Logout" : undefined}
      >
        <FaSignOutAlt />
        {!collapsed && "Logout"}
      </button>
    </aside>
  );
}

export default AdminSidebar;
