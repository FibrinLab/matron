// A small GitHub that lives in memory and answers the same requests as the real
// one, so local rounds use the real client.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { type RepoFile, isAllowedPath } from "@matron/shared";

interface TreeEntry {
  path: string;
  mode: string;
  sha: string;
}

interface FakePull {
  number: number;
  title: string;
  body: string;
  author: string;
  head: string;
  base: string;
  state: "open" | "closed";
  mergedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

interface FakeIssue {
  number: number;
  title: string;
  body: string;
  labels: string[];
  state: "open" | "closed";
  createdAt: number;
}

interface FakeRepo {
  blobs: Record<string, string>;
  trees: Record<string, TreeEntry[]>;
  commits: Record<string, { tree: string; parents: string[]; message: string; at: number }>;
  branches: Record<string, string>;
  runs: { conclusion: string; event: string; path: string; at: number }[];
  issues: FakeIssue[];
  pulls: FakePull[];
}

export type FakeGitHubState = Record<string, FakeRepo>;

const sha = (value: unknown) => createHash("sha1").update(JSON.stringify(value)).digest("hex");
const iso = (at: number) => new Date(at).toISOString();

export class FakeGitHub {
  readonly state: FakeGitHubState;
  readonly #now: () => number;
  /** Every request received, as `METHOD /path`. */
  readonly log: string[] = [];
  /** Return a status to make a request fail. */
  fault: (method: string, path: string) => number | null = () => null;

  constructor(now: () => number, state: FakeGitHubState = {}) {
    this.#now = now;
    this.state = state;
  }

  addRepo(repo: string, files: RepoFile[], runs: { conclusion: string; daysAgo: number }[]): void {
    const created: FakeRepo = { blobs: {}, trees: {}, commits: {}, branches: {}, runs: [], issues: [], pulls: [] };
    this.state[repo] = created;
    const entries = files.map(({ path, mode, encoding, content }) => ({
      path,
      mode,
      sha: this.#saveBlob(created, encoding === "base64" ? content : Buffer.from(content).toString("base64")),
    }));
    created.branches.main = this.#saveCommit(created, this.#saveTree(created, entries), [], "first commit");
    created.runs = runs.map(({ conclusion, daysAgo }) => ({
      conclusion,
      event: "push",
      path: ".github/workflows/ci.yml",
      at: this.#now() - daysAgo * 86_400_000,
    }));
  }

  /** A file as it is on a branch. */
  read(repo: string, branch: string, path: string): string | undefined {
    const found = this.state[repo]!;
    const entry = found.trees[found.commits[found.branches[branch]!]!.tree]!.find((each) => each.path === path);
    return entry && Buffer.from(found.blobs[entry.sha]!, "base64").toString("utf8");
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    this.log.push(`${method} ${url.pathname}`);
    const fault = this.fault(method, url.pathname);
    const [status, body] = fault
      ? [fault, { message: "Injected fault" }]
      : this.#answer(method, url, init?.body ? JSON.parse(String(init.body)) : undefined);
    return Response.json(body, { status, headers: { "x-github-request-id": "FAKE:1" } });
  };

  #answer(method: string, url: URL, body: any): [status: number, body: unknown] {
    const match = /^\/repos\/([^/]+\/[^/]+)(\/.*)$/.exec(url.pathname);
    const repo = match && this.state[match[1]!];
    if (!repo) return [404, { message: "Not Found" }];
    const name = match[1]!;
    const [call, id = ""] = split(`${method} ${match[2]}`);
    const query = url.searchParams;
    const page = <T>(items: T[]) => {
      const size = Number(query.get("per_page") ?? 30);
      const start = (Number(query.get("page") ?? 1) - 1) * size;
      return items.slice(start, start + size);
    };
    const wanted = (item: { state: string }) => query.get("state") === "all" || item.state === (query.get("state") ?? "open");

