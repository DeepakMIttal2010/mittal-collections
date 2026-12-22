import { PROFILE } from "./content";

const ICON_PROPS = {
  width: 22,
  height: 22,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
};

const MailIcon = () => (
  <svg {...ICON_PROPS}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m3 7 9 6 9-6" />
  </svg>
);
const PhoneIcon = () => (
  <svg {...ICON_PROPS}>
    <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />
  </svg>
);
const ChatIcon = () => (
  <svg {...ICON_PROPS}>
    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12Z" />
  </svg>
);
const PinIcon = () => (
  <svg {...ICON_PROPS}>
    <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </svg>
);

const ITEMS = [
  { label: "Email", value: PROFILE.email, href: `mailto:${PROFILE.email}`, Icon: MailIcon },
  { label: "Phone", value: PROFILE.phoneDisplay, href: `tel:+${PROFILE.phone}`, Icon: PhoneIcon },
  {
    label: "WhatsApp",
    value: PROFILE.phoneDisplay,
    href: `https://wa.me/${PROFILE.phone}`,
    Icon: ChatIcon,
    external: true,
  },
  { label: "Location", value: PROFILE.city, Icon: PinIcon },
];

// Plain contact details only: no enquiry form, booking or service pitch.
// `tone="dark"` is for use on the navy band. `columns={1}` is a single-column list (homepage card).
function CsContactCards({ tone = "light", columns = 2 }) {
  const dark = tone === "dark";
  return (
    <ul className={`grid ${columns === 1 ? "grid-cols-1" : "gap-4 sm:grid-cols-2"}`}>
      {ITEMS.map(({ label, value, href, Icon, external }) => {
        const body = (
          <>
            <span
              className={`grid place-items-center shrink-0 w-11 h-11 rounded-full ${
                dark ? "bg-white/10 text-[var(--cs-gold-soft)]" : "bg-[var(--cs-navy)] text-[var(--cs-gold-soft)]"
              }`}
            >
              <Icon />
            </span>
            <span className="min-w-0">
              <span className={`cs-eyebrow block ${dark ? "text-[var(--cs-gold-soft)]" : "text-[var(--cs-muted)]"}`}>
                {label}
              </span>
              <span className={`block break-words font-medium ${dark ? "text-white" : "text-[var(--cs-navy)]"}`}>
                {value}
              </span>
            </span>
          </>
        );
        const box = dark
          ? "flex items-center gap-4 rounded-xl border border-white/15 bg-white/5 p-4 transition-colors"
          : "cs-card flex items-center gap-4 p-4";
        return (
          <li key={label}>
            {href ? (
              <a
                href={href}
                {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                className={`${box} ${dark ? "hover:bg-white/10" : ""}`}
              >
                {body}
              </a>
            ) : (
              <div className={box}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default CsContactCards;
