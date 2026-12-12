// "Share on WhatsApp" for the Snake game (pure, no React). A plain wa.me share link: no phone number (the player
// picks who receives it), no score, no coupon or price, no tracking parameters, nothing personal. The message is an
// invitation plus the game link in the player's language.

export const sharePath = (isHindi) => (isHindi ? "/hi/play" : "/play");

export function shareMessage(isHindi, siteUrl) {
  const link = `${String(siteUrl).replace(/\/+$/, "")}${sharePath(isHindi)}`;
  return isHindi
    ? `मैं मित्तल कलेक्शंस का स्नेक गेम खेल रहा हूँ। आप भी खेलकर देखिए और अपना हाई स्कोर बनाइए! ${link}`
    : `I'm playing the Snake Game on Mittal Collections. Try it and see how high you can score! ${link}`;
}

export const buildShareUrl = (isHindi, siteUrl) => `https://wa.me/?text=${encodeURIComponent(shareMessage(isHindi, siteUrl))}`;
