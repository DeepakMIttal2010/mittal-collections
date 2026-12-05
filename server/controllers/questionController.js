import mongoose from "mongoose";
import Question from "../models/Question.js";
import Product from "../models/Product.js";
import SiteSettings from "../models/SiteSettings.js";
import { sendEmail } from "../config/mailer.js";
import { notifyUser } from "../utils/notify.js";
import { escapeHtml } from "../utils/escapeHtml.js";
import { istDayStart, reserveNotificationSlot } from "../utils/notificationBudget.js";

export const QUESTION_MIN_LENGTH = 5;
export const QUESTION_MAX_LENGTH = 1000;
export const QUESTIONS_PER_ACCOUNT_PER_DAY = 10;
export const QUESTION_ADMIN_EMAILS_PER_DAY = 20;
const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;

// Unlike Tickets, submitting a question previously only ever produced
// an in-app admin notification (the unseen-questions poll) — an admin
// not actively watching the dashboard had no way to learn a customer
// was waiting on an answer. Mirrors ticketController.js's notifyAdmin.
//
// At most QUESTION_ADMIN_EMAILS_PER_DAY of these are attempted per IST day
// (admin audit QS-01): every email goes through the same Brevo sender as
// OTP and order mail, so a burst of questions must not be able to spend
// that quota. The slot is reserved before sending and not returned if the
// send fails. Past the budget the question is still saved and still shows
// in the admin panel's unseen-questions count — only the email is skipped.
// This caps question emails only; other email routes are unaffected.
const notifyAdmin = async (question, productName) => {
  try {
    const settings = await SiteSettings.findOne();

    if (!settings?.email) return;

    const hasSlot = await reserveNotificationSlot(
      "question-admin-email",
      QUESTION_ADMIN_EMAILS_PER_DAY,
    );
    if (!hasSlot) {
      console.warn(
        `[questions] daily admin email budget (${QUESTION_ADMIN_EMAILS_PER_DAY}) spent; question ${question._id} is in the admin panel only`,
      );
      return;
    }

    await sendEmail({
      meta: { type: "admin_question_new" },
      to: settings.email,
      subject: `New product question: ${productName}`,
      html: `
        <p>A customer asked a question about <strong>${escapeHtml(productName)}</strong>:</p>
        <p>${escapeHtml(question.question)}</p>
        <p><a href="${process.env.CLIENT_URL}/admin/questions">View in admin panel</a></p>
      `,
    });
  } catch (error) {
    console.error("Notify Admin (Question) Error:", error);
  }
};

