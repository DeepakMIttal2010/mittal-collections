import mongoose from "mongoose";

const contactMessageSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
    },

    email: {
      type: String,
      required: [true, "Email is required"],
      trim: true,
      lowercase: true,
    },

    mobile: {
      type: String,
      default: "",
      trim: true,
    },

    subject: {
      type: String,
      required: [true, "Subject is required"],
      trim: true,
    },

    message: {
      type: String,
      required: [true, "Message is required"],
      trim: true,
    },

    isRead: {
      type: Boolean,
      default: false,
    },

    // Optional client-generated UUID so a retry / double-click of the same
    // enquiry is recognised and not saved or emailed twice. The IT and
    // Accounting Services forms send it; sparse-unique so every other message is unaffected.
    requestId: {
      type: String,
      lowercase: true,
      trim: true,
      select: false,
      index: { unique: true, sparse: true },
    },
  },
  {
    timestamps: true,
  },
);

// Admin notification poll's unread-messages query.
contactMessageSchema.index({ isRead: 1, createdAt: -1 });

const ContactMessage = mongoose.model("ContactMessage", contactMessageSchema);

export default ContactMessage;
