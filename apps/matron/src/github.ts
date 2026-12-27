// The GitHub client. It has no merge, delete or settings function, on purpose.
import { setTimeout as sleep } from "node:timers/promises";
import type { FileMode, PatchedFile, RepoFile } from "@matron/shared";
import { SOURCE_LIMITS, isBinary } from "@matron/shared";

export class GitHubError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null) {
    super(message);
    this.status = status;
  }
}

/** The repo is too big, or has something in it that Matron doesn't handle. */
export class UnsuitableSource extends Error {}

export interface WorkflowRun {
  path: string;
  event: string;
  conclusion: string | null;
  createdAt: number;
}

export interface Issue {
  url: string;
  body: string;
  labels: string[];
  createdAt: number;
}

export interface Pull {
  number: number;
  url: string;
  author: string;
  branch: string;
  state: "open" | "closed";
  merged: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Commit {
  sha: string;
  tree: string;
  committedAt: number;
}

export interface GitHubOptions {
  baseUrl: string;
  fetch?: typeof fetch;
  /** The wait before the first retry. It doubles each time. */
  retryMs?: number;
}

const ATTEMPTS = 3;
const PAGE = 100;
const MAX_PAGES = 10;

/** The parts of GitHub's replies that Matron reads. */
type Json = any;

export class GitHub {
  readonly #baseUrl: string;
  readonly #fetch: typeof fetch;
  readonly #retryMs: number;

  constructor({ baseUrl, fetch: fetcher = fetch, retryMs = 1000 }: GitHubOptions) {
    this.#baseUrl = baseUrl;
    this.#fetch = fetcher;
    this.#retryMs = retryMs;
  }

  /** The latest completed runs on a branch, newest first. */
  async completedRuns(repo: string, branch: string): Promise<WorkflowRun[]> {
    const query = `branch=${encodeURIComponent(branch)}&status=completed&per_page=${PAGE}`;
    const { workflow_runs } = await this.#get(`/repos/${repo}/actions/runs?${query}`);
    return workflow_runs
      .map((run: Json) => ({
        path: String(run.path).split("@")[0],
        event: run.event,
        conclusion: run.conclusion,
        createdAt: Date.parse(run.created_at),
      }))
      .sort((a: WorkflowRun, b: WorkflowRun) => b.createdAt - a.createdAt);
  }

  async openIssues(repo: string): Promise<Issue[]> {
    const issues = await this.#pages(`/repos/${repo}/issues?state=open`);
    return issues
      // GitHub lists pull requests as issues too.
      .filter((issue) => !issue.pull_request)
      .map((issue) => ({
        url: issue.html_url,
        body: issue.body ?? "",
        labels: issue.labels.map((label: Json) => (typeof label === "string" ? label : label.name)),
        createdAt: Date.parse(issue.created_at),
      }));
  }

