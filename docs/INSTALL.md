# Installing Matron

Matron runs in your own Fly.io organisation, with your own keys. Nobody else is involved, and there's nothing to sign up to.

## 1. Try her first

Needs Node 24 and Git. No accounts and no keys.

```sh
git clone https://github.com/FibrinLab/matron.git
cd matron
npm ci
npm run package
npm install -g ./release/matron-ward-0.1.1.tgz
matron demo
```

She isn't on npm, so `npm run package` builds her into one file and the line after installs it. `0.1.1` is the version in the repo's `package.json`. If npm says you haven't permission to install for everyone, [npm has the fix](https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally).

The demo opens a board at http://localhost:8080 and rehearses a round on three small repos. Add `--port 9000` if 8080 is taken. It has been tested on macOS and Linux, but not on Windows.

## 2. Check your repos are suitable

| | Watch and score | Treat |
|---|---|---|
| Public repo with a GitHub Actions workflow | Yes | |
| ...and a `package-lock.json`, and a test script using `node --test` | Yes | Yes |
| Vitest, Jest or another language | Yes | No |
| Private repo | No | No |

A repo she treats can have up to 500 files and 5 MB of source. Its tests run with no network.

## 3. Get these ready

- **Fly.io:** an organisation with [Sprites](https://fly.io/sprites), and `fly` 0.5.42 or later, logged in with `fly auth login`. Matron uses three Sprites, which is all the Free plan allows, and that plan needs a card.
- **A second GitHub account for Matron.** GitHub doesn't let anyone approve their own pull request, so if she used your account you couldn't approve hers. [GitHub's terms](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service) allow one free machine account beside your own. Sign it up yourself.
- **A Claude API key.** Use a second one, with its own spending limit, if visitors will chat to her on the board.

On each repo:

1. Add a [ruleset](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets) on the default branch that requires a pull request with one approval, and has no bypass.
2. Give Matron's account **Write**. Never make her an admin.
3. Watch the repo on GitHub. When she needs you she opens an issue, and GitHub only tells people who are watching.

## 4. Set up the ward

```sh
matron init my-ward --repo you/one --repo you/two --org your-fly-org
cd my-ward
matron doctor
```

`init` looks at each repo and writes two files. Neither holds a key.

- `ward.config.json` lists the patients and the limits. Edit it whenever you like, then deploy again.
- `deploy.local.json` says where the ward is deployed. It's kept out of Git.

`doctor` can be run at any time and changes nothing. GitHub allows 60 of its requests an hour without a token, and five are used per repo. Set `GITHUB_TOKEN` to raise that.

**Your repos' names and results are shown on the board.** The board is private until you deploy with `--public`.

## 5. Deploy once, then connect

```sh
matron deploy --dry-run   # read what it's going to do
matron deploy
```

That makes the Sprites `matron`, `theatre-1` and `reception`. If your organisation already has different ones with those names, it stops without touching them.

Now add the connectors in the Fly.io dashboard, under **Connectors**. This is the only place your keys go.

1. **GitHub.** Signed in as Matron's account, make a [fine-grained token](https://github.com/settings/personal-access-tokens/new) for just her patients, with Contents, Pull requests and Issues set to read and write, and Actions set to read. Add it as a **Custom API** connector with the base URL `https://api.github.com`. A fine-grained token only reaches repos owned by the account or organisation you choose as its resource owner, so your repos need to be in an organisation that Matron's account belongs to.
2. **Claude.** Add a Claude connector and choose to use an API key.
3. **Claude for visitors.** Optional. The same again with the second key. Without it, the board's chat uses stock replies.

Give Matron each connector's gateway address, which is on its page in the dashboard, then deploy again:

```sh
matron connect --github <address> --claude <address> --visitors <address>
matron deploy
matron check
```

The second deploy limits each connector: GitHub to Matron's Sprite and a short list of paths that doesn't include merging, and each Claude key to its own Sprite. `check` tries everything from the inside, and includes a merge that has to be refused.

## 6. Use her

```sh
matron round                # tonight's round, now
matron deploy --schedule    # a round every night at 03:00
matron deploy --public      # let anyone see the board
```

To see how she behaves with real Claude before you trust her with a repo, run `matron trial patient-sprout --times 3`. She operates on a demo patient that can't be cured, and counts how often she catches the harm and undoes it. It uses your Claude key and never touches GitHub.

### Three theatres at once

Optional. Set `"theatresAtOnce": 3` in `ward.config.json` and deploy again. Matron then copies theatre for a difficult patient, tries three treatments side by side and keeps the safest one.

- It needs a Fly.io plan with room for six Sprites. The Free plan allows three, so leave this at 1 there.
- Matron gets permission to copy and destroy Sprites labelled `theatre`. She gets no other permission from it, so don't put that label on anything of your own.
- Each round costs more, because there are more treatments and more Sprites.

## What it costs

These are estimates from list prices, not measurements: about $0.25 of Claude and under $0.10 of Sprites a round. Each Sprite stops when it reaches $1.50 a month. A round uses at most 200,000 Claude tokens, set by `tokensPerRound`.

Once the board is public, visitors can also start drills: four fixed treatments, or a sum of their own, that Matron gives to a demo patient and then reverses. Drills use no Claude or GitHub, and never touch your repos, but each one wakes two Sprites. There are at most 30 in 24 hours. Their cost hasn't been measured, and a busy day of them counts towards the same $1.50 limits as your nightly round.

## Removing her

```sh
fly sprites destroy matron -o your-fly-org
fly sprites destroy theatre-1 -o your-fly-org
fly sprites destroy reception -o your-fly-org
```

If you used three theatres, check `fly sprites list -o your-fly-org` for copies that are still there. Destroying `matron` deletes her memory for good. Then delete the connectors in the Fly.io dashboard, and revoke her token on GitHub.
