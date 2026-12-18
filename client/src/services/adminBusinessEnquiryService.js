import API_BASE_URL from "./api";

const getToken = () => localStorage.getItem("adminToken");
const headers = (json = false) => ({
  Authorization: `Bearer ${getToken()}`,
  ...(json && { "Content-Type": "application/json" }),
});

const call = async (path, options = {}) => {
  try {
    const response = await fetch(`${API_BASE_URL}/business-enquiries${path}`, options);
    const data = await response.json().catch(() => ({}));
    return { ...data, success: Boolean(data.success), httpStatus: response.status };
  } catch {
    return { success: false, message: "Unable to reach the server" };
  }
};

export const listBusinessEnquiries = (filters = {}) => {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => v && params.set(k, v));
  return call(`/admin?${params.toString()}`, { headers: headers() });
};

export const getBusinessEnquiry = (id) => call(`/admin/${id}`, { headers: headers() });

export const updateBusinessEnquiry = (id, body) =>
  call(`/admin/${id}`, { method: "PUT", headers: headers(true), body: JSON.stringify(body) });

export const addBusinessEnquiryNote = (id, text) =>
  call(`/admin/${id}/notes`, { method: "POST", headers: headers(true), body: JSON.stringify({ text }) });