  async pulls(repo: string, state: "open" | "all"): Promise<Pull[]> {
    return (await this.#pages(`/repos/${repo}/pulls?state=${state}`)).map((pull) => ({
      number: pull.number,
      url: pull.html_url,
      author: pull.user?.login ?? "",
      branch: pull.head.ref,
      state: pull.state,
      merged: Boolean(pull.merged_at),
      createdAt: Date.parse(pull.created_at),
      updatedAt: Date.parse(pull.updated_at),
    }));
  }

  async headCommit(repo: string, branch: string): Promise<Commit> {
    const found = await this.#get(`/repos/${repo}/commits/${encodeURIComponent(branch)}`);
    return { sha: found.sha, tree: found.commit.tree.sha, committedAt: Date.parse(found.commit.committer.date) };
  }

  /** Reads every file at one commit, through the tree and blob endpoints. */
  async readSource(repo: string, commit: Commit): Promise<RepoFile[]> {
    const { tree, truncated } = await this.#get(`/repos/${repo}/git/trees/${commit.tree}?recursive=1`);
    if (tree.some((entry: Json) => entry.type === "commit")) throw new UnsuitableSource("it uses Git submodules");
    const blobs = tree.filter((entry: Json) => entry.type === "blob");
    if (truncated || blobs.length > SOURCE_LIMITS.files) throw new UnsuitableSource(`it has more than ${SOURCE_LIMITS.files} files`);
    const bytes = blobs.reduce((sum: number, entry: Json) => sum + (entry.size ?? 0), 0);
    if (bytes > SOURCE_LIMITS.bytes) throw new UnsuitableSource("it has more than 5 MB of source");

    const files: RepoFile[] = [];
    for (let at = 0; at < blobs.length; at += 8) {
      const batch = blobs.slice(at, at + 8).map(async (entry: Json): Promise<RepoFile> => {
        const blob = await this.#get(`/repos/${repo}/git/blobs/${entry.sha}`);
        const raw = Buffer.from(blob.content, "base64");
        const text = raw.toString("utf8");
        const file = { path: entry.path as string, mode: entry.mode as FileMode };
        return isBinary(text)
          ? { ...file, encoding: "base64", content: raw.toString("base64") }
          : { ...file, encoding: "utf-8", content: text };
      });
      files.push(...(await Promise.all(batch)));
    }
    return files;
  }

  /** Commits files on top of `base`, on a new branch. Returns false if the branch already exists. */
  async createBranch(repo: string, branch: string, base: Commit, files: PatchedFile[], message: string): Promise<boolean> {
    const tree = await this.#post(`/repos/${repo}/git/trees`, {
      base_tree: base.tree,
      tree: files.map(({ path, mode, content }) => ({ path, mode, type: "blob", content })),
    });
    const commit = await this.#post(`/repos/${repo}/git/commits`, { message, tree: tree.sha, parents: [base.sha] });
    try {
      await this.#post(`/repos/${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit.sha });
      return true;
    } catch (error) {
      if (error instanceof GitHubError && error.status === 422 && /already exists/i.test(error.message)) return false;
      throw error;
    }
  }

  async openPull(repo: string, pull: { title: string; body: string; head: string; base: string }): Promise<string> {
    return (await this.#post(`/repos/${repo}/pulls`, pull)).html_url;
  }

  async openIssue(repo: string, issue: { title: string; body: string }): Promise<string> {
    return (await this.#post(`/repos/${repo}/issues`, issue)).html_url;
  }

  async #pages(path: string): Promise<Json[]> {
    const all: Json[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const items = await this.#get(`${path}&per_page=${PAGE}&page=${page}`);
      all.push(...items);
      if (items.length < PAGE) return all;
    }
    throw new GitHubError(`There are more than ${PAGE * MAX_PAGES} results for ${path}`, null);
  }

  /** Reads are retried. Writes aren't, because the first try may have worked. */
  async #get(path: string): Promise<Json> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.#send("GET", path);
      } catch (error) {
        const status = (error as GitHubError).status;
        const worthRetrying = status === null || status === 429 || status >= 500;
        if (!worthRetrying || attempt === ATTEMPTS) throw error;
        await sleep(this.#retryMs * 2 ** (attempt - 1));
      }
    }
  }

  #post(path: string, body: unknown): Promise<Json> {
    return this.#send("POST", path, body);
  }

  async #send(method: "GET" | "POST", path: string, body?: unknown): Promise<Json> {
    let response: Response;
    let text: string;
    try {
      response = await this.#fetch(this.#baseUrl + path, {
        method,
        signal: AbortSignal.timeout(30_000),
        headers: {
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "user-agent": "matron",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      text = await response.text();
    } catch (error) {
      throw new GitHubError(`GitHub can't be reached: ${(error as Error).message}`, null);
    }
    if (!response.ok) throw new GitHubError(`GitHub answered ${response.status} to ${method} ${path}: ${text.slice(0, 300)}`, response.status);
    try {
      return JSON.parse(text);
    } catch {
      throw new GitHubError(`GitHub's answer to ${method} ${path} wasn't JSON`, null);
    }
  }
}
