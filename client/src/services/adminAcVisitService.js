import API_BASE_URL from "./api";

// Full Admin only (the server refuses anyone else): visit report for the Accounting Services pages.
export const getAcVisitReport = async ({ from, to } = {}) => {
  const query = new URLSearchParams();
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  try {
    const response = await fetch(`${API_BASE_URL}/ac-visits/report?${query.toString()}`, {
      headers: { Authorization: `Bearer ${localStorage.getItem("adminToken")}` },
    });
    const data = await response.json();
    return response.ok ? data : { success: false, message: data.message || "Unable to load the report" };
  } catch (error) {
    console.error("Accounting Visit Report Error:", error);
    return { success: false, message: "Unable to load the report" };
  }
};
