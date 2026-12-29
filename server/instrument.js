import "dotenv/config";
import * as Sentry from "@sentry/node";
import {
  scrubSentryBreadcrumb,
  scrubSentryEvent,
  sentryDataCollection,
  sentryIntegrations,
} from "./config/sentryOptions.js";

// Must be imported before anything else in server.js (see Sentry's own
// docs) so it can instrument modules as they load. Silently no-ops if
// SENTRY_DSN isn't set — never configured in local dev or CI (only in
// Render's production env vars), so neither environment sends anything
// to Sentry or slows down for it.
Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.NODE_ENV || "development",
  // No customer data on error reports: see config/sentryOptions.js. Everything
  // else in the default set — crucially OnUncaughtException/
  // OnUnhandledRejection, the actual point of this setup — stays enabled.
  dataCollection: sentryDataCollection,
  integrations: sentryIntegrations,
  beforeBreadcrumb: scrubSentryBreadcrumb,
  beforeSend: scrubSentryEvent,
});
