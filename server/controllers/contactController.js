import ContactMessage from "../models/ContactMessage.js";
import { validateContactBody } from "../utils/contactValidation.js";

// ============================
// SUBMIT MESSAGE (Public)
// ============================
export const submitMessage = async (req, res) => {
  try {
    // Types, lengths, honeypot, trimming: see utils/contactValidation.js
    const checked = validateContactBody(req.body);

    if (!checked.ok) {
      return res.status(checked.status).json({
        success: false,
        message: checked.message,
      });
    }

    // Honeypot hit: answer exactly like a success so a bot learns nothing, and store nothing.
    if (checked.honeypot) {
      return res.status(201).json({
        success: true,
        message: "Message sent successfully",
      });
    }

    // Only these five validated fields are stored; anything else in the body is ignored.
    await ContactMessage.create(checked.value);

    res.status(201).json({
      success: true,
      message: "Message sent successfully",
    });
  } catch (error) {
    // Log only the error type and code. The full error can quote what the visitor typed (names, phone
    // numbers, PAN / GSTIN in a message) -- e.g. Mongoose validation and duplicate-key errors do.
    console.error("Submit Message Error:", String(error?.name || "Error").slice(0, 60), error?.code ?? "");

    res.status(500).json({
      success: false,
      message: "Unable to send message. Please try again.",
    });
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
