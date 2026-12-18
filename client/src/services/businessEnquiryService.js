import API_BASE_URL from "./api";

export const submitBusinessEnquiry = async (payload) => {
  try {
    const response = await fetch(`${API_BASE_URL}/business-enquiries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok && data.success) return { success: true, referenceNo: data.referenceNo };
    return {
      success: false,
      status: response.status,
      message: data.message || "Unable to submit. Please try again.",
    };
  } catch {
    return { success: false, status: 0, message: "Unable to submit. Please check your connection and try again." };
  }
};
