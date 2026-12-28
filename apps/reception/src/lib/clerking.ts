// The admission clerking. Every number in it was read from GitHub, and every opinion is Matron's own. Claude isn't asked.
import type { Finding } from "@matron/shared";
import type { CheckUp } from "./clinic.ts";

export type Seen = Extract<CheckUp, { kind: "seen" }>;

export interface Clerking {
  complaint: string;
  history: string;
  examination: string[];
  diagnosis: string;
  treatment: string[];
  prognosis: string;
  tellingOff: string;
}

const count = (value: number, thing: string) => `${value.toLocaleString("en-GB")} ${thing}${value === 1 ? "" : "s"}`;
const days = (value: number) => (value < 1 ? "less than a day" : count(Math.floor(value), "day"));

/** The same patient gets the same line, unless something about it has changed. */
function pick(lines: string[], seed: string): string {
  let hash = 0;
  for (const char of seed) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return lines[hash % lines.length]!;
}

const COMPLAINT: Record<Finding, string> = {
  "main-build-failing": "The main build is failing",
  "critical-issue": "A critical issue, left open",
  "repeated-failures": "Builds that keep collapsing",
  "overdue-dependencies": "Dependency updates nobody has collected",
  "stale-pull-request": "A pull request going cold",
  "no-signs-of-life": "Not moving",
};

const DIAGNOSIS: Record<Finding, string> = {
  "main-build-failing": "Acute build failure",
  "critical-issue": "Untreated critical issue",
  "repeated-failures": "Recurrent build failure",
  "overdue-dependencies": "Chronic dependency neglect",
  "stale-pull-request": "Pull request pressure sores",
  "no-signs-of-life": "Prolonged unconsciousness",
};

/** Things a person can really do about it. */
const TREATMENT: Record<Finding, string> = {
  "main-build-failing": "Get the main build passing before anything else goes in.",
  "critical-issue": "Answer the critical issue today, or take the label off it.",
  "repeated-failures": "Look for what this week's failed builds have in common. If it's a flaky test, fix it or remove it.",
  "overdue-dependencies": "Read the oldest dependency update, and merge it or close it.",
  "stale-pull-request": "Review the most neglected pull request, or close it kindly.",
  "no-signs-of-life": "Commit something, or archive the repo and let it rest.",
};

export function clerk({ repo, rews, obs, about }: Seen, now: number): Clerking {
  const findings = rews.complete ? rews.findings : [];
  const [worst] = findings;
  const monitored = typeof obs.ci === "object";
  const examination: string[] = [];
  if (typeof obs.ci === "object") {
    examination.push(`The latest build ${obs.ci.latest}. ${count(obs.ci.failedRuns7d, "failed build")} in the last week.`);
  } else examination.push(obs.ci === "overdue" ? "GitHub wouldn't show me the builds." : "No GitHub Actions builds on the main branch. Nothing is monitoring it.");
  const { oldestCriticalIssueHours: critical, oldestDependencyPrDays: dependency, stalestPrDays: stale, daysSinceCommit: quiet } = obs;
  if (typeof critical === "number") examination.push(`The oldest critical issue has been open for ${days(critical / 24)}.`);
  if (typeof dependency === "number") examination.push(`The oldest dependency update has waited ${days(dependency)}.`);
  if (typeof stale === "number") examination.push(`Nobody has touched one pull request for ${days(stale)}.`);
  if (typeof quiet === "number") examination.push(`The last commit was ${days(quiet)} ago.`);

  const born = Math.max(0, now - about.bornAt) / 86_400_000;
  const age = born >= 730 ? `${Math.floor(born / 365.25)} years` : days(born);
  return {
    complaint: worst ? COMPLAINT[worst] : rews.complete ? "None. It was brought in by a worried owner" : "Not known yet",
    history: `${about.language ? `${about.language}, ` : ""}${age} old. ${count(about.stars, "star")}. Open issues and pull requests: ${about.open.toLocaleString("en-GB")}.`,
    examination,
    diagnosis: !rews.complete
      ? "None until GitHub answers. I don't guess."
      : worst
        ? findings.map((finding, at) => (at === 0 ? DIAGNOSIS[finding] : DIAGNOSIS[finding].toLowerCase())).join(", with ").replace(/, with (?=.*, with )/g, ", ")
        : monitored
          ? "Nothing abnormal detected"
          : "Nothing abnormal detected, by somebody with no monitor",
    treatment: [
      ...findings.map((finding) => TREATMENT[finding]),
      ...(obs.ci === "not-monitored" ? ["Add a build that runs its tests on every push, so that somebody would notice."] : []),
      ...(rews.complete && findings.length === 0 && monitored ? ["Rest, fluids, and leave it alone."] : []),
      ...(rews.complete ? [] : ["Bring it back in a few minutes."]),
    ],
    prognosis: rews.complete
      ? { stable: "Expected to outlive its framework.", unwell: "Fair, if somebody visits.", deteriorating: "Three working days, unless somebody acts.", critical: "I've asked the family to come in." }[rews.status]
      : "Can't say.",
    tellingOff: tellOff(repo, worst, { rews, obs, monitored }),
  };
}

