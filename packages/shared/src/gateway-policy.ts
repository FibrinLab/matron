// What the connector gateway lets Matron reach on GitHub (spec section 9).

/** Rules match paths and not methods, so each was chosen by what its write methods could do. */
const REPO_PATHS = [
  "/commits",
  "/commits/*",
  "/actions/runs",
  "/issues",
  "/pulls",
  "/git/trees",
  "/git/trees/*",
  "/git/blobs",
  "/git/blobs/*",
  "/git/commits",
  "/git/refs",
];

/** `repo` is `owner/name`. */
export const allowedPaths = (repo: string): string[] => REPO_PATHS.map((path) => `/repos/${repo}${path}`);

/** `pathname` has no query string. */
export function isAllowedPath(repos: string[], pathname: string): boolean {
  return repos.flatMap(allowedPaths).some((rule) => (rule.endsWith("*") ? pathname.startsWith(rule.slice(0, -1)) && pathname.length > rule.length - 1 : pathname === rule));
}

/**
 * True only for the gateway's own refusal. Everything GitHub sends carries a
 * request ID, so a 403 with one means the request got through to GitHub.
 * Probe P3 confirmed the refusal against the real gateway.
 */
export const isGatewayRefusal = (response: Response): boolean =>
  response.status === 403 && !response.headers.has("x-github-request-id");
