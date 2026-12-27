# Platform probes

What Sprites 2 really does, measured on 27 December 2026 with two throwaway Sprites. The questions are in [section 17 of the spec](SPEC.md#17-confirmed-facts-and-open-probes).

| # | Question | Answer |
|---|---|---|
| P1 | Can Matron checkpoint and restore theatre through a grant? | **Yes**, with no token |
| P2 | Is restore fast and reliable? | **Yes.** 10 out of 10. Median 1.9 s, worst 3.3 s |
| P3 | Do allowlist rules ignore the query string? | Not run yet. Needs a connector |
| P4 | Does the custom API connector pass GitHub's headers through? | Not run yet. Needs a connector |
| P5 | Do granted services work with all outbound internet denied? | **Yes.** Real connector calls are still to be tried |
| P6 | Does `bubblewrap` work on a Sprite? | **Yes**, without mounting `/proc` |
| P7 | What is in the default image? | Ubuntu 26.04, Node 26.10. No `bubblewrap` |
| P8 | Can one organisation hold two Claude API-key connectors? | Not run yet |
| P9 | Which header carries a visitor's address? | Not run yet. Needs a public URL |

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
