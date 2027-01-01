import API_BASE_URL from "./api";

// Reviews from the feedback form: customer agreed AND admin approved.
export const getPublicCustomerReviews = async () => {
  try {
    const response = await fetch(`${API_BASE_URL}/customer-reviews/public`);
    return (await response.json()).reviews || [];
  } catch {
    return []; // The section still shows the other reviews.
  }
};

export const getTestimonials = async () => {
  try {
    const response = await fetch(`${API_BASE_URL}/testimonials`);

    const data = await response.json();

    return {
      success: data.success,
      testimonials: data.testimonials || [],
    };
  } catch (error) {
    console.error("Get Testimonials Error:", error);

    return {
      success: false,
      testimonials: [],
    };
  }
};
