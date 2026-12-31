import API_BASE_URL from "./api";

const FEEDBACK_URL = `${API_BASE_URL}/customer-reviews`;

/** "open", "closed" or "error". */
export const getFeedbackStatus = async () => {
  try {
    const response = await fetch(`${FEEDBACK_URL}/form`);
    const data = await response.json();
    if (!response.ok || typeof data.open !== "boolean") return "error";
    return data.open ? "open" : "closed";
  } catch {
    return "error";
  }
};

export const sendFeedback = async (feedback) => {
  try {
    const response = await fetch(FEEDBACK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(feedback),
    });
    const data = await response.json().catch(() => ({}));
    return { success: Boolean(response.ok && data.success), status: response.status, reviewNo: data.reviewNo };
  } catch {
    return { success: false, status: 0 };
  }
};
