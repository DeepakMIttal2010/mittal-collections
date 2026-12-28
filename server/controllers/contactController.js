import ContactMessage from "../models/ContactMessage.js";
import { isValidRequestId } from "../utils/businessEnquiryConfig.js";
import { sendItEnquiryConfirmation } from "../utils/itEnquiryConfirmation.js";
import { IT_ENQUIRY_SUBJECT, sendItEnquiryNotification } from "../utils/itEnquiryNotification.js";
import { AC_ENQUIRY_SUBJECT, sendAcEnquiryNotification } from "../utils/acEnquiryNotification.js";
import { sendAcEnquiryConfirmation } from "../utils/acEnquiryConfirmation.js";

// Was a single regex with 3 quantified groups over overlapping character
// classes -- CodeQL flagged this as polynomial-backtracking-prone on
// adversarial input (see productController.js's isValidEmail, same fix
// mirrored here). Splitting on the LAST "@" with a plain string op first
// does the same structural check with no backtracking possible.
const isValidEmail = (email) => {
  if (!email || typeof email !== "string" || email.length > 254) return false;
  const atIndex = email.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === email.length - 1) return false;
  const localPart = email.slice(0, atIndex);
  const domainPart = email.slice(atIndex + 1);
  if (/\s/.test(localPart) || /\s/.test(domainPart)) return false;
  if (!domainPart.includes(".")) return false;
  if (domainPart.startsWith(".") || domainPart.endsWith(".")) return false;
  return true;
};

// ============================
// SUBMIT MESSAGE (Public)
// ============================
export const submitMessage = async (req, res) => {
  try {
    const { name, email, mobile, subject, message, requestId } = req.body;

    if (!name || !email || !subject || !message) {
      return res.status(400).json({
        success: false,
        message: "Name, email, subject and message are required",
      });
    }

    if (!isValidEmail(email)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid email address",
      });
    }

    const isItEnquiry = typeof subject === "string" && subject.trim() === IT_ENQUIRY_SUBJECT;
    const isAcEnquiry = typeof subject === "string" && subject.trim() === AC_ENQUIRY_SUBJECT;
    // Optional UUID sent by the IT and Accounting forms: a retry / double-click carrying the same
    // id is acknowledged without saving or emailing a second time.
    const cleanRequestId = isValidRequestId(requestId) ? requestId.toLowerCase() : null;
    const sentOk = { success: true, message: "Message sent successfully" };

    if (cleanRequestId) {
      const existing = await ContactMessage.findOne({ requestId: cleanRequestId }).select("_id").lean();
      if (existing) return res.status(201).json(sentOk);
    }

    let saved;
    try {
      saved = await ContactMessage.create({
        name,
        email: email.toLowerCase().trim(),
        mobile,
        subject,
        message,
        ...(cleanRequestId && { requestId: cleanRequestId }),
      });
    } catch (error) {
      // two simultaneous submits with the same requestId: the loser is a duplicate
      if (error?.code === 11000 && error?.keyPattern?.requestId) {
        return res.status(201).json(sentOk);
      }
      throw error;
    }

    // The enquiry is saved: answer the customer first, then notify.
    res.status(201).json(sentOk);

    if (isItEnquiry) {
      // A mail problem must never undo or hide a saved enquiry, and nothing personal
      // is logged: only the record id and the error class.
      try {
        await sendItEnquiryNotification(saved);
        console.info("IT enquiry notification sent", { enquiryId: String(saved._id) });
      } catch (error) {
        console.error("IT enquiry notification failed", {
          enquiryId: String(saved._id),
          reason: String(error?.name || "Error").slice(0, 60),
        });
      }
      // Separate try: the customer's confirmation does not depend on the business alert.
      try {
        const sent = await sendItEnquiryConfirmation(saved);
        console.info(`IT enquiry confirmation ${sent ? "sent" : "skipped"}`, { enquiryId: String(saved._id) });
      } catch (error) {
        console.error("IT enquiry confirmation failed", {
          enquiryId: String(saved._id),
          reason: String(error?.name || "Error").slice(0, 60),
        });
      }
    }

    if (isAcEnquiry) {
      try {
        await sendAcEnquiryNotification(saved);
        console.info("Accounting enquiry notification sent", { enquiryId: String(saved._id) });
      } catch (error) {
        console.error("Accounting enquiry notification failed", {
          enquiryId: String(saved._id),
          reason: String(error?.name || "Error").slice(0, 60),
        });
      }
      // Separate try: the customer's confirmation does not depend on the business alert.
      try {
        const sent = await sendAcEnquiryConfirmation(saved);
        console.info(`Accounting enquiry confirmation ${sent ? "sent" : "skipped"}`, { enquiryId: String(saved._id) });
      } catch (error) {
        console.error("Accounting enquiry confirmation failed", {
          enquiryId: String(saved._id),
          reason: String(error?.name || "Error").slice(0, 60),
        });
      }
    }
  } catch (error) {
    console.error("Submit Message Error:", error);

    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        message: "Unable to send message. Please try again.",
      });
    }
  }
};

// ============================
// GET ALL MESSAGES (Admin)
// ============================
export const getMessages = async (req, res) => {
  try {
    const sortOrder = req.query.sortOrder === "asc" ? 1 : -1;

    const messages = await ContactMessage.find().sort({
      createdAt: sortOrder,
    });

    res.status(200).json({
      success: true,
      messages,
    });
  } catch (error) {
    console.error("Get Messages Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// MARK AS READ (Admin)
// ============================
export const markAsRead = async (req, res) => {
  try {
    const contactMessage = await ContactMessage.findById(req.params.id);

    if (!contactMessage) {
      return res.status(404).json({
        success: false,
        message: "Message not found",
      });
    }

    contactMessage.isRead = true;
    await contactMessage.save();

    res.status(200).json({
      success: true,
      message: "Marked as read",
    });
  } catch (error) {
    console.error("Mark As Read Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// DELETE MESSAGE (Admin)
// ============================
export const deleteMessage = async (req, res) => {
  try {
    const contactMessage = await ContactMessage.findById(req.params.id);

    if (!contactMessage) {
      return res.status(404).json({
        success: false,
        message: "Message not found",
      });
    }

    await contactMessage.deleteOne();

    res.status(200).json({
      success: true,
      message: "Message deleted successfully",
    });
  } catch (error) {
    console.error("Delete Message Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};
