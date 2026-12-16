import { useEffect, useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { toast } from "react-toastify";
import { FaArrowLeft } from "react-icons/fa";
import { loginUser } from "../services/authService";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import GoogleSignInButton from "../components/GoogleSignInButton";
import PasswordInput from "../components/PasswordInput";
import CompleteMobileModal from "../components/CompleteMobileModal";
import CheckoutLoginNotice from "../components/auth/CheckoutLoginNotice";
import Seo from "../components/Seo";
import { safeRedirect, isCheckoutRedirect } from "../utils/safeRedirect";
import { trackLogin } from "../utils/analytics";
import { isMobileStepPending, setMobileStepPending } from "../utils/authFlowFlags";

function Login() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Untrusted URL value: only the app's own customer pages are allowed, anything else -> "/".
  const rawRedirect = searchParams.get("redirect");
  const redirectTo = safeRedirect(rawRedirect);
  // Only the sanitized value decides this, never the raw URL parameter.
  const fromCheckout = isCheckoutRedirect(redirectTo);
  const { login, isLoggedIn } = useAuth();
  const { t, language } = useLanguage();

  // authFetchGuard.js redirects here with this flag the moment any
  // request comes back 401 for a stale token (expired, or the account
  // was blocked/deleted) — without this, that bounce to /login reads
  // as an unexplained, silent logout with no indication why.
  useEffect(() => {
    if (searchParams.get("expired") === "true") {
      toast.error(
        t(
          "Your session has expired. Please log in again.",
          "आपका सेशन समाप्त हो गया है। कृपया फिर से लॉगिन करें।",
        ),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [formData, setFormData] = useState({
    email: "",
    password: "",
  });

  const [loading, setLoading] = useState(false);
  const [showMobileModal, setShowMobileModal] = useState(false);

  // Logged in already when this page OPENED (a tab left on /login, a reload): send the customer on.
  // Captured once at first render on purpose: a Google sign-in on this page flips isLoggedIn too,
  // and reacting to that would skip the new account's mobile step. Never after ?expired=true
  // (the stored session just failed). If a new account's mobile step was left unfinished in this
  // tab (flag, not "no mobile on file"), re-open that step instead of redirecting.
  const [loggedInOnOpen] = useState(isLoggedIn);
  useEffect(() => {
    if (!loggedInOnOpen) return;
    if (searchParams.get("expired") === "true") return;

    if (isMobileStepPending()) {
      setShowMobileModal(true);
      return;
    }

    navigate(redirectTo, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleGoogleResult = (data) => {
    login(data.user, data.token);
    trackLogin("google");

    if (data.needsMobile) {
      setMobileStepPending(true);
      setShowMobileModal(true);
    } else {
      toast.success(t("Login Successful", "लॉगिन सफल हुआ"));
      navigate(redirectTo);
    }
  };

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    setLoading(true);

    try {
      const data = await loginUser({ ...formData, language });

      if (data.success) {
        login(data.user, data.token);
        trackLogin("email");

        toast.success(t("Login Successful", "लॉगिन सफल हुआ"));

        navigate(redirectTo);
      } else {
        toast.error(data.message);
      }
    } catch (error) {
      console.error(error);
      toast.error(t("Login Failed", "लॉगिन नहीं हो पाया"));
    }

    setLoading(false);
  };

  return (
    <div className="min-h-[70vh] flex items-center justify-center py-16 px-4">
      <Seo title="Login" noindex />
      <div className="w-full max-w-md">
        <h1 className="text-5xl font-bold text-center text-slate-900 mb-10">
          {t("Login", "लॉगिन")}
        </h1>

        {fromCheckout && <CheckoutLoginNotice />}

        <GoogleSignInButton onResult={handleGoogleResult} />

        <div className="flex items-center gap-4 my-6">
          <div className="flex-1 h-px bg-slate-200" />
          <span className="text-xs text-slate-400 uppercase">{t("or", "या")}</span>
          <div className="flex-1 h-px bg-slate-200" />
        </div>

        <form onSubmit={handleSubmit}>
          <input
            type="email"
            name="email"
            placeholder={t("Email", "ईमेल")}
            aria-label={t("Email", "ईमेल")}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={formData.email}
            onChange={handleChange}
            required
            className="w-full bg-slate-100 rounded-lg px-5 py-4 outline-none text-base md:text-sm text-slate-800 placeholder:text-slate-500 mb-4"
          />

          <PasswordInput
            name="password"
            placeholder={t("Password", "पासवर्ड")}
            aria-label={t("Password", "पासवर्ड")}
            autoComplete="current-password"
            value={formData.password}
            onChange={handleChange}
            required
            wrapperClassName="mb-4"
            className="w-full bg-slate-100 rounded-lg px-5 py-4 outline-none text-base md:text-sm text-slate-800 placeholder:text-slate-500"
          />

          <Link
            to="/forgot-password"
            className="text-sm text-slate-700 underline hover:text-amber-600 mb-8 block"
          >
            {t("Forgot password?", "पासवर्ड भूल गए?")}
          </Link>

          <div className="flex gap-4">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 bg-blue-900 hover:bg-blue-950 text-white font-semibold rounded-full py-3.5 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading ? t("Signing in...", "लॉगिन हो रहा है...") : t("Sign in", "साइन इन करें")}
            </button>

            <Link
              to={`/register?redirect=${encodeURIComponent(redirectTo)}`}
              className="flex-1 border-2 border-blue-900 text-blue-900 hover:bg-blue-50 font-semibold rounded-full py-3.5 text-center transition-colors"
            >
              {t("Create account", "खाता बनाएं")}
            </Link>
          </div>
        </form>

        {/* From checkout the natural way back is the cart; otherwise the store
            home in the shopper's language ("/" is the English home and would
            switch a Hindi shopper to English). */}
        <Link
          to={fromCheckout ? "/cart" : language === "hi" ? "/hi" : "/"}
          className="mt-10 flex items-center justify-center gap-2 text-sm text-slate-600 underline hover:text-amber-600"
        >
          <FaArrowLeft className="text-xs" />
          {fromCheckout
            ? t("Back to cart", "कार्ट पर वापस जाएं")
            : t("Return to Store", "स्टोर पर वापस जाएं")}
        </Link>
      </div>

      {showMobileModal && (
        <CompleteMobileModal
          onDone={() => {
            setShowMobileModal(false);
            // Brand-new Google account (see CompleteMobileModal): back to where they were
            // going (e.g. /checkout from the cart). With no redirect, their account page as
            // before, to confirm the profile is set up.
            navigate(safeRedirect(rawRedirect, "/account"));
          }}
        />
      )}
    </div>
  );
}

export default Login;
