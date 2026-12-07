import API_BASE_URL from "./api";

// A2 Communication History: read-only admin APIs (Full Admin only on the
// server). The email log, a CSV of it, and one customer's bell notifications.

const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem("adminToken")}` });

const toQueryString = (params = {}) => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") query.set(key, value);
  }
  return query.toString();
};

const getJson = async (path, params, failMessage) => {
  try {
    const response = await fetch(`${API_BASE_URL}${path}?${toQueryString(params)}`, { headers: authHeaders() });
    const data = await response.json();
    return response.ok ? data : { success: false, message: data.message || failMessage };
  } catch (error) {
    console.error("Communication History Error:", error);
    return { success: false, message: failMessage };
  }
};

export const getMailLogs = (params) => getJson("/admin/mail-logs", params, "Unable to load the email log");

export const getCustomerNotifications = (params) =>
  getJson("/admin/customer-notifications", params, "Unable to load the notifications");

// Customer pickers: up to 8 suggestions by name or email (2+ letters), or one
// customer by id. Only id, name and email come back.
export const searchCustomers = (q) => getJson("/admin/customer-search", { q }, "Unable to search customers");

export const getCustomerById = (id) => getJson("/admin/customer-search", { id }, "Unable to load the customer");

// The list shown when the empty Customer box is clicked: every customer (the
// server stops at 500), recently emailed first, then A-Z. Same id/name/email.
export const listCustomers = () => getJson("/admin/customer-search", { recent: 1 }, "Unable to load the customers");

// The CSV needs the login header, so it is fetched and saved from here
// rather than opened as a plain link.
export const downloadMailLogsCsv = async (params) => {
  try {
    const response = await fetch(`${API_BASE_URL}/admin/mail-logs/export?${toQueryString(params)}`, {
      headers: authHeaders(),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      return { success: false, message: data.message || "Unable to export the email log" };
    }
    const blob = await response.blob();
    const match = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") || "");
    return {
      success: true,
      blob,
      filename: match?.[1] || "mail-log.csv",
      truncated: response.headers.get("x-export-truncated") === "true",
    };
  } catch (error) {
    console.error("Communication History Export Error:", error);
    return { success: false, message: "Unable to export the email log" };
  }
};