function tellOff(repo: string, worst: Finding | undefined, { rews, obs, monitored }: Pick<Seen, "rews" | "obs"> & { monitored: boolean }): string {
  if (!rews.complete) return "I can't score this one, because GitHub didn't tell me everything. I won't make a number up. Try again in a bit.";
  const failed = typeof obs.ci === "object" ? obs.ci.failedRuns7d : 0;
  const lines: Record<Finding, string[]> = {
    "main-build-failing": [
      "The main build is broken, and it's been left like that where anybody could trip over it.",
      "Main is failing. You walked past it. Everybody walked past it. I have the visitors' book.",
      "It came in with a broken main build and a note saying 'works on my machine'. Then admit your machine.",
    ],
    "critical-issue": [
      `Somebody wrote 'critical' on an issue ${days((obs.oldestCriticalIssueHours as number) / 24)} ago, and then everybody went home.`,
      `A critical issue, open for ${days((obs.oldestCriticalIssueHours as number) / 24)}. I don't think that word means what you think it means.`,
    ],
    "repeated-failures": [
      `${failed} failed builds in a week isn't bad luck. It's a lifestyle.`,
      `${failed} failures in seven days. I've known soufflés with more resolve.`,
    ],
    "overdue-dependencies": [
      `There's a dependency update that has waited ${days(obs.oldestDependencyPrDays as number)}. It has started knitting.`,
      `A robot asked you politely, ${days(obs.oldestDependencyPrDays as number)} ago. You couldn't even be civil to a robot.`,
    ],
    "stale-pull-request": [
      `Someone sent you a pull request in good faith. That was ${days(obs.stalestPrDays as number)} of silence ago. They have aged.`,
      `There's a pull request nobody has spoken to for ${days(obs.stalestPrDays as number)}. I've turned it, so it doesn't get sores.`,
    ],
    "no-signs-of-life": [
      `No commits for ${days(obs.daysSinceCommit as number)}. I held a mirror to it.`,
      `${days(obs.daysSinceCommit as number)} without a commit. You said you'd visit every weekend.`,
    ],
  };
  if (worst) return pick(lines[worst], repo);
  if (!monitored) return "It says it feels fine. They all say that. Get it some tests, and then we'll both know.";
  return pick(["Nothing wrong with it. I looked twice, out of spite. Go home.", "Perfectly healthy. You've queued for nothing, and I've warmed a stethoscope for nothing."], repo);
}

/** What a visitor posts. The link opens the same check-up. */
export function shareText({ repo, rews }: Seen, { tellingOff }: Clerking, origin: string): string {
  const score = rews.complete ? `${rews.status}, with an early warning score of ${rews.total}` : "obs overdue";
  return `Matron has seen ${repo} at St Sprite's General Hospital: ${score}.\n\n"${tellingOff}"\n\n${origin}/?repo=${repo}#clinic`;
}
