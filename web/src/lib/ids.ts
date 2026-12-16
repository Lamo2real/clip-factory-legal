// The id shapes the app accepts from an address or a reply, in one place (the API checks the same shapes).

/** A job or clip id, as a pattern to build route matchers from. */
export const ID_PATTERN = "[A-Za-z0-9_-]{1,64}";
/** A whole job (or clip) id. */
export const JOB_ID_RE = new RegExp(`^${ID_PATTERN}$`);
/** A Content Rewards campaign id: a UUID (8-4-4-4-12 hex). */
export const CAMPAIGN_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
