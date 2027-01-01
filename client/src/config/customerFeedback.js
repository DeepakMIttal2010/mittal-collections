// The short customer feedback form (/review, /hi/review) and its privacy
// notice. No imports, so node --test and the server tests can load it.
//
// Wording approved by the owner on 2027-01-01; no legal adviser has reviewed it
// yet. While the version below is not a final one such as "2027-01-v1", or any
// "[...]" gap is left in the notice, neither the form nor the notice is shown
// to anybody, whatever the server says. This file is public on GitHub: write a
// detail here only once it is confirmed.
//
// The version belongs to the texts in this file. Change it with every change
// to them, together with CONSENT_VERSION in
// server/utils/customerReviewConsent.js (a test compares the two).
export const FEEDBACK_WORDING_VERSION = "2027-01-v2";

// Any square bracket counts as a gap, so a slightly different marker cannot slip through.
export const noticeIsComplete = (notice = NOTICE) =>
  Object.values(notice).every((n) =>
    [n.intro, ...n.sections.flatMap((s) => [s.title, s.text || "", ...(s.points || [])])].every((text) => !/[[\]]/.test(text)),
  );

export const wordingIsFinal = (version = FEEDBACK_WORDING_VERSION, notice = NOTICE) =>
  /^\d{4}-\d{2}-v\d+$/.test(version) && noticeIsComplete(notice);

export const FEEDBACK_MAX = { content: 2000, name: 100, location: 60, mobile: 16 };

// One simple choice for the customer; type and topics are what the server stores.
export const FEEDBACK_ABOUT = [
  { key: "bedsheet", en: "Bedsheet", hi: "बेडशीट", type: "product", topics: ["bedsheets"] },
  { key: "comforter", en: "Comforter / Blanket", hi: "कम्फर्टर / कंबल", type: "product", topics: ["comforters", "blankets-quilts"] },
  { key: "other", en: "Curtains / Other", hi: "पर्दे / अन्य", type: "product", topics: ["curtains", "other"] },
  { key: "website", en: "Website / Shopping experience", hi: "वेबसाइट / खरीदारी का अनुभव", type: "website", topics: [] },
];

export const cleanMobile = (raw) =>
  raw.replace(/[\s-]/g, "").replace(/^\+91/, "").replace(/^0(?=\d{10}$)/, "");

/** Names of the fields that need attention, in page order. */
export const findProblems = (v) => {
  const problems = [];
  if (!FEEDBACK_ABOUT.some((a) => a.key === v.about)) problems.push("about");
  if (!(v.rating >= 1 && v.rating <= 5)) problems.push("rating");
  if (!v.content.trim()) problems.push("content");
  // Digits in any script: a city has none, a phone number or address does.
  if (/\p{Nd}/u.test(v.location)) problems.push("location");
  if (v.mobile.trim() && !/^[6-9]\d{9}$/.test(cleanMobile(v.mobile))) problems.push("mobile");
  if (!v.agree) problems.push("agree");
  return problems;
};

/** What is sent to POST /api/customer-reviews. */
export const buildFeedback = (v, { requestId, language, website = "" }) => {
  const { type, topics } = FEEDBACK_ABOUT.find((a) => a.key === v.about);
  const mobile = v.mobile.trim();
  return {
    requestId,
    website,
    type,
    topics,
    rating: v.rating,
    content: v.content,
    name: v.name,
    location: v.location,
    mobile,
    // A number is only asked for, and only kept, to reply.
    wantsReply: Boolean(mobile),
    detailsConsent: v.agree,
    consentVersion: FEEDBACK_WORDING_VERSION,
    // Only the customer's own tick in the second, optional box.
    publishConsent: v.publish === true,
    language,
  };
};

// Needed to send anything.
export const FEEDBACK_CONSENT = {
  en: "I am 18 or older. I agree that Mittal Collections may keep my feedback, and any name, location or mobile number I give, and use them to improve, to reply to me and to stop spam.",
  hi: "मेरी उम्र 18 साल या उससे ज़्यादा है। मैं सहमत हूँ कि Mittal Collections मेरा फ़ीडबैक, और मेरा दिया हुआ नाम, लोकेशन या मोबाइल नंबर, रख सकता है और सुधार करने, मुझे जवाब देने और स्पैम रोकने के लिए इनका इस्तेमाल कर सकता है।",
};

// Separate and optional. Without it the feedback stays private (the server refuses to approve it).
export const FEEDBACK_PUBLISH_CONSENT = {
  en: "Optional: I agree that my review, star rating, name and location may be shown in the Customer Reviews section of the Mittal Collections website after admin approval. My mobile number will not be shown. I can ask for my review to be removed at any time.",
  hi: "वैकल्पिक: मैं सहमत हूँ कि एडमिन की मंज़ूरी के बाद मेरी समीक्षा, स्टार रेटिंग, नाम और लोकेशन Mittal Collections की वेबसाइट के Customer Reviews सेक्शन में दिखाई जा सकती है। मेरा मोबाइल नंबर नहीं दिखाया जाएगा। मेरी समीक्षा हटाने का अनुरोध कभी भी किया जा सकता है।",
};