// ============================
// GET PUBLISHED Q&A FOR A PRODUCT (Public)
// ============================
export const getProductQuestions = async (req, res) => {
  try {
    // Hard ceiling, not real pagination — this collection has no cap
    // today, and a heavily-asked product could otherwise return an
    // unbounded array on a public, unauthenticated route.
    const questions = await Question.find({
      product: req.params.productId,
      isPublished: true,
    })
      .populate("user", "name")
      .sort({ createdAt: -1 })
      .limit(500);

    res.status(200).json({
      success: true,
      questions,
    });
  } catch (error) {
    console.error("Get Product Questions Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// SUBMIT QUESTION (Logged-in user)
// ============================
export const submitQuestion = async (req, res) => {
  try {
    const { productId, question } = req.body;

    // productId comes straight from the request body (unlike a route
    // param, which Express always parses as a plain string) — an
    // object payload like {"$gt": ""} here would otherwise flow into
    // the Product.findById query below as a raw Mongo query operator
    // instead of a literal id, the same NoSQL-injection path CodeQL
    // already flagged once in posController.js/returnController.js/
    // reviewController.js.
    //
    // The question itself must be a plain string too (admin audit QS-02):
    // a number used to be silently stored as text, and an object/array
    // reached Question.create and surfaced as a 500.
    if (
      typeof productId !== "string" ||
      !mongoose.Types.ObjectId.isValid(productId) ||
      typeof question !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Product and question are required",
      });
    }

    const text = question.trim();
    if (text.length < QUESTION_MIN_LENGTH || text.length > QUESTION_MAX_LENGTH) {
      return res.status(400).json({
        success: false,
        message: `Please write your question in ${QUESTION_MIN_LENGTH} to ${QUESTION_MAX_LENGTH} characters.`,
      });
    }

    // Only a product a customer can actually see online can be asked about.
    const product = await Product.findOne({
      _id: productId,
      isActive: true,
      visibility: { $ne: "offline" },
    }).select("name");
    if (!product) {
      return res.status(404).json({
        success: false,
        message: "This product is not available.",
      });
    }

    // Per account per IST day, counted in the DB so a restart can't reset
    // it (the in-memory limiters on the route are the fast first line).
    // Two simultaneous requests at the 10th question could both pass this
    // read; the route's 3-per-10-minutes account limiter bounds that.
    const now = new Date();
    const todaysCount = await Question.countDocuments({
      user: req.user._id,
      createdAt: { $gte: istDayStart(now) },
    });
    if (todaysCount >= QUESTIONS_PER_ACCOUNT_PER_DAY) {
      return res.status(429).json({
        success: false,
        message: "You've reached today's limit for questions. Please try again tomorrow.",
      });
    }

    const duplicate = await Question.exists({
      user: req.user._id,
      product: product._id,
      question: text,
      createdAt: { $gte: new Date(now.getTime() - DUPLICATE_WINDOW_MS) },
    });
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "You've already asked this question. We'll answer it soon.",
      });
    }

    const newQuestion = await Question.create({
      product: product._id,
      user: req.user._id,
      question: text,
    });

    notifyAdmin(newQuestion, product.name || "a product").catch(() => {});

    res.status(201).json({
      success: true,
      message: "Thanks! We'll answer your question soon.",
      question: newQuestion,
    });
  } catch (error) {
    console.error("Submit Question Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET ALL QUESTIONS (Admin)
// ============================
export const getAllQuestionsAdmin = async (req, res) => {
  try {
    const sortOrder = req.query.sortOrder === "asc" ? 1 : -1;

    // Same hard ceiling as getProductQuestions above, not real pagination.
    const questions = await Question.find()
      .populate("user", "name email")
      .populate("product", "name image")
      .sort({ createdAt: sortOrder })
      .limit(1000);

    res.status(200).json({
      success: true,
      questions,
    });
  } catch (error) {
    console.error("Get All Questions Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// ANSWER QUESTION (Admin)
// ============================
export const answerQuestion = async (req, res) => {
  try {
    const { answer, isPublished } = req.body;

    if (answer !== undefined && typeof answer !== "string") {
      return res.status(400).json({
        success: false,
        message: "Answer must be text",
      });
    }

    const question = await Question.findById(req.params.id)
      .populate("product", "name nameHi")
      .populate("user", "name email");

    if (!question) {
      return res.status(404).json({
        success: false,
        message: "Question not found",
      });
    }

    // submitQuestion's own response tells the customer "we'll answer your
    // question soon" — this is the one moment that promise is actually
    // kept, so it's the moment to tell them, not every save (e.g. an
    // admin later just toggling isPublished shouldn't re-notify).
    const isNewAnswer = answer !== undefined && answer.trim() !== "" && !question.answer;

    if (answer !== undefined) question.answer = answer;

    // When the caller explicitly sends isPublished, that bypassed the
    // safe `Boolean(answer)` fallback entirely with no check that
    // question.answer (the field actually shown on the public product
    // page) is non-empty — today's admin UI happens to disable its
    // "Publish" button until answerText is non-blank, but the endpoint
    // itself had zero validation, so a direct API call (or any future
    // client) could publish a blank answer box (deep bug sweep,
    // 2026-10-19).
    if (isPublished === true && !String(question.answer || "").trim()) {
      return res.status(400).json({
        success: false,
        message: "Cannot publish a question with a blank answer",
      });
    }

    question.isPublished =
      isPublished === undefined ? Boolean(answer) : isPublished;

    await question.save();

    if (isNewAnswer) {
      const title = "Your question was answered";
      const productName = question.product?.name || "a product";

      notifyUser({
        userId: question.user._id,
        type: "question_answered",
        title,
        message: `We answered your question about ${productName}.`,
        link: `/product/${question.product?._id || ""}`,
      });

      // Mirrors ticketController.js's addTicketMessage/updateTicketStatus
      // reply emails — questions previously only got an in-app alert,
      // easy to miss if the customer isn't actively browsing the site.
      if (question.user.email) {
        sendEmail({
          meta: { type: "question_answer", userId: question.user?._id ?? question.user },
          to: question.user.email,
          subject: title,
          html: `
            <p>Hi ${escapeHtml(question.user.name || "there")},</p>
            <p>We answered your question about <strong>${escapeHtml(productName)}</strong>:</p>
            <p>${escapeHtml(question.answer)}</p>
            <p><a href="${process.env.CLIENT_URL}/product/${question.product?._id || ""}">View on the product page</a></p>
          `,
        }).catch((error) =>
          console.error("Answer Question Email Error:", error),
        );
      }
    }

    res.status(200).json({
      success: true,
      message: "Question updated",
      question,
    });
  } catch (error) {
    console.error("Answer Question Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// MARK QUESTION SEEN (Admin)
// ============================
export const markQuestionSeen = async (req, res) => {
  try {
    const question = await Question.findByIdAndUpdate(
      req.params.id,
      { isSeenByAdmin: true },
      { new: true },
    );

    if (!question) {
      return res.status(404).json({
        success: false,
        message: "Question not found",
      });
    }

    res.status(200).json({
      success: true,
      question,
    });
  } catch (error) {
    console.error("Mark Question Seen Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// DELETE QUESTION (Admin)
// ============================
export const deleteQuestion = async (req, res) => {
  try {
    const question = await Question.findByIdAndDelete(req.params.id);

    if (!question) {
      return res.status(404).json({
        success: false,
        message: "Question not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Question deleted",
    });
  } catch (error) {
    console.error("Delete Question Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};
