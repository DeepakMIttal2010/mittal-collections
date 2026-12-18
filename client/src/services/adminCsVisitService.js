import API_BASE_URL from "./api";

// Full Admin only: visit report for the CS Geetika Mittal site.
export const getCsVisitReport = async ({ from, to } = {}) => {
  const query = new URLSearchParams();
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  try {
    const response = await fetch(`${API_BASE_URL}/cs-visits/report?${query.toString()}`, {
      headers: { Authorization: `Bearer ${localStorage.getItem("adminToken")}` },
    });
    const data = await response.json();
    return response.ok ? data : { success: false, message: data.message || "Unable to load the report" };
  } catch (error) {
    console.error("CS Visit Report Error:", error);
    return { success: false, message: "Unable to load the report" };
  }
};
