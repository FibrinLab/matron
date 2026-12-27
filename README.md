# Matron

> She runs a ward. Your side projects are the patients.

Matron is a ward sister for your GitHub repos, built for Fly.io Hack-mas 2026. Each night she scores every repo, treats the sickest in an isolated theatre, reverses anything that makes it worse, and hands over in the morning.

**Status:** a full night round and the ward board work on a laptop, and a real operation on Sprites passed 10 out of 10. A round with real GitHub and real Claude hasn't been run yet.

## Run her on your own repos

[docs/INSTALL.md](docs/INSTALL.md) is the guide for people who just want to use Matron. She installs as one package, `matron-ward`, with a `matron` command.

## Work on her

Needs Node 24. No accounts and no keys.

```sh
npm ci
npm run demo               # the ward board at http://localhost:8080, with a slow round to watch
npm run board              # the board, showing today's round
npm run round              # one full night round
npm run round -- --fresh   # another one today
npm run round -- --reset   # forget everything and start again
npm test
```

In a local round GitHub is a stand-in and the treatments are scripted, not written by Claude. The patients, their tests, the harm, the restore and the four checks that prove it are real. The board's drill, where a visitor picks a bad treatment and watches Matron reverse it, has its own real theatre process. On the board, Matron's chat uses stock replies and the drug cupboard shows a stand-in refusal, and both say so.

## Put this copy on Fly.io

Needs `fly` 0.5.42 or later, logged in to an organisation with Sprites. `npm run deploy` is the packaged `matron deploy` with a fresh build first.

```sh
cp deploy.example.json deploy.local.json   # then fill in your organisation
npm run deploy -- --dry-run                # see every command first
npm run deploy
```

This makes three Sprites, each with a monthly spend limit, and the grants between them. Keys go into connectors in the Fly.io dashboard and never into a file here.

## Package her

```sh
npm run package                                             # builds release/matron-ward-<version>.tgz
npx --package ./release/matron-ward-0.1.0.tgz matron demo   # try it as a stranger would
```

The version comes from the root `package.json`. Publishing is `npm publish ./release`, by hand.

## Documents

- [Installing Matron](docs/INSTALL.md)
- [Specification](docs/SPEC.md)
- [Build plan](docs/BUILD_PLAN.md)
- [Platform probes](docs/PROBES.md)
