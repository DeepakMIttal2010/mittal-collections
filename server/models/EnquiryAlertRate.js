import mongoose from "mongoose";

// The alerts of the last hour, all in one document (see utils/enquiryAlertLimit.js). Only the record id of the
// enquiry and the time are kept, never what the visitor typed. The list holds at most 20 entries.
const enquiryAlertRateSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    sent: [{ _id: false, enquiry: { type: String, required: true }, at: { type: Date, required: true } }],
  },
  { versionKey: false },
);

export default mongoose.model("EnquiryAlertRate", enquiryAlertRateSchema);