    switch (call) {
      case "GET /actions/runs": {
        const runs = repo.runs.map((run) => ({ ...run, created_at: iso(run.at) })).sort((a, b) => b.at - a.at);
        return [200, { total_count: runs.length, workflow_runs: page(runs) }];
      }
      case "GET /issues": {
        const issues = repo.issues.map((issue) => ({
          ...issue,
          labels: issue.labels.map((label) => ({ name: label })),
          html_url: `https://github.test/${name}/issues/${issue.number}`,
          created_at: iso(issue.createdAt),
        }));
        const pulls = repo.pulls.map((pull) => ({ ...pull, labels: [], pull_request: {}, created_at: iso(pull.createdAt) }));
        return [200, page([...issues, ...pulls].filter(wanted))];
      }
      case "POST /issues": {
        const issue: FakeIssue = { number: this.#nextNumber(repo), title: body.title, body: body.body, labels: [], state: "open", createdAt: this.#now() };
        repo.issues.push(issue);
        return [201, { number: issue.number, html_url: `https://github.test/${name}/issues/${issue.number}` }];
      }
      case "GET /pulls":
        return [
          200,
          page(repo.pulls.filter(wanted)).map((pull) => ({
            number: pull.number,
            html_url: `https://github.test/${name}/pull/${pull.number}`,
            user: { login: pull.author },
            head: { ref: pull.head },
            state: pull.state,
            merged_at: pull.mergedAt && iso(pull.mergedAt),
            created_at: iso(pull.createdAt),
            updated_at: iso(pull.updatedAt),
          })),
        ];
      case "POST /pulls": {
        if (!repo.branches[body.head] || !repo.branches[body.base]) return [422, { message: "Validation Failed" }];
        const at = this.#now();
        const number = this.#nextNumber(repo);
        repo.pulls.push({ number, title: body.title, body: body.body, author: "matron-bot", head: body.head, base: body.base, state: "open", mergedAt: null, createdAt: at, updatedAt: at });
        return [201, { number, html_url: `https://github.test/${name}/pull/${number}` }];
      }
      case "GET /commits/*": {
        const found = repo.branches[decodeURIComponent(id)] ?? id;
        const commit = repo.commits[found];
        if (!commit) return [404, { message: "Not Found" }];
        return [200, { sha: found, commit: { tree: { sha: commit.tree }, committer: { date: iso(commit.at) } } }];
      }
      case "GET /git/trees/*": {
        const tree = repo.trees[id];
        if (!tree) return [404, { message: "Not Found" }];
        const entries = tree.map((entry) => ({ ...entry, type: "blob", size: Buffer.from(repo.blobs[entry.sha]!, "base64").length }));
        return [200, { sha: id, tree: entries, truncated: false }];
      }
      case "GET /git/blobs/*":
        return repo.blobs[id] === undefined ? [404, { message: "Not Found" }] : [200, { sha: id, encoding: "base64", content: repo.blobs[id] }];
      case "POST /git/trees": {
        const base = repo.trees[body.base_tree];
        if (!base) return [404, { message: "Not Found" }];
        const changed: TreeEntry[] = body.tree.map((entry: any) => ({
          path: entry.path,
          mode: entry.mode,
          sha: this.#saveBlob(repo, Buffer.from(entry.content).toString("base64")),
        }));
        const kept = base.filter((entry) => !changed.some(({ path }) => path === entry.path));
        return [201, { sha: this.#saveTree(repo, [...kept, ...changed]) }];
      }
      case "POST /git/commits":
        return [201, { sha: this.#saveCommit(repo, body.tree, body.parents, body.message) }];
      case "POST /git/refs": {
        const branch = String(body.ref).replace("refs/heads/", "");
        if (repo.branches[branch]) return [422, { message: "Reference already exists" }];
        repo.branches[branch] = body.sha;
        return [201, { ref: body.ref }];
      }
      default:
        return [404, { message: "Not Found" }];
    }
  }

  #saveBlob(repo: FakeRepo, base64: string): string {
    const id = sha(base64);
    repo.blobs[id] = base64;
    return id;
  }

  #saveTree(repo: FakeRepo, entries: TreeEntry[]): string {
    const id = sha(entries);
    repo.trees[id] = entries;
    return id;
  }

  #saveCommit(repo: FakeRepo, tree: string, parents: string[], message: string): string {
    const commit = { tree, parents, message, at: this.#now() };
    const id = sha(commit);
    repo.commits[id] = commit;
    return id;
  }

  #nextNumber(repo: FakeRepo): number {
    return repo.issues.length + repo.pulls.length + 1;
  }
}

/** Splits `GET /commits/main` into the route `GET /commits/*` and the ID `main`. */
function split(call: string): [string, string?] {
  const match = /^(\w+ (?:\/commits|\/git\/trees|\/git\/blobs))\/(.+)$/.exec(call);
  return match ? [`${match[1]}/*`, match[2]!] : [call];
}

/** Stands in for the connector gateway: only listed paths get through. */
export function behindGateway(repos: string[], upstream: typeof fetch): typeof fetch {
  return async (input, init) =>
    isAllowedPath(repos, new URL(String(input)).pathname)
      ? upstream(input, init)
      : Response.json({ error: "This connector doesn't allow that path" }, { status: 403 });
}

/** Reads a folder as repo source. */
export function readFolder(root: string): RepoFile[] {
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((path) => !path.split("/").includes("node_modules") && statSync(join(root, path)).isFile())
    .sort()
    .map((path) => ({ path, mode: "100644", encoding: "utf-8", content: readFileSync(join(root, path), "utf8") }));
}
