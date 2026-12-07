import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

// Newsletter hardening (owner-approved design 2026-12-06). Before this,
// POST /api/newsletter/send passed the admin's HTML straight to every
// subscriber: no type or size check, no sanitizing. Now:
//   - subject: a string, trimmed, at most 150 characters, no line breaks;
//   - html: a string of at most 90,000 characters (the JSON body cap is
//     100 KB, so a bigger value never reaches the controller anyway);
//   - html is sanitized (sanitize-html) with the editor's own allowlist:
//     p br h2 h3 strong em u ol ul li a img; links http/https/mailto,
//     images http/https; only href/target/rel and src/alt survive;
//   - html that is empty after sanitizing is refused (400), nothing is sent;
//   - the per-subscriber unsubscribe footer is added AFTER sanitizing, so
//     nothing the admin typed can come back through the footer;
//   - who may send is unchanged: any admin with the "newsletter" permission.
// Plain text (non-breaking spaces, Hindi, & signs) is not rewritten.
// The mailer is mocked: no real email is ever sent.

const { sendEmail } = vi.hoisted(() => ({ sendEmail: vi.fn() }));
vi.mock("../config/mailer.js", () => ({ sendEmail }));

import "./setup.js";
import app from "../app.js";
import Role from "../models/Role.js";
import Subscriber from "../models/Subscriber.js";
import { createUser, signToken } from "./helpers.js";
import { createUnsubscribeToken } from "../utils/unsubscribeToken.js";

const SEND = "/api/newsletter/send";
let adminToken;

beforeEach(async () => {
  process.env.CLIENT_URL = "https://www.mittalcollections.com";
  sendEmail.mockReset().mockResolvedValue(undefined);
  adminToken = signToken(await createUser({ role: "admin", name: "Owner Admin" }));
});

const subscribe = (...emails) => Subscriber.insertMany(emails.map((email) => ({ email })));
const send = (body, token = adminToken) => {
  const req = request(app).post(SEND).send(body);
  return token ? req.set("Authorization", `Bearer ${token}`) : req;
};
const sentHtml = (index = 0) => sendEmail.mock.calls[index][0].html;
const allHtml = () => sendEmail.mock.calls.map(([mail]) => mail.html);

