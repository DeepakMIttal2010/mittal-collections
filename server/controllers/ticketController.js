import mongoose from "mongoose";
import Ticket from "../models/Ticket.js";
import Order from "../models/Order.js";
import SiteSettings from "../models/SiteSettings.js";
import { sendEmail } from "../config/mailer.js";
import { notifyUser } from "../utils/notify.js";
import { hasAdminPermission } from "../utils/adminAccess.js";
import { escapeHtml } from "../utils/escapeHtml.js";

// Also used by deliveryFeedbackController.js for the ticket a "No"
// delivery-feedback answer opens.
export const notifyAdmin = async (ticket, latestMessage) => {
  try {
    const settings = await SiteSettings.findOne();

    if (!settings?.email) return;

    await sendEmail({
      meta: { type: "admin_ticket_new" },
      to: settings.email,
      subject: `[Ticket #${ticket._id.toString().slice(-6)}] ${ticket.subject}`,
      html: `
        <p>${escapeHtml(latestMessage.senderName)} wrote:</p>
        <p>${escapeHtml(latestMessage.message)}</p>
        <p><a href="${process.env.CLIENT_URL}/admin/tickets">View in admin panel</a></p>
      `,
    });
  } catch (error) {
    console.error("Notify Admin (Ticket) Error:", error);
  }
};

const notifyCustomer = async (ticket, customerEmail, latestMessage) => {
  try {
    await sendEmail({
      meta: { type: "ticket_reply", userId: ticket.user?._id ?? ticket.user },
      to: customerEmail,
      subject: `New reply on your support ticket: ${ticket.subject}`,
      html: `
        <p>Hi,</p>
        <p>You have a new reply on your support ticket "${escapeHtml(ticket.subject)}":</p>
        <p style="padding:12px; background:#f8f9fa; border-radius:8px;">${escapeHtml(latestMessage.message)}</p>
        <p><a href="${process.env.CLIENT_URL}/tickets/${ticket._id}">View and reply</a></p>
      `,
    });
  } catch (error) {
    console.error("Notify Customer (Ticket) Error:", error);
  }
};

