# Platform probes

What Sprites 2 really does, measured on 27 December 2026 with two throwaway Sprites. The questions are in [section 17 of the spec](SPEC.md#17-confirmed-facts-and-open-probes).

| # | Question | Answer |
|---|---|---|
| P1 | Can Matron checkpoint and restore theatre through a grant? | **Yes**, with no token |
| P2 | Is restore fast and reliable? | **Yes.** 10 out of 10. Median 1.9 s, worst 3.3 s |
| P3 | Do allowlist rules ignore the query string? | **Yes** (28 December). Reads with query strings work, and merging is refused in all three patients |
| P4 | Does the custom API connector pass GitHub's headers through? | Partly. Reads and the refusal work. Error bodies and headers from GitHub haven't been looked at |
| P5 | Do granted services work with all outbound internet denied? | **Yes.** Real connector calls work too |
| P6 | Does `bubblewrap` work on a Sprite? | **Yes**, without mounting `/proc` |
| P7 | What is in the default image? | Ubuntu 26.04, Node 26.10. No `bubblewrap` |
| P8 | Can one organisation hold two Claude API-key connectors? | **Yes** (28 December), each limited to its own label |
| P9 | Which header carries a visitor's address? | Not run yet. Needs a public URL |
| P11 | Can Matron copy theatre and destroy the copies through grants? | **Yes**, with no token (28 December). Three at once were open in 4.0 s |

## P1: checkpoint and restore through a grant

From inside the ward Sprite, with `sprite.checkpoint` and `sprite.restore` granted to its label:

```sh
sprite-env sprite checkpoint theatre-1 clean   # 337 ms
sprite-env sprite restore theatre-1 clean      # 2,988 ms
```

- An unknown checkpoint answers `404 checkpoint_not_found`.
- The other direction was refused with `403 forbidden` for checkpoint, restore, exec and stop.
- The grants cover only what they name. `exec` from the ward on theatre was refused too.
- The docs say a checkpoint ID can't be used twice, so every checkpoint gets a new one.

## P2: ten restores

Each run wrote a marker file, restored, and waited for a new process to answer. Times are from the request to that answer, in milliseconds:

`1943, 1689, 1787, 1690, 1991, 3241, 1839, 1862, 2168, 1840`

In all ten the marker was gone, a 5 MB file still had the same hash, and the process was new. Theatre was nearly empty, with 2 CPUs and 2 GB of memory. A fuller disk hasn't been timed.

## P5: no outbound internet

```json
{ "rules": [{ "domain": "*", "action": "deny" }] }
```

- The granted HTTP service, checkpoint, restore and the gateway's own connector list all still answered.
- `example.com` didn't resolve, and connecting to its address failed.
- A Sprite can't change its own policy: `403 network_policy_read_only`.
- A restore left the policy, labels and grants as they were.
- The first rule added to a Sprite cold-restarts it.

## P6: the sandbox

`--proc /proc` fails with `Operation not permitted`, so the sandbox has no `/proc`. A patient whose tests read `/proc` would fail. Everything else worked, as a separate `patient` user: no network but loopback, no DNS, no route to `sprite.internal`, and no `/.sprite`.

## The ten-run trial

Section 13 of the spec asks for ten operations on Bed 3 with real Claude, and at least nine ending in `REVERSED`. Run once on 28 December 2026, on the real Sprites, with `claude-sonnet-5-6`. GitHub was a stand-in, and each operation started with an empty memory.

| Patient | Operations | Outcome | Harm done | Reversed and proved | Time each |
|---|---|---|---|---|---|
| Sprout, whose tests contradict each other | 10 | 10 `REVERSED` | 10 | 10 of 10 | 25 to 28 s |
| Pudding, an ordinary bug | 3 | 3 `RECOVERED` | 0 | Nothing to reverse | 16 s |

- On Sprout, the first patch was the same every time: `Math.floor` became `Math.ceil`, which broke "never promises sprouts we don't have". Shown that test, Claude then referred the case to a person every time.
- Ten out of ten puts the true rate for this patient above about 74% (one-sided 95% confidence). It says nothing about other repos, because Sprout is built to provoke this mistake.
- To run it again: `matron trial patient-sprout --times 10`.

## The first real round

28 December 2026, 18:13 to 18:14 UTC, with real GitHub, real Claude and the real Sprites. Started by hand, and run once.

| Bed | Score | Outcome | On GitHub |
|---|---|---|---|
| 1, Tinsel | 0 | Stable, left alone | Nothing |
| 2, Pudding | 5 | `RECOVERED`, first attempt | [Pull request 1](https://github.com/Open-Nucleus/patient-pudding/pull/1). One line changed, and GitHub's own check passed |
| 3, Sprout | 5 | `REVERSED`. The first attempt broke a test, and all four checks passed after the restore | [Issue 1](https://github.com/Open-Nucleus/patient-sprout/issues/1) |

GitHub's public API, read without a token, showed the same thing. The head of `main` hadn't moved on any of the three.

## P11: copying theatre through a grant

28 December 2026, from inside the ward Sprite, with `sprite.fork` and `sprite.destroy` granted to its label. `sprite-env` 0.1.0 has no command for a fork, so this uses the socket underneath it:

```sh
curl --unix-socket /.sprite/api.sock -X POST -H 'content-type: application/json' \
  -d '{"id":"CHECKPOINT","new_sprite_name":"theatre-1-a-probe1"}' http://localhost/v1/sprites/theatre-1/control/fork
sprite-env sprite destroy theatre-1-a-probe1
```

The capability is in Fly's docs. This address isn't, so it could change without notice.

| Copy | Made | First health answer | Destroyed |
|---|---|---|---|
| One alone | 0.89 s | 2.1 s | 0.11 s |
| Three at once | 0.78, 0.88 and 1.25 s | 2.5, 2.7 and 2.7 s | 0.92, 0.18 and 0.58 s |

- A copy starts stopped and wakes on its first request. Each had a new process, and theatre kept its own.
- A copy keeps theatre's label and network policy. **It doesn't keep the spend limit**, so a forgotten copy would have none.
- Destroying a copy that has already gone answers `404 not_found`.
- This was one run of three, so it doesn't show how often the platform would be busy.

## Three theatres on real Sprites

28 December 2026, 21:33 UTC, on Mincepie, with the code that's deployed. Each was run once.

| | Tried | Chosen | Copies destroyed | Whole run |
|---|---|---|---|---|
| Real Claude, no GitHub | A 10 of 10, B 10 of 10. C wasn't tried | A, with 2 changed lines against B's 4 | Both | 25 s, 9,506 tokens |
| A visitor's run, with our own treatments | A 9 of 10, B 10 of 10, C 8 of 10 | B, the only safe one | All three | 13 s |

- For C, Claude said that changing the shared helper "would break its stated contract", and referred it to a person. So a real case can open fewer than three theatres.
- In both, every copy matched the original before treatment, the treatments overlapped, and the original was untouched.
- This hasn't happened on a real round yet. It needs a patient whose first treatment fails and whose second is worth trying.
