import API_BASE_URL from "./api";

const getToken = () => localStorage.getItem("adminToken");

const call = async (path, { method = "GET", body } = {}) => {
  try {
    const response = await fetch(`${API_BASE_URL}/customer-reviews${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${getToken()}`,
        ...(body && { "Content-Type": "application/json" }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    const data = await response.json().catch(() => ({}));
    return { ...data, success: Boolean(data.success) };
  } catch {
    return { success: false, message: "Unable to reach the server" };
  }
};

export const listCustomerReviews = (filters = {}) => {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => v && params.set(k, v));
  return call(`/admin?${params.toString()}`);
};

export const getCustomerReview = (id) => call(`/admin/${id}`);

export const updateCustomerReviewStatus = (id, body) => call(`/${id}/status`, { method: "PUT", body });

export const markCustomerReviewSeen = (id) => call(`/${id}/seen`, { method: "PUT" });

export const markAllCustomerReviewsSeen = () => call("/mark-all-read", { method: "PUT" });

export const redactCustomerReview = (id, hide) => call(`/${id}/redact`, { method: "PUT", body: { hide } });
