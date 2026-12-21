// Privacy-related Sentry options, kept in their own dependency-free module so instrument.js and the
// tests use exactly the same values.
//
// Why: with Sentry v11's DEFAULT data collection, the incoming request BODY is attached to error events
// (dataCollection.httpBodies defaults to include "incomingRequest"). On this server that body can hold
// a visitor's name, mobile number, email and free text (contact / enquiry forms, which clients may fill
// with PAN, GSTIN or bank details), and login or registration data on other routes.
// Verified in the installed @sentry/core 11.8 source: the HTTP server integration only attaches a body
// when maxRequestBodySize is set or httpBodies includes "incomingRequest"; "an empty array ([])
// disables body collection" (types/datacollection.d.ts). instrument.js sets no maxRequestBodySize.

export const sentryDataCollection = Object.freeze({
  // No request or response bodies on events.
  httpBodies: [],
  // No bound query parameters / written payloads from database instrumentation.
  databaseQueryData: false,
});

// Second line of defence: even if a body were somehow attached, drop it before the event leaves the process.
export const scrubSentryEvent = (event) => {
  if (event && event.request) {
    delete event.request.data;
    delete event.request.cookies;
  }
  return event;
};
