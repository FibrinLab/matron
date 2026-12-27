# Matron

> She runs a ward. Your side projects are the patients.

Matron is a ward sister for your GitHub repos, built for Fly.io Hack-mas 2026. Each night she scores every repo, treats the sickest in an isolated theatre, reverses anything that makes it worse, and hands over in the morning.

**Status:** a full night round and the ward board work on a laptop. The real Sprites come next.

## Try it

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

In a local round GitHub is a stand-in and the treatments are scripted, not written by Claude. The patients, their tests, the harm, the restore and the four checks that prove it are real. On the board, Matron's chat uses stock replies and the drug cupboard shows a stand-in refusal, and both say so.

## Documents

- [Specification](docs/SPEC.md)
- [Build plan](docs/BUILD_PLAN.md)