export const FEEDBACK_INTRO = {
  en: "Good or bad, your honest feedback helps us improve. Your feedback is not published automatically. If you give your consent and our admin approves it, your review, name and location may be displayed in the Customer Reviews section of our website. Your mobile number will never be published.",
  hi: "अच्छा हो या बुरा, आपका ईमानदार फ़ीडबैक हमें बेहतर बनाने में मदद करता है। आपका फ़ीडबैक अपने-आप वेबसाइट पर प्रकाशित नहीं होता। आपकी सहमति और एडमिन की मंज़ूरी मिलने पर आपकी समीक्षा, नाम और लोकेशन हमारी वेबसाइट के Customer Reviews सेक्शन में दिखाई जा सकती है। आपका मोबाइल नंबर कभी प्रकाशित नहीं किया जाएगा।",
};

export const NOTICE_TITLE = { en: "Review Privacy Notice", hi: "रिव्यू गोपनीयता सूचना" };

// The periods must match RETENTION in server/utils/customerReviewConfig.js.
export const NOTICE = {
  en: {
    intro:
      "This notice is about the feedback form at mittalcollections.com/review. The form is run by Mittal Collections (sole proprietor: Geetika Mittal), Sector 3, Vasundhara, Ghaziabad, Uttar Pradesh 201012.",
    sections: [
      {
        title: "What we collect",
        points: [
          "Your feedback: what it is about, your star rating, your words and your language",
          "Your name and location (city), if you give them",
          "Your mobile number, if you give it so that we can reply",
          "When you agreed to this notice, and which version of it",
          "Whether you agreed that we may publish your review, when, and to which version",
          "A coded form of your network (IP) address, to stop spam. We do not store the address itself with your feedback.",
        ],
      },
      {
        title: "Why we use it",
        text: "To read and act on your feedback, to reply if you gave a number, and to stop spam. We do not send you marketing messages because of it. We do not publish your feedback automatically. Only if you separately agree, and our admin approves it, may we show your review, star rating, name and location in the Customer Reviews section of our website. We never publish your mobile number.",
      },
      {
        title: "Who can see it",
        text: "Our authorised staff, and the service providers we use: Render (our server, which receives your feedback), MongoDB Atlas (our database, which stores it) and GitHub (where backups are created and then stored encrypted). We also keep encrypted backup copies on an authorised laptop, for recovery; only authorised staff can open them. Vercel shows you this page, but your feedback goes straight to our server. Sentry tells us about technical errors and is set up not to receive what you write in the form. If you email us, Zoho Mail handles that email. We do not sell your information. Google Analytics and Meta Pixel are not used on this form. We may share information when the law requires it. A published review can be seen by anyone who visits our website.",
      },
      {
        title: "How long we keep it",
        points: [
          "Your feedback, name, location and mobile number: up to 12 months from the day you send it",
          "A published review, with its name and location: until you ask us to remove it or we take it down. Your mobile number is still deleted within 12 months",
          "Feedback we reject or delete ourselves: up to 90 days from that day",
          "Feedback you ask us to remove: deleted from our active database within 30 days of your request",
          "The coded network address: less than one day",
          "Encrypted backups on GitHub are kept for up to 90 days, so a copy may remain that long after we delete it from our database",
          "Encrypted backups on our laptop are not deleted automatically. We securely delete each one ourselves within 90 days of making it",
        ],
      },
      {
        title: "Your choices",
        text: "You can ask us to show you your feedback or remove it. We do not edit feedback; to correct it, ask us to remove it and send a new one. You can withdraw your agreement to publication at any time: we will then take your review off our website and delete it. Email info@mittalcollections.com with the subject \"Privacy Request\" and your feedback number. If you gave a mobile number, mention it, so that we can check the feedback is yours.",
      },
      {
        title: "Questions or complaints",
        text: "Grievance Officer: Geetika Mittal. Email: info@mittalcollections.com. Phone: +91-9971678662. We acknowledge complaints within 48 hours and aim to resolve them within one month.",
      },
    ],
  },
  hi: {
    intro:
      "यह सूचना mittalcollections.com/review के फ़ीडबैक फ़ॉर्म के बारे में है। यह फ़ॉर्म Mittal Collections (प्रोप्राइटर: गीतिका मित्तल), सेक्टर 3, वसुंधरा, गाज़ियाबाद, उत्तर प्रदेश 201012 चलाता है।",
    sections: [
      {
        title: "हम क्या जानकारी लेते हैं",
        points: [
          "आपका फ़ीडबैक: वह किस बारे में है, स्टार रेटिंग, आपकी लिखी बात और आपकी भाषा",
          "आपका नाम और लोकेशन (शहर), अगर आप दें",
          "आपका मोबाइल नंबर, अगर आप जवाब पाने के लिए दें",
          "आपने इस सूचना पर कब सहमति दी और इसके किस संस्करण पर",
          "आपने अपनी समीक्षा प्रकाशित करने की सहमति दी या नहीं, कब और किस संस्करण पर",
          "स्पैम रोकने के लिए आपके नेटवर्क (IP) पते का कोड किया हुआ रूप। असली पता हम आपके फ़ीडबैक के साथ नहीं रखते।",
        ],
      },
      {
        title: "हम इसका इस्तेमाल क्यों करते हैं",
        text: "आपका फ़ीडबैक पढ़ने और उस पर काम करने, नंबर देने पर आपको जवाब देने, और स्पैम रोकने के लिए। हम इसके आधार पर आपको मार्केटिंग संदेश नहीं भेजते। हम आपका फ़ीडबैक अपने-आप प्रकाशित नहीं करते। केवल आपकी अलग सहमति और एडमिन की मंज़ूरी मिलने पर हम आपकी समीक्षा, स्टार रेटिंग, नाम और लोकेशन अपनी वेबसाइट के Customer Reviews सेक्शन में दिखा सकते हैं। हम आपका मोबाइल नंबर कभी प्रकाशित नहीं करते।",
      },
      {
        title: "इसे कौन देख सकता है",
        text: "हमारा अधिकृत स्टाफ़, और ये सेवाएँ: Render (हमारा सर्वर, जिस पर आपका फ़ीडबैक आता है), MongoDB Atlas (हमारा डेटाबेस, जहाँ वह रखा जाता है) और GitHub (जहाँ बैकअप बनाए जाते हैं और फिर एन्क्रिप्ट करके रखे जाते हैं)। डेटा वापस पाने के लिए हम एक अधिकृत लैपटॉप पर भी बैकअप की एन्क्रिप्टेड कॉपियाँ रखते हैं; इन्हें केवल अधिकृत स्टाफ़ खोल सकता है। Vercel आपको यह पेज दिखाता है, पर आपका फ़ीडबैक सीधे हमारे सर्वर पर जाता है। Sentry हमें तकनीकी गड़बड़ियों की जानकारी देता है और इस तरह सेट है कि फ़ॉर्म में लिखी बातें उसे न मिलें। अगर आप हमें ईमेल करते हैं, तो वह ईमेल Zoho Mail के ज़रिए आता है। हम आपकी जानकारी बेचते नहीं हैं। इस फ़ॉर्म पर Google Analytics और Meta Pixel का इस्तेमाल नहीं होता। कानून के अनुसार ज़रूरी होने पर हम जानकारी साझा कर सकते हैं। प्रकाशित समीक्षा हमारी वेबसाइट पर आने वाला कोई भी व्यक्ति देख सकता है।",
      },
      {
        title: "हम इसे कितने समय तक रखते हैं",
        points: [
          "आपका फ़ीडबैक, नाम, लोकेशन और मोबाइल नंबर: भेजने के दिन से अधिकतम 12 महीने",
          "प्रकाशित समीक्षा, उसके नाम और लोकेशन के साथ: जब तक आप उसे हटाने को न कहें या हम उसे न हटाएँ। आपका मोबाइल नंबर फिर भी 12 महीने के अंदर हटा दिया जाता है",
          "जो फ़ीडबैक हम खुद अस्वीकार करें या हटाएँ: उस दिन से अधिकतम 90 दिन",
          "जो फ़ीडबैक आप हटाने को कहें: आपके अनुरोध के 30 दिन के अंदर हमारे सक्रिय डेटाबेस से हटा दिया जाएगा",
          "नेटवर्क पते का कोड किया हुआ रूप: एक दिन से कम",
          "GitHub पर एन्क्रिप्टेड बैकअप अधिकतम 90 दिन रखे जाते हैं, इसलिए हमारे डेटाबेस से हटाने के बाद भी कॉपी इतने समय तक रह सकती है",
          "हमारे लैपटॉप पर रखा एन्क्रिप्टेड बैकअप अपने-आप नहीं हटता। हर बैकअप को बनने के 90 दिन के अंदर हम खुद सुरक्षित रूप से हटाते हैं",
        ],
      },
      {
        title: "आपके विकल्प",
        text: "आप हमसे अपना फ़ीडबैक दिखाने या हटाने को कह सकते हैं। हम फ़ीडबैक में बदलाव नहीं करते; सुधार के लिए उसे हटाने को कहें और नया भेजें। आप प्रकाशन की सहमति कभी भी वापस ले सकते हैं: तब हम आपकी समीक्षा वेबसाइट से हटाकर डिलीट कर देंगे। अपने फ़ीडबैक नंबर के साथ info@mittalcollections.com पर \"Privacy Request\" विषय से ईमेल करें। अगर आपने मोबाइल नंबर दिया था, तो उसे भी लिखें, ताकि हम जाँच सकें कि फ़ीडबैक आपका है।",
      },
      {
        title: "सवाल या शिकायत",
        text: "शिकायत अधिकारी: गीतिका मित्तल। ईमेल: info@mittalcollections.com। फ़ोन: +91-9971678662। हम 48 घंटे में शिकायत मिलने की सूचना देते हैं और एक महीने के अंदर उसे सुलझाने की कोशिश करते हैं।",
      },
    ],
  },
};
