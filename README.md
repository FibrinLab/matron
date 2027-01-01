# Matron

> She runs a ward. Your side projects are the patients.

Matron is a ward sister for your GitHub repos, built for Fly.io Hack-mas 2026. Each night she scores every repo, treats the sickest in an isolated theatre, reverses anything that makes it worse, and hands over in the morning.

**Status:** a full night round and the ward board work on a laptop, and a real operation on Sprites passed 10 out of 10. With real Claude, all 10 trials on the patient built to be harmed ended with the harm caught, undone and proved ([results](docs/PROBES.md#the-ten-run-trial)). Her first round with real GitHub and real Claude ran on 28 December 2026: she opened [a pull request for Pudding](https://github.com/Open-Nucleus/patient-pudding/pull/1), which a person then approved and merged, and [reversed her own treatment of Sprout](https://github.com/Open-Nucleus/patient-sprout/issues/1). Since then she has run unattended on the real Sprites at 03:00 London, on 31 December and 1 January, and [the live board](https://matron.fibrinlab.workers.dev) shows each night's handover.

**On other people's real bugs:** on 1 January 2027 she was tried on 11 past bugs from 7 public repositories that aren't ours, chosen by a rule fixed in advance. She fixed 4, referred 7 to a person, and harmed none. Four of those referrals were her own fault, and [the results say which](docs/PROBES.md#the-trial-on-real-past-bugs).

## How she's put together

```mermaid
flowchart LR
    CRON["Nightly automation, 03:00 London"] --> M

    subgraph PRIVATE["Private Sprites"]
        M["matron<br/>supervisor, memory, decisions"]
        T["theatre-1<br/>runs untrusted code"]
        C["copies of theatre<br/>one per treatment"]
    end

    subgraph PUBLIC["Public Sprite"]
        R["reception<br/>ward board, Visiting Hours, drills"]
    end

    CF["Cloudflare<br/>the public page and its API"]
    GW["Sprites connector gateway<br/>holds every key"]
    GH["GitHub"]
    AN["Claude"]
    V["Visitors and judges"] --> CF
    CF --> R

    M -- "sanitised board snapshot" --> R
    R -- "a drill name, or one sum. Nothing else" --> M
    M -- "code in, patch in" --> T
    M -- "code in, patch in" --> C
    T -- "test results" --> M
    C -- "test results" --> M
    M -- "grant: checkpoint, restore, fork, destroy" --> T
    M --> GW
    R -- "chat only" --> GW
    GW --> GH
    GW --> AN
```

Three things are worth noticing in it.

- **Theatre holds nothing worth stealing.** It runs code that hasn't been trusted, so it has no connector of its own, and a patient's tests run with no network at all.
- **Matron holds the restore button, but no key.** The platform checks her grant on every checkpoint and restore. There is no Sprites token on any disk, and the gateway refuses her a merge.
- **The verdict is code, not opinion.** Claude proposes a treatment and never marks its own work. The tests decide, and a treatment that breaks anything is undone and the undoing is proved.

The [specification](docs/SPEC.md) has the grants between Sprites, the night round step by step and every limit.

## Three theatres at once

When a treatment doesn't help, Matron stops guessing one at a time. She checkpoints the patient once, forks that checkpoint into three separate Sprites, proves that each copy has the same source and the same failing tests as the original, and gives each a different treatment at the same time. Code judges all three against the same baseline. The safest one that works becomes a pull request, all three copies are destroyed, and she checks that the original was never touched. If none of them works, it goes to a person.

It needs `"theatresAtOnce": 3` in `ward.config.json` and a Fly.io plan with room for six Sprites, because the Free plan stops at three. Without them she keeps to one theatre. Visitors can set the same thing going on a demo patient from the board.

## Run her on your own repos

[docs/INSTALL.md](docs/INSTALL.md) is the guide for people who just want to use Matron. She installs as one package, `matron-ward`, with a `matron` command.

## Work on her

Needs Node 24. No accounts and no keys.

```sh
npm ci
npm run demo               # the ward board at http://localhost:8080, with a slow round to watch
npm run demo -- --port 9000   # if 8080 is taken. The two ports above it are used too
npm run board              # the board, showing today's round
npm run round              # one full night round
npm run round -- --fresh   # another one today
npm run round -- --reset   # forget everything and start again
npm test
```

In a local round GitHub is a stand-in and the treatments are scripted, not written by Claude. The patients, their tests, the harm, the restore and the four checks that prove it are real. The board's drill, where a visitor writes or picks a treatment and watches Matron judge and reverse it, has its own real theatre process. On the board, Matron's chat uses stock replies and the drug cupboard shows a stand-in refusal, and both say so.

## Put this copy on Fly.io

Needs `fly` 0.5.42 or later, logged in to an organisation with Sprites. `npm run deploy` is the packaged `matron deploy` with a fresh build first.

```sh
cp deploy.example.json deploy.local.json   # then fill in your organisation
npm run deploy -- --dry-run                # see every command first
npm run deploy
```

This makes three Sprites, each with a monthly spend limit, and the grants between them. Keys go into connectors in the Fly.io dashboard and never into a file here.

## Put the public page on Cloudflare

Optional. Cloudflare then serves the page and its API from `apps/front`, and Reception answers nobody but Cloudflare. Matron, theatre and Reception stay on Sprites, and so do the connectors.

```sh
npx wrangler login
npm run front:deploy                                                 # prints the page's address
npm run front:pass -- https://matron.<your-subdomain>.workers.dev    # gives Cloudflare a pass, and Reception its hash
npm run deploy -- --public --reception                               # Reception's address opens, but only to that pass
```

Set `RECEPTION_URL` in `apps/front/wrangler.jsonc` to your own Reception first. After that, `npm run front:deploy` is all a change to the page needs. On GitHub, every push to `main` that passes its tests does this for you, once the repository has a `CLOUDFLARE_API_TOKEN` secret. The token only needs to edit Workers, on one account.

Cloudflare keeps a copy of the board and the last drill, so looking at the page rarely wakes a Sprite, and the page stays up if one can't be reached. The daily limits on drills and chat are still enforced on the Sprites.

## Package her

```sh
npm run package                                             # builds release/matron-ward-<version>.tgz
npx --package ./release/matron-ward-0.1.1.tgz matron demo   # try it as a stranger would
```

The version comes from the root `package.json`. Publishing is `npm publish ./release/matron-ward-<version>.tgz`, by hand.

## Documents

- [Installing Matron](docs/INSTALL.md)
- [Specification](docs/SPEC.md)
- [Build plan](docs/BUILD_PLAN.md)
- [Platform probes](docs/PROBES.md)