describe("newsletter send: who may send (unchanged)", () => {
  it("1. no login is refused", async () => {
    await subscribe("a@example.com");
    expect((await send({ subject: "S", html: "<p>Hi</p>" }, null)).status).toBe(401);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("2. a customer is refused", async () => {
    await subscribe("a@example.com");
    const customer = await createUser();
    expect((await send({ subject: "S", html: "<p>Hi</p>" }, signToken(customer))).status).toBe(403);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("3. staff without the newsletter permission are refused", async () => {
    await subscribe("a@example.com");
    const role = await Role.create({ name: "No Newsletter", permissions: ["orders"], writeAccess: [] });
    const staff = await createUser({ role: "admin", adminRole: role._id });
    expect((await send({ subject: "S", html: "<p>Hi</p>" }, signToken(staff))).status).toBe(403);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("4. staff WITH the newsletter permission can still send (permission not narrowed)", async () => {
    await subscribe("a@example.com");
    const role = await Role.create({ name: "Newsletter Staff", permissions: ["newsletter"], writeAccess: [] });
    const staff = await createUser({ role: "admin", adminRole: role._id });
    const res = await send({ subject: "S", html: "<p>Hi</p>" }, signToken(staff));
    expect(res.status).toBe(200);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("5. a Full Admin can send", async () => {
    await subscribe("a@example.com");
    expect((await send({ subject: "S", html: "<p>Hi</p>" })).status).toBe(200);
  });
});

describe("newsletter send: what is accepted", () => {
  beforeEach(() => subscribe("a@example.com"));

  it("6. subject and html are both required", async () => {
    for (const body of [{}, { subject: "S" }, { html: "<p>Hi</p>" }, { subject: "", html: "<p>Hi</p>" }, { subject: "S", html: "" }]) {
      expect((await send(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("7. a subject that is not a string is refused", async () => {
    for (const subject of [{ a: 1 }, ["S"], 42, true]) {
      expect((await send({ subject, html: "<p>Hi</p>" })).status, JSON.stringify(subject)).toBe(400);
    }
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("8. html that is not a string is refused", async () => {
    for (const html of [{ a: 1 }, ["<p>Hi</p>"], 42, true]) {
      expect((await send({ subject: "S", html })).status, JSON.stringify(html)).toBe(400);
    }
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("9. a subject over 150 characters is refused, exactly 150 is fine and is trimmed", async () => {
    expect((await send({ subject: "x".repeat(151), html: "<p>Hi</p>" })).status).toBe(400);
    expect(sendEmail).not.toHaveBeenCalled();

    const res = await send({ subject: `  ${"y".repeat(150)}  `, html: "<p>Hi</p>" });
    expect(res.status).toBe(200);
    expect(sendEmail.mock.calls[0][0].subject).toBe("y".repeat(150));
  });

  it("10. a subject with a line break is refused", async () => {
    for (const subject of ["Line one\nLine two", "Line one\r\nBcc: x@example.com", "A\rB"]) {
      expect((await send({ subject, html: "<p>Hi</p>" })).status, JSON.stringify(subject)).toBe(400);
    }
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("11. html over 90,000 characters is refused; exactly 90,000 is fine", async () => {
    const pad = (length) => `<p>${"a".repeat(length - 7)}</p>`;
    expect((await send({ subject: "S", html: pad(90001) })).status).toBe(400);
    expect(sendEmail).not.toHaveBeenCalled();
    expect((await send({ subject: "S", html: pad(90000) })).status).toBe(200);
  });

  it("12. html that is empty once sanitized is refused and nothing is sent", async () => {
    for (const html of ["<script>alert(1)</script>", "<p></p>", "   ", "<style>p{}</style><iframe src='https://x.example'></iframe>"]) {
      const res = await send({ subject: "S", html });
      expect(res.status, html).toBe(400);
    }
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("13. with no subscribers the answer is still 400 and nothing is sent", async () => {
    await Subscriber.deleteMany({});
    expect((await send({ subject: "S", html: "<p>Hi</p>" })).status).toBe(400);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe("newsletter send: the html that goes out is sanitized", () => {
  beforeEach(() => subscribe("a@example.com"));

  const sendAndRead = async (html) => {
    const res = await send({ subject: "S", html });
    expect(res.status, html).toBe(200);
    return sentHtml(0);
  };

  it("14. a script tag and its text are removed", async () => {
    const out = await sendAndRead("<p>Hello</p><script>alert('x')</script><p>World</p>");
    expect(out).not.toMatch(/<script|alert/i);
    expect(out).toContain("Hello");
    expect(out).toContain("World");
  });

  it("15. event-handler attributes are removed", async () => {
    const out = await sendAndRead(
      '<p onclick="steal()">Hi</p><img src="https://res.cloudinary.com/x.jpg" onerror="steal()" onload="steal()" alt="Pic">',
    );
    expect(out).not.toMatch(/\son\w+\s*=/i);
    expect(out).not.toContain("steal");
  });

  it("16. javascript: links are removed, however they are written", async () => {
    const out = await sendAndRead(
      [
        '<a href="javascript:steal()">one</a>',
        '<a href="JaVaScRiPt:steal()">two</a>',
        '<a href="  javascript:steal()">three</a>',
        '<a href="&#106;avascript:steal()">four</a>',
        '<a href="jav&#x09;ascript:steal()">five</a>',
        '<a href="vbscript:steal()">six</a>',
      ].join(""),
    );
    expect(out).not.toMatch(/javascript|vbscript|steal/i);
    for (const word of ["one", "two", "three", "four", "five", "six"]) expect(out).toContain(word);
  });

  it("17. images with data: or other non-http sources are removed", async () => {
    const out = await sendAndRead(
      '<img src="data:image/svg+xml;base64,PHN2Zz4=" alt="a"><img src="file:///etc/passwd" alt="b"><img src="//evil.example/p.gif" alt="c"><img src="https://res.cloudinary.com/ok.jpg" alt="ok">',
    );
    expect(out).not.toMatch(/data:|file:|evil\.example/i);
    expect(out).toContain("https://res.cloudinary.com/ok.jpg");
  });

  it("18. iframe, style, form, input, object, embed and svg are removed", async () => {
    const out = await sendAndRead(
      '<p>Keep</p><iframe src="https://x.example"></iframe><style>p{color:red}</style><form action="https://x.example"><input name="a"></form><object data="x"></object><embed src="x"><svg onload="steal()"></svg>',
    );
    expect(out).not.toMatch(/<(iframe|style|form|input|object|embed|svg)|x\.example|steal/i);
    expect(out).toContain("Keep");
  });

  it("19. inline style and class attributes the admin typed are removed", async () => {
    const out = await sendAndRead('<p style="color:red" class="ql-align-center" id="x">Text</p>');
    // The footer is a <p style="margin-top:32px..."> added after the admin's html,
    // so the admin's part is everything before that tag.
    const footerStart = out.indexOf('<p style="margin-top:32px');
    expect(footerStart).toBeGreaterThan(0);
    const body = out.slice(0, footerStart);
    expect(body).not.toMatch(/style=|class=|id=/i);
    expect(body).toContain("Text");
  });

  it("20. an unknown tag is dropped but its text is kept", async () => {
    const out = await sendAndRead("<div><section>Inside</section></div><center>Mid</center>");
    expect(out).not.toMatch(/<(div|section|center)/i);
    expect(out).toContain("Inside");
    expect(out).toContain("Mid");
  });
});

describe("newsletter send: what the editor produces is kept", () => {
  beforeEach(() => subscribe("a@example.com"));

  it("21. headings, bold, italic, underline, lists, links and images survive", async () => {
    const html =
      '<h2>Big</h2><h3>Smaller</h3><p><strong>Bold</strong> <em>Italic</em> <u>Under</u><br>Next line</p><ol><li>One</li></ol><ul><li>Two</li></ul>' +
      '<p><a href="https://example.com/x?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">Site</a> <a href="mailto:shop@example.com">Mail</a></p>' +
      '<p><img src="https://res.cloudinary.com/demo/x.jpg" alt="Pic"></p>';
    expect((await send({ subject: "S", html })).status).toBe(200);
    const out = sentHtml(0);
    for (const fragment of [
      "<h2>Big</h2>",
      "<h3>Smaller</h3>",
      "<strong>Bold</strong>",
      "<em>Italic</em>",
      "<u>Under</u>",
      "<ol><li>One</li></ol>",
      "<ul><li>Two</li></ul>",
      'href="https://example.com/x?a=1&amp;b=2"',
      'target="_blank"',
      'rel="noopener noreferrer"',
      'href="mailto:shop@example.com"',
      'src="https://res.cloudinary.com/demo/x.jpg"',
      'alt="Pic"',
    ]) {
      expect(out, fragment).toContain(fragment);
    }
  });

  it("22. the words themselves are not rewritten: non-breaking spaces, Hindi and & signs stay", async () => {
    const html = "<p>Big sale &amp; offers: नमस्ते दोस्तों – 50% off</p>";
    expect((await send({ subject: "S", html })).status).toBe(200);
    const out = sentHtml(0);
    expect(out).toContain("Big sale &amp; offers: नमस्ते दोस्तों – 50% off");
  });
});

describe("newsletter send: footer, subscribers and the old behaviour", () => {
  it("23. every subscriber gets one footer with their own working unsubscribe link", async () => {
    await subscribe("one@example.com", "two@example.com", "three@example.com");
    const res = await send({ subject: "S", html: "<p>Hi</p>" });

    expect(res.body).toMatchObject({ success: true, sent: 3, total: 3, failed: [] });
    for (const [mail] of sendEmail.mock.calls) {
      const matches = mail.html.match(/\/newsletter\/unsubscribe\?email=([^&"]+)&token=([^"]+)"/g) || [];
      expect(matches, mail.to).toHaveLength(1);
      expect(mail.html).toContain(`email=${encodeURIComponent(mail.to)}&token=${createUnsubscribeToken(mail.to)}`);
      expect(mail.html).toContain("You're receiving this because you subscribed to Mittal Collections updates.");
    }
  });

  it("24. each email is typed newsletter and addressed to one subscriber", async () => {
    await subscribe("one@example.com", "two@example.com");
    await send({ subject: "S", html: "<p>Hi</p>" });
    expect(sendEmail.mock.calls.map(([mail]) => mail.to).sort()).toEqual(["one@example.com", "two@example.com"]);
    expect(sendEmail.mock.calls.every(([mail]) => mail.meta?.type === "newsletter")).toBe(true);
  });

  it("25. nothing the admin typed can come back through the footer: the final email has only safe links and no handlers", async () => {
    await subscribe("one@example.com");
    const hostile =
      '<a href="javascript:steal()" onclick="steal()">x</a><img src="data:text/html,x" onerror="steal()"><script>steal()</script>' +
      '<a href="https://example.com/ok">ok</a>';
    expect((await send({ subject: "S", html: hostile })).status).toBe(200);
    const out = sentHtml(0);

    const urls = [...out.matchAll(/\b(?:href|src)="([^"]*)"/gi)].map((m) => m[1]);
    expect(urls.length).toBeGreaterThanOrEqual(2); // the safe link and the footer's unsubscribe link
    for (const url of urls) expect(/^(https?:\/\/|mailto:)/i.test(url), url).toBe(true);
    expect(out).not.toMatch(/\son\w+\s*=|<script|javascript:|steal/i);
    // the only style attributes left are the footer's own two
    expect(out.match(/style=/gi) || []).toHaveLength(2);
  });

  it("26. one subscriber's send failing does not stop the rest, and is reported", async () => {
    await subscribe("good@example.com", "bad@example.com", "fine@example.com");
    sendEmail.mockImplementation(async ({ to }) => {
      if (to === "bad@example.com") throw new Error("Brevo send failed (400): no");
    });

    const res = await send({ subject: "S", html: "<p>Hi</p>" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ sent: 2, total: 3, failed: ["bad@example.com"] });
    expect(sendEmail).toHaveBeenCalledTimes(3);
  });

  it("27. a second send while one is running is refused with 409", async () => {
    await subscribe("one@example.com");
    let release;
    sendEmail.mockImplementation(() => new Promise((resolve) => (release = resolve)));

    const first = send({ subject: "S", html: "<p>Hi</p>" }).then((res) => res);
    await vi.waitFor(() => expect(sendEmail).toHaveBeenCalledTimes(1), { timeout: 4000, interval: 25 });

    const second = await send({ subject: "S2", html: "<p>Again</p>" });
    expect(second.status).toBe(409);

    release();
    expect((await first).status).toBe(200);
    expect(allHtml()).toHaveLength(1);
  });
});
