// Shared by the scheduled jobs (called with the cron secret).
//
// Fails safe: a dry-run flag in any spelling (dryRun, dryrun, dry_run,
// dryRun[]) with any value except "0"/"false" — even a repeated param,
// which arrives as an array — means dry run, in the query or the body. A
// mistyped flag must never turn a preview into real emails or deletions.
export const isDryRunRequest = (req) => {
  const sources = [req.query || {}, req.body && typeof req.body === "object" ? req.body : {}];

  return sources.some((source) =>
    Object.entries(source).some(([key, value]) => {
      if (!/^dry[_-]?run(\[\])?$/i.test(key)) return false;
      return !(value === "0" || value === "false" || value === false || value === 0);
    }),
  );
};
