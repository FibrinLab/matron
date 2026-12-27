# Matron: build plan

How the [specification](SPEC.md) gets built. Section numbers below refer to it.

## Commit rules

- **One major feature, one commit**, on `main`, in the order below.
- Every commit leaves the type check and all tests passing. The feature's own tests are in the same commit.
- Messages follow `feat(area): what it does`. A later fix gets its own `fix(area):` commit. History isn't rewritten.
- Nothing is pushed to GitHub until you say so.
- No secrets, ever. Tests use made-up values.

---

## Phase A: a full round on a laptop

Needs no accounts. Ends with Bed 2 recovering and Bed 3 being reversed locally.

| # | Commit | Delivers | Finished when |
|---|---|---|---|
| 0 | `docs: specification and build plan` | These documents | Committed |
| 1 | `chore: scaffold the workspace` | npm workspaces, strict TypeScript, esbuild bundles, test and type-check commands, CI, licence | `npm test`, `npm run typecheck` and `npm run build` all pass |
| 2 | `feat(shared): REWS scoring` | Observations to score, status, red flag and trend (§5) | Every row and boundary in §5 is tested, including missing observations and the single red rule |
| 3 | `feat(shared): verdict and failure signature` | Test result format, before and after comparison, flaky handling, signature (§6, §10) | Fix-one-break-one is worse. A deleted or skipped test is never better. The signature ignores paths, lines and times |
| 4 | `feat(shared): patch building and safety checks` | Edits to files, computed diff, every rejection rule (§8) | Each rule has a passing and a failing test, including `..`, symlinks and repeated patches |
| 5 | `feat(patients): three demo repos` | Tinsel, Pudding and Sprout with their CI files (§13) | Tinsel passes. Pudding fails exactly one test. Tests prove that neither rounding up nor rounding down passes both of Sprout's |
| 6 | `feat(theatre): admissions, jobs and test runner` | Theatre service, custom reporter, contamination marker, local checkpoints (§7) | Admit, baseline, damage, restore and verify all work locally, with a new process ID after the restore |
| 7 | `feat(matron): ward memory` | SQLite tables, migrations, round lock, intent log (§10) | Data survives a restart, and a stale lock is taken over |
| 8 | `feat(matron): GitHub client and observations` | Read and write client, fake GitHub, observations (§5, §9) | A failed call gives "Obs overdue". The client has no merge, delete or settings function |
| 9 | `feat(matron): treatment planning` | Context builder, Claude client, scripted stand-in (§8) | Passing tests are left out on attempt 1 and broken ones included on attempt 2. Refusals and bad output are never applied |
| 10 | `feat(matron): the operation` | State machine, two attempts, time limits, reversal proof (§6) | All five outcomes are tested. Results are saved before every restore. Killing theatre gives `ABANDONED` |
| 11 | `feat(matron): the night round and handover` | Round, eligibility, resume, bleeps, SBAR handover (§4, §12) | **One command runs a full local round. A second run changes nothing** |

---

## Phase B: onto real Sprites

Needs your accounts. The probes come first and can start as soon as Fly.io is set up, without waiting for Phase A.

| # | Commit | Delivers | Finished when |
|---|---|---|---|
| 12 | `chore(probes): platform probes` | Scripts for P1 to P9, answers written to `docs/PROBES.md` (§17) | Every probe has an answer. **Decision point: is restore reliable?** |
| 13 | `feat(deploy): create and configure the Sprites` | Scripts for Sprites, labels, grants, network policies, connector rules, spend limits and deploys (§3, §9) | Running it twice changes nothing. A verify command checks every setting |
| 14 | `feat(theatre): sandbox and Sprite checkpoints` | `bubblewrap` sandbox, clean checkpoint, restore through the grant (§6, §7) | Checkpoint, damage, restore and verify work 10 times out of 10 on a real Sprite. Acceptance test 10 passes |
| 15 | `feat(matron): live GitHub and Claude` | Gateway clients and the nightly merge-refused check (§4, §8, §9) | A real PR and a real bleep appear on GitHub. Acceptance tests 1, 2, 8, 9 and 13 pass |
| 16 | `feat(matron): the 03:00 schedule` | Automation, keep-awake lease, late-start cut-off (§4) | One unattended round succeeds overnight |

---

## Phase C: the public face

| # | Commit | Delivers | Finished when |
|---|---|---|---|
| 17 | `feat(reception): board intake and snapshot` | Private intake, sanitised snapshot, public API (§11) | Intake is unreachable from the internet. A private patient leaks nothing |
| 18 | `feat(reception): the ward board` | The page, ECG, theatre light, reversal evidence and tack (§12) | Live on a public URL, readable on a phone, usable by keyboard and with reduced motion |
| 19 | `feat(reception): Visiting Hours` | Chat, limits, scripted fallback (§11) | Every limit is tested. It refuses to discuss keys and never goes silent |
| 20 | `feat(reception): the drug cupboard` | Live refusal and diagram (§11) | The real gateway response is on screen with identifiers removed |

---

## Phase D: stretch and submission

| # | Commit | Delivers | Finished when |
|---|---|---|---|
| 21 | `feat(voice): spoken handover` | Deepgram audio, played on the board | Audio plays on a phone |
| 22 | `feat(archive): file handovers in Box` | One document per round | Each handover is filed once |
| 23 | `docs: README and submission` | README, architecture diagram, demo script | The checklist in §16 is complete |

**Cut from the bottom of this list:** Box, then voice, then the BLEEP button and pixel art, then live chat (keep scripted replies). Never cut restore, the verdict rules or the drug cupboard.

Box is first to go, but it's also a $1,500 prize for one upload per round. If Phase C lands early, consider doing it before voice.

---

## Calendar

Draft 1 started on 26 December. This one starts today.

| Date | Target |
|---|---|
| Sun 27 Dec | Commits 0 to 11. You set up accounts. Run the probes tonight if Fly.io is ready |
| Mon 28 Dec | Commits 12 to 15. **Decision point tonight: if restore isn't reliable, simplify before adding anything** |
| Tue 29 Dec | Commits 16 to 18. First unattended round overnight |
| Wed 30 Dec | Commits 19 and 20, then 21 if stable. Second unattended round overnight |
| Thu 31 Dec | Freeze features at midday. Acceptance tests, the ten-operation run, filming |
| Fri 1 Jan | README, post and submit during the day, UK time |
| Until 8 Jan | Keep the board live and check spending daily |

---

## What only you can do

I can't create accounts, enter passwords or keys, or accept terms for you. None of this blocks Phase A.

### Before Phase B

- [ ] **Fly.io:** sign up, add a card to get the monthly $5, install `flyctl` 0.5.34 or later, run `fly auth login`
- [ ] **GitHub organisation:** create it and tell me the name
- [ ] **Matron's GitHub account:** create it with its own email address, then invite it to the organisation as a member
- [ ] **GitHub token:** from Matron's account, a fine-grained token limited to the patient repos, with the permissions in §9
- [ ] **Claude Console:** two API keys, ward and visitor, in separate workspaces with low spend limits
- [ ] **Connectors:** paste the token and both keys into the Fly.io dashboard yourself. Don't paste them into this chat

### Before the code repo goes public

- [ ] Check the email address on your git commits. Your global git address will be visible in the public history. GitHub's `noreply` address avoids that, and it's easier to set now than to change later

### At the end

- [ ] Record the voiceover, post the demo and submit the form
