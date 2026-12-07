import sanitizeHtml from "sanitize-html";

// Newsletter campaigns are written in the admin panel's Quill editor
// (client/src/pages/admin/AdminNewsletter.jsx: headings 2/3, bold, italic,
// underline, lists, link, image) and were emailed to every subscriber
// exactly as received. This keeps only what that toolbar can produce, so
// a stolen or misused admin/staff session cannot mail scripts, forms,
// tracking markup or script-scheme links to the whole list (owner-approved
// 2026-12-06). Same idea as sanitizeArticleContent.js, but with no
// text rewriting: the words are sent exactly as typed.
const ALLOWED_TAGS = ["p", "br", "h2", "h3", "strong", "em", "u", "ol", "ul", "li", "a", "img"];

const ALLOWED_ATTRIBUTES = {
  a: ["href", "target", "rel"],
  img: ["src", "alt"],
};

export const sanitizeNewsletterHtml = (html) =>
  sanitizeHtml(typeof html === "string" ? html : "", {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: ALLOWED_ATTRIBUTES,
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: { img: ["http", "https"] },
    allowProtocolRelative: false,
  });

// True when sanitized html still says something: some text, or an image.
// (sanitized html only holds the allowed tags above, so looking for an
// <img> in it is safe.)
export const hasNewsletterContent = (sanitizedHtml) => {
  if (/<img\b/i.test(sanitizedHtml)) return true;
  const text = sanitizeHtml(sanitizedHtml, { allowedTags: [], allowedAttributes: {} });
  return text.replace(/[\s\u00A0]/g, "").length > 0;
};
