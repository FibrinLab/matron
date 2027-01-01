# Matron

> She runs a ward. Your side projects are the patients.

Each night Matron scores your GitHub repos and picks the sickest. She tries a fix in an isolated theatre, and if it works she opens a pull request. If it makes things worse, she undoes it, proves it's undone and tells you. In the morning there's a handover. She never merges anything.

## Watch a round

Needs Node 24 and Git. No accounts, no keys, and it leaves nothing behind.

```sh
git clone https://github.com/FibrinLab/matron.git
cd matron
npm ci
npm run package
npm install -g ./release/matron-ward-0.1.1.tgz
matron demo
```

GitHub is a stand-in and the treatments are scripted. The tests, the harm and the reversal are real.

## Put her on your own repos

You need a Fly.io account with Sprites, a Claude API key and a second GitHub account for Matron.

```sh
matron init my-ward --repo you/your-repo --org your-fly-org
cd my-ward
matron doctor
matron deploy --dry-run
```

Then follow [docs/INSTALL.md](docs/INSTALL.md), which covers the connectors, the costs and how to remove her.

**She can treat** public Node repos that have a `package-lock.json` and a test script using `node --test`. She can watch and score any public repo with a GitHub Actions workflow. Vitest, Jest, other languages and private repos aren't supported yet.

MIT licensed. A joke about software, not a medical service.
