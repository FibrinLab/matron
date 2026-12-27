// Looks at a repo before it's admitted, and says what would stop Matron from treating it.
import { unfitForTheatre } from "../../matron/src/eligibility.ts";

export interface Inspection {
  repo: string;
  /** The repo can't go on the ward at all. */
  refused: string | null;
  defaultBranch: string;
  ciWorkflow: string;
  /** She'll watch and score it, but some of the ward won't work. */
  warnings: string[];
}

type Json = any;
const DEFAULT_WORKFLOW = ".github/workflows/ci.yml";

/** `token` is optional. Public repos can be read without one, up to 60 requests an hour. */
export async function inspectRepo(repo: string, token?: string, request: typeof fetch = fetch): Promise<Inspection> {
  const result: Inspection = { repo, refused: null, defaultBranch: "main", ciWorkflow: DEFAULT_WORKFLOW, warnings: [] };
  const get = async (path: string): Promise<Json | null> => {
    const response = await request(`https://api.github.com/repos/${repo}${path}`, {
      headers: { accept: "application/vnd.github+json", "user-agent": "matron-ward", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status === 404) return null;
    if (response.status === 401) throw new Error("GitHub doesn't accept your GITHUB_TOKEN. Unset it to look without one.");
    if (response.status === 403 || response.status === 429) throw new Error("GitHub is limiting requests from here. Set GITHUB_TOKEN, or try again in an hour.");
    if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${repo}`);
    return response.json();
  };

  const found = await get("");
  if (!found) return { ...result, refused: "it doesn't exist, or it's private. This version only looks after public repos." };
  if (found.private) return { ...result, refused: "it's private. This version only looks after public repos." };
  if (found.archived) return { ...result, refused: "it's archived." };
  result.defaultBranch = found.default_branch;

  const branch = encodeURIComponent(found.default_branch);
  const [workflows, packageFile, lockfile, rules] = await Promise.all([
    get(`/contents/.github/workflows?ref=${branch}`),
    get(`/contents/package.json?ref=${branch}`),
    get(`/contents/package-lock.json?ref=${branch}`),
    get(`/rules/branches/${branch}`),
  ]);

  const paths: string[] = Array.isArray(workflows) ? workflows.map(({ path }: Json) => path).filter((path: string) => /\.ya?ml$/.test(path)) : [];
  const likely = paths.find((path) => path === DEFAULT_WORKFLOW) ?? paths.find((path) => /\b(ci|tests?|build)\b/i.test(path)) ?? paths[0];
  if (!likely) result.warnings.push("it has no GitHub Actions workflow, so she can't tell when the build is failing.");
  else {
    result.ciWorkflow = likely;
    if (paths.length > 1) result.warnings.push(`it has ${paths.length} workflows. She'll watch ${likely}. Change ciWorkflow if that isn't the one that runs the tests.`);
  }
  const packageJson = packageFile?.content ? Buffer.from(packageFile.content, "base64").toString("utf8") : undefined;
  const unfit = unfitForTheatre(packageJson, lockfile !== null);
  if (unfit) result.warnings.push(`she can score it but not treat it, because ${unfit}`);
  const protects = Array.isArray(rules) && rules.some(({ type, parameters }: Json) => type === "pull_request" && parameters?.required_approving_review_count >= 1);
  if (!protects) result.warnings.push(`no ruleset on ${found.default_branch} requires an approved pull request. Add one before you give her write access.`);
  return result;
}
