import { type Finding, POINTS } from "@matron/shared";
import type { ReactNode } from "react";
import { MATRON_FACE, Pixels } from "./pixels.tsx";
import { Window } from "./window.tsx";

const TOPICS = [
  ["night", "What she does all night"],
  ["harm", "When she makes it worse"],
  ["score", "How she picks who to treat"],
  ["rules", "What she isn't allowed to do"],
  ["parts", "What she's made of"],
  ["run", "Run her yourself"],
  ["real", "What's real, and what isn't yet"],
  ["author", "Who built her"],
] as const;

const SIGNS: Record<Finding, string> = {
  "main-build-failing": "The main build is failing",
  "critical-issue": "A critical issue has been open for more than a day",
  "repeated-failures": "Three or more failed builds in a week",
  "overdue-dependencies": "A dependency update has waited more than two weeks",
  "stale-pull-request": "Nobody has touched a pull request for two weeks",
  "no-signs-of-life": "No commits for 30 days",
};

/** The help file. Every statement here has to be true of the code as it stands. */
export function Docs() {
  return (
    <div className="ward docs">
      <header className="docs-top">
        <Pixels art={MATRON_FACE} className="portrait" />
        <div>
          <h1>How Matron works</h1>
          <p>She scores your GitHub repos every night, treats the sickest, and puts back anything she makes worse.</p>
        </div>
        <a className="button" href="/">
          Back to the ward
        </a>
      </header>
      <main>
        <Window title="MATRON.HLP - Contents" className="docs-contents">
          <nav aria-label="Contents">
            <ol>
              {TOPICS.map(([id, title]) => (
                <li key={id}>
                  <a href={`#${id}`}>{title}</a>
                </li>
              ))}
            </ol>
          </nav>
        </Window>
        <Window title="MATRON.HLP - Help" className="docs-pages">
          <Topic id="night">
            <ol>
              <li>
                <b>Observations.</b> She reads each repo&apos;s builds, issues and pull requests on GitHub, and gives it a score.
              </li>
              <li>
                <b>Theatre.</b> The sickest patient is copied to a separate machine. She runs its tests twice, so that a flaky test can&apos;t be mistaken for harm, and saves
                a checkpoint.
              </li>
              <li>
                <b>Treatment.</b> Claude reads the failing tests and suggests a small change. Matron checks it, applies it and runs every test again.
              </li>
              <li>
                <b>Outcome.</b> If it worked, she opens a pull request for you to review. If it didn&apos;t, she puts the patient back and opens an issue asking for you.
              </li>
              <li>
                <b>Handover.</b> By morning there&apos;s a written report, in the format hospitals use: situation, background, assessment, recommendation.
              </li>
            </ol>
            <p>She treats two patients a night at most, and gives each one two attempts at most.</p>
          </Topic>

          <Topic id="harm">
            <p>
              This is the part that matters. An agent that edits code will sometimes break something. Matron is built to notice, undo it, and prove that she has.
            </p>
            <p>
              <b>Claude doesn&apos;t judge its own work.</b> Ordinary code compares every test, before and after. If a test that used to pass doesn&apos;t any more, that&apos;s
              worse, whatever else got fixed.
            </p>
            <p>Then theatre goes back to its checkpoint. She only calls it restored after four checks:</p>
            <ul className="checks">
              <li>Theatre is running as a new process.</li>
              <li>The marker she left just before treatment has gone.</li>
              <li>The source is identical to before.</li>
              <li>The tests give the same results as before.</li>
            </ul>
            <p>If any check fails, theatre closes, nobody else is treated that night, and you&apos;re told.</p>
            <p>
              On Fly.io we restored a Sprite ten times in a row. All ten came back clean, and the typical restore took 1.9 seconds.{" "}
              <a href="/#drill">Try to beat her</a> and watch her do it.
            </p>
          </Topic>

          <Topic id="score">
            <p>
              Hospitals score every patient&apos;s vital signs, so that the sickest get seen first. Matron does the same with the Repository Early Warning Score, or REWS.
            </p>
            <table>
              <thead>
                <tr>
                  <th scope="col">Sign</th>
                  <th scope="col">Points</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(SIGNS) as Finding[]).map((sign) => (
                  <tr key={sign}>
                    <td>{SIGNS[sign]}</td>
                    <td>{POINTS[sign]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              A score of 4 or more gets her attention. So does any single 3, because one very bad sign shouldn&apos;t be hidden by a good total. That idea comes from
              NEWS2, the early warning score used in the NHS.
            </p>
            <p>
              Bring any public repo to the <a href="/#clinic">walk-in clinic</a> and it gets the same score, from the same code. Your browser reads GitHub directly, and
              nothing is run or changed. The clerking is written by ordinary code, not Claude.
            </p>
            <p>If GitHub can&apos;t be reached, the board says &ldquo;obs overdue&rdquo;. She never writes down a zero she didn&apos;t measure.</p>
          </Topic>

          <Topic id="rules">
            <ul>
              <li>
                <b>She can&apos;t merge.</b> Merging isn&apos;t on the short list of GitHub requests that her connector allows. She tests that at the start of every round, and stops if
                it isn&apos;t refused.
              </li>
              <li>
                <b>She never sees a key.</b> Fly.io&apos;s connector gateway holds them, and adds them on the way out.
              </li>
              <li>
                <b>Your code never meets the internet.</b> Tests run in a sandbox with no network, on a machine with no connectors.
              </li>
              <li>
                <b>She can&apos;t cheat.</b> A change that touches tests, build settings or lockfiles is rejected before it&apos;s tried.
              </li>
              <li>
                <b>Visitors can&apos;t give her orders.</b> The chat has no tools. A drill is a choice from a list, or one sum that she reads and writes out again herself. Nothing a visitor types is ever run.
              </li>
            </ul>
          </Topic>

          <Topic id="parts">
            <p>Three Fly.io Sprites, which are small computers that sleep when nobody needs them. Each one can only do its own job.</p>
            <dl>
              <dt>Matron</dt>
              <dd>Does the rounds, makes the decisions and keeps the records. The only one that can ask for GitHub.</dd>
              <dt>Theatre</dt>
              <dd>Runs code nobody has any reason to trust. Gets wiped back to its checkpoint.</dd>
              <dt>Reception</dt>
              <dd>Answers this website. It&apos;s shown a summary and nothing more.</dd>
            </dl>
            <p>Claude Sonnet 5.6 plans the treatments. Claude Haiku 5.5 does the voice. Everything is written in TypeScript.</p>
          </Topic>

          <Topic id="run">
            <p>
              The demo needs Node 24, and no accounts or keys. It rehearses a round on three small repos on your own computer. In a copy of the code:
            </p>
            <pre tabIndex={0} aria-label="Commands to run the demo">
              npm ci{"\n"}npm run demo
            </pre>
            <p>For your own repos you&apos;ll need:</p>
            <ul>
              <li>a Fly.io organisation with Sprites</li>
              <li>a second GitHub account for Matron, because GitHub won&apos;t let you approve your own pull requests</li>
              <li>a Claude API key</li>
            </ul>
            <p>
              She can watch any public repo that uses GitHub Actions. She can treat the ones that use npm and Node&apos;s own test runner. The full guide is{" "}
              <code>docs/INSTALL.md</code>, in the code.
            </p>
          </Topic>

          <Topic id="real">
            <ul>
              <li>
                <b>Real:</b> the tests, the harm, the verdict, the restore and its four checks. Operations and drills have run on Fly.io Sprites.
              </li>
              <li>
                <b>Counted:</b> on 28 December 2026 the real Claude treated Sprout ten times on Sprites. All ten times its first fix broke a passing test, and
                Matron caught it, undid it and proved it. Sprout is built to provoke that mistake, so this says nothing about how often it happens elsewhere.
              </li>
              <li>
                <b>Done:</b> her first round with the real GitHub and the real Claude, the same day. She opened{" "}
                <a href="https://github.com/Open-Nucleus/patient-pudding/pull/1">a pull request for Pudding</a>, and made Sprout worse, put it back, and{" "}
                <a href="https://github.com/Open-Nucleus/patient-sprout/issues/1">owned up</a>.
              </li>
              <li>
                <b>Not yet:</b> looking after repos that weren&apos;t made for this demo. If the board ever shows a rehearsal, it says so.
              </li>
              <li>
                <b>Never:</b> medicine. This is a joke about software with a serious idea in it. No patient data goes anywhere near it.
              </li>
            </ul>
          </Topic>

          <Topic id="author">
            <blockquote>Every morning I inherit a list of patients. My GitHub repos get none of that care.</blockquote>
            <p>
              I&apos;m <b>Dr Akanimoh Osutuk</b>, or doc akan: a paediatric registrar at Sheffield Children&apos;s Hospital and an NHS Clinical AI Fellow. I&apos;ve been a doctor
              since 2019, and writing code since I was a child, starting with BASIC.
            </p>
            <p>
              On the wards you work out who&apos;s sickest, treat in a safe order, check that the treatment hasn&apos;t made things worse, and hand over clearly. My repos had
              become the list nobody was managing. Matron, her scoring, her rollback and her bleep all come from that daily pattern. There&apos;s no single patient or incident
              behind her.
            </p>
            <p>
              I&apos;m also trained as a Clinical Safety Officer, the clinician who asks how health software could hurt somebody. Early in my
              career I built the first electronic health record where I worked, and it&apos;s still in use.
            </p>
            <ul className="links">
              <li>
                <a href="https://docakan.com">docakan.com</a>
              </li>
              <li>
                <a href="https://github.com/FibrinLab">FibrinLab on GitHub</a>
              </li>
              <li>
                <a href="https://github.com/Open-Nucleus">Open Nucleus on GitHub</a>
              </li>
              <li>
                <a href="https://www.linkedin.com/in/akanimoh-osutuk-a59694370/">LinkedIn</a>
              </li>
            </ul>
            <p>Built for Fly.io Hack-mas 2026.</p>
          </Topic>
        </Window>
      </main>
      <footer>
        <p>This is a joke about software. It isn&apos;t a medical service.</p>
      </footer>
    </div>
  );
}

function Topic({ id, children }: { id: (typeof TOPICS)[number][0]; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>{TOPICS.find(([topic]) => topic === id)![1]}</h3>
      {children}
    </section>
  );
}
