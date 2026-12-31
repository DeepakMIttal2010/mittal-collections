import ContactMessage from "../models/ContactMessage.js";
import { validateContactBody } from "../utils/contactValidation.js";
import { sendItEnquiryConfirmation } from "../utils/itEnquiryConfirmation.js";
import { IT_ENQUIRY_SUBJECT, sendItEnquiryNotification } from "../utils/itEnquiryNotification.js";
import { AC_ENQUIRY_SUBJECT, sendAcEnquiryNotification } from "../utils/acEnquiryNotification.js";
import { sendAcEnquiryConfirmation } from "../utils/acEnquiryConfirmation.js";

// Log only the error type and code. The full error can quote what the visitor typed (names, phone numbers,
// message text): Mongoose validation / cast errors and duplicate-key errors do.
const logError = (label, error) =>
  console.error(label, String(error?.name || "Error").slice(0, 60), error?.code ?? "");

// ============================
// SUBMIT MESSAGE (Public)
// ============================
export const submitMessage = async (req, res) => {
  try {
    // Types, lengths, honeypot, trimming: see utils/contactValidation.js
    const checked = validateContactBody(req.body);
    if (!checked.ok) {
      return res.status(checked.status).json({ success: false, message: checked.message });
    }

    const sentOk = { success: true, message: "Message sent successfully" };
    // Honeypot hit: answer exactly like a success so a bot learns nothing; nothing is saved or emailed.
    if (checked.honeypot) return res.status(201).json(sentOk);

    const { value } = checked;
    const isItEnquiry = value.subject === IT_ENQUIRY_SUBJECT;
    const isAcEnquiry = value.subject === AC_ENQUIRY_SUBJECT;
    // Optional UUID sent by the IT and Accounting forms: a retry / double-click carrying the same
    // id is acknowledged without saving or emailing a second time.
    const cleanRequestId = checked.requestId;

    if (cleanRequestId) {
      const existing = await ContactMessage.findOne({ requestId: cleanRequestId }).select("_id").lean();
      if (existing) return res.status(201).json(sentOk);
    }

    let saved;
    try {
      // Only the validated fields are stored; anything else in the body is ignored.
      saved = await ContactMessage.create({
        ...value,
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
        const sent = await sendItEnquiryNotification(saved);
        console.info(`IT enquiry notification ${sent ? "sent" : "skipped"}`, { enquiryId: String(saved._id) });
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
        const sent = await sendAcEnquiryNotification(saved);
        console.info(`Accounting enquiry notification ${sent ? "sent" : "skipped"}`, { enquiryId: String(saved._id) });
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
    logError("Submit Message Error:", error);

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
    logError("Get Messages Error:", error);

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
    logError("Mark As Read Error:", error);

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
    logError("Delete Message Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};