// ============================
// CREATE TICKET (Customer)
// ============================
export const createTicket = async (req, res) => {
  try {
    const { subject, message, order } = req.body;

    if (!subject?.trim() || !message?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Subject and message are required",
      });
    }

    // Was trusted straight from req.body with no ownership check -- the
    // UI's order dropdown only ever offers the customer's own orders,
    // but a direct API call could attach ANY guessed/incremented order
    // ID. getTicketById later populates this field with totalPrice/
    // orderStatus/createdAt and returns it to the ticket's owner, so an
    // unverified order here was a real cross-customer data leak, not
    // just a UI inconsistency (deep bug sweep, 2026-10-20). Scoping the
    // lookup to req.user._id makes an order that isn't the caller's own
    // silently not link, rather than erroring the whole ticket out --
    // a wrong/stale order ID shouldn't block submitting a support
    // request.
    // CodeQL flagged `order` flowing straight into the query filter below
    // as a "database query built from user-controlled sources" -- a
    // non-string value (e.g. {"$ne": null}) would be passed through by
    // Mongoose as a raw query operator instead of being cast to an
    // ObjectId, so this validates its shape before it ever reaches the
    // query, same pattern already used throughout this codebase (PR #307
    // CI, 2026-10-20).
    let verifiedOrderId = null;
    if (order && mongoose.Types.ObjectId.isValid(order)) {
      const ownedOrder = await Order.findOne({ _id: order, user: req.user._id }).select("_id");
      verifiedOrderId = ownedOrder?._id || null;
    }

    const ticket = await Ticket.create({
      user: req.user._id,
      subject: subject.trim(),
      order: verifiedOrderId,
      messages: [
        {
          sender: "customer",
          senderName: req.user.name,
          message: message.trim(),
        },
      ],
      lastMessageAt: new Date(),
    });

    notifyAdmin(ticket, ticket.messages[0]).catch(() => {});

    res.status(201).json({
      success: true,
      ticket,
    });
  } catch (error) {
    console.error("Create Ticket Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET MY TICKETS (Customer)
// ============================
export const getMyTickets = async (req, res) => {
  try {
    const tickets = await Ticket.find({ user: req.user._id })
      .select("-messages")
      .sort({ lastMessageAt: -1 });

    res.status(200).json({
      success: true,
      tickets,
    });
  } catch (error) {
    console.error("Get My Tickets Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET ALL TICKETS (Admin)
// ============================
export const getAllTicketsAdmin = async (req, res) => {
  try {
    const filter = {};

    // typeof guard, not just truthiness -- an object-shaped query param
    // (e.g. ?status[$ne]=x) would otherwise flow straight into this
    // Mongo filter as a raw operator object instead of a literal value.
    if (typeof req.query.status === "string") filter.status = req.query.status;

    // Safety ceiling, not real pagination — see orderController.js's
    // getAllOrders for why this pattern was chosen here over a full
    // pagination rework.
    const tickets = await Ticket.find(filter)
      .select("-messages")
      .populate("user", "name email")
      .sort({ lastMessageAt: -1 })
      .limit(2000);

    res.status(200).json({
      success: true,
      tickets,
    });
  } catch (error) {
    console.error("Get All Tickets Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET SINGLE TICKET (Customer who owns it, or Admin)
// ============================
export const getTicketById = async (req, res) => {
  try {
    const ticket = await Ticket.findById(req.params.id)
      .populate("user", "name email")
      // deliveryFeedback: the original answer and any correction, for a
      // ticket opened from delivery feedback. Only ever returned to the
      // ticket's owner (whose order it is) or a "tickets" admin, below.
      .populate("order", "totalPrice orderStatus createdAt deliveryFeedback");

    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: "Ticket not found",
      });
    }

    // See getOrderById in orderController.js for why role alone isn't
    // enough here — a staff account without the "tickets" permission
    // is already blocked from the ticket list and shouldn't be able to
    // view/act on an individual ticket by guessing its ID either.
    const isOwner = ticket.user._id.toString() === req.user._id.toString();
    const isAdmin = hasAdminPermission(req.user, "tickets");

    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: "Access denied. This is not your ticket.",
      });
    }

    res.status(200).json({
      success: true,
      ticket,
    });
  } catch (error) {
    console.error("Get Ticket Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// ADD MESSAGE (Customer who owns it, or Admin)
// ============================
export const addTicketMessage = async (req, res) => {
  try {
    const { message } = req.body;

    if (!message?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Message is required",
      });
    }

    const ticket = await Ticket.findById(req.params.id).populate(
      "user",
      "name email",
    );

    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: "Ticket not found",
      });
    }

    // See getOrderById in orderController.js for why role alone isn't
    // enough here — a staff account without the "tickets" permission
    // is already blocked from the ticket list and shouldn't be able to
    // view/act on an individual ticket by guessing its ID either.
    const isOwner = ticket.user._id.toString() === req.user._id.toString();
    const isAdmin = hasAdminPermission(req.user, "tickets");

    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: "Access denied. This is not your ticket.",
      });
    }

    const newMessage = {
      sender: isAdmin ? "admin" : "customer",
      senderName: req.user.name,
      message: message.trim(),
    };

    ticket.messages.push(newMessage);
    ticket.lastMessageAt = new Date();

    // A customer replying reopens a resolved/closed ticket; an admin
    // replying to a fresh ticket moves it into progress.
    if (isAdmin) {
      if (ticket.status === "Open") ticket.status = "In Progress";
      ticket.isSeenByAdmin = true;
    } else if (["Resolved", "Closed"].includes(ticket.status)) {
      ticket.status = "Open";
    }

    if (!isAdmin) ticket.isSeenByAdmin = false;

    await ticket.save();

    if (isAdmin) {
      notifyCustomer(ticket, ticket.user.email, newMessage).catch(() => {});
      notifyUser({
        userId: ticket.user._id || ticket.user,
        type: "ticket_reply",
        title: `New reply on your support ticket: ${ticket.subject}`,
        message: newMessage.message,
        link: `/tickets/${ticket._id}`,
      });
    } else {
      notifyAdmin(ticket, newMessage).catch(() => {});
    }

    res.status(200).json({
      success: true,
      ticket,
    });
  } catch (error) {
    console.error("Add Ticket Message Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// UPDATE STATUS (Admin)
// ============================
export const updateTicketStatus = async (req, res) => {
  try {
    const { status } = req.body;

    if (!["Open", "In Progress", "Resolved", "Closed"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid status",
      });
    }

    const ticket = await Ticket.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true },
    ).populate("user", "name email");

    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: "Ticket not found",
      });
    }

    // Mirrors addTicketMessage's admin-reply notification above — a
    // status change with no accompanying reply (bulk-resolving, or
    // closing after a call) previously left the customer with no way
    // to know their ticket had moved at all.
    const statusText = `Your support ticket status changed to "${status}"`;

    notifyUser({
      userId: ticket.user._id,
      type: "ticket_reply",
      title: statusText,
      message: `Ticket: ${ticket.subject}`,
      link: `/tickets/${ticket._id}`,
    });

    if (ticket.user.email) {
      sendEmail({
        meta: { type: "ticket_status", userId: ticket.user?._id ?? ticket.user },
        to: ticket.user.email,
        subject: statusText,
        html: `
          <p>Hi ${escapeHtml(ticket.user.name || "there")},</p>
          <p>${escapeHtml(statusText)} for "${escapeHtml(ticket.subject)}".</p>
          <p><a href="${process.env.CLIENT_URL}/tickets/${ticket._id}">View your ticket</a></p>
        `,
      }).catch((error) =>
        console.error("Update Ticket Status Email Error:", error),
      );
    }

    res.status(200).json({
      success: true,
      ticket,
    });
  } catch (error) {
    console.error("Update Ticket Status Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// MARK SEEN (Admin)
// ============================
export const markTicketSeen = async (req, res) => {
  try {
    const ticket = await Ticket.findByIdAndUpdate(
      req.params.id,
      { isSeenByAdmin: true },
      { new: true },
    );

    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: "Ticket not found",
      });
    }

    res.status(200).json({
      success: true,
      ticket,
    });
  } catch (error) {
    console.error("Mark Ticket Seen Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};
