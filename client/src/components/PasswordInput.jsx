import { useState } from "react";
import { FaEye, FaEyeSlash } from "react-icons/fa";

import { useLanguage } from "../context/LanguageContext";

// A password field with a show/hide button (Login/Register/Reset audit,
// 2026-12-04, LR-08). Each instance keeps its own state, so Register's two
// fields toggle independently. The button is type="button": it never submits
// the form, and the typed value is kept when the field flips between
// password and text.
// className styles the <input> (no margin); wrapperClassName carries the
// spacing, so the button stays centred on the input.
function PasswordInput({ className = "", wrapperClassName = "", ...inputProps }) {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(false);

  return (
    <div className={`relative ${wrapperClassName}`}>
      <input
        {...inputProps}
        type={visible ? "text" : "password"}
        className={`${className} pr-14`}
      />

      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={
          visible
            ? t("Hide password", "पासवर्ड छिपाएं")
            : t("Show password", "पासवर्ड दिखाएं")
        }
        aria-pressed={visible}
        className="absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center text-slate-500 hover:text-slate-800"
      >
        {visible ? <FaEyeSlash /> : <FaEye />}
      </button>
    </div>
  );
}

export default PasswordInput;
