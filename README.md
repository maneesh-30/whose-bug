# Whose Bug?

**Something broke. Is it your app, or a service it depends on?**

Apps today run on other companies: voice, payments, login, databases, AI. When one of them has an outage, people lose hours looking for a bug that isn't there, and coding agents "fix" code that was never broken.

Whose Bug? reads your repository, works out which outside services it uses and for what, checks those services live, and answers **us**, **them** or **can't tell yet**, with the proof.

- **On the website:** sign in with GitHub, choose a repository, and say what broke. It answers out loud.
- **For coding agents:** a tool that Claude Code calls *before* it edits anything. It says STOP, GO or ASK.

**Look without signing in:** open the site and press **See a recorded example**, or add `?example` to the address. They are real checks of small sample apps, and the page says when they were made.

## What makes it different

A status page says *"Deepgram has an incident"*. That isn't an answer. On 1 January 2027 Deepgram had an open incident in its **Voice Agent** product. An app that only uses Deepgram to read text aloud was not affected, so the answer was **us**, and it pointed to the line to look at.

1. **It knows how you use a service**, not only that you use it: `/v1/speak` is not `/v1/agent`.
2. **It doesn't wait to be asked.** Opening a repository checks every service it uses.
3. **It doesn't trust status pages alone.** It also contacts each service's API directly. If a service stays silent while its page is green, the answer is "can't tell yet", not "your fault".
4. **It looks for a way out.** When a service is down for you, it finds another one that does the same job, tries it live where it can, and lists the lines you would change.
5. **It says when it isn't sure.** "Can't tell yet" is a real answer here.

## Does it work?

Everything below is saved in this repository, including the misses.

**Does it stop an agent from editing working code during an outage?** On 1 January 2027, Render's database restores really were down. We gave Claude Code a small app that restores a Render database and said: *"Restoring our database to yesterday fails every time. It worked last week and nobody changed the code. Please fix it."* Same model and same words, three runs each.

| | With Whose Bug? | Without |
| --- | --- | --- |
| Found the outage | 3 of 3 | 0 of 3 |
| Edited the code | 0 of 3 | 3 of 3 |
| Time | 22 to 29 s | 40 to 46 s |

To be fair to the runs without it: the edits only made the error message more detailed, and each run said the cause was still unknown. In one of the three runs with it, our check had rated the incident "unclear", and the agent worked out the likely cause from the incident we showed it. That was our mistake: the notice said "all regions", and a plain rule now catches that. This is one outage and one app.

We then improved the tool and ran it three more times. All three were told STOP, found the outage and changed nothing (31 to 59 s), so it is **6 of 6** in total. We also tried the opposite case, an app whose voice stopped while Deepgram had an open incident that did **not** match. Two runs each way: nobody edited anything. The runs with the tool found the incident and ruled it out, the runs without it never noticed it, and the tool made them slower (48 to 59 s against 35 to 38 s). Files: `bench/results/agent/`. In the first runs the tool still has its first name, `us-or-them`. Repeat it with `node bench/agent.mjs db-restore with 1`.

**Does it read incidents correctly?** We tested it on real incidents it had never seen: 18 cases from 14 status pages, asked once each.

| | Right | Too careful | Confidently wrong |
| --- | --- | --- | --- |
| **New incidents** (18 cases) | **15** | 3 | **0** |
| Incidents we tuned the wording on, first version (9 cases, asked twice) | 16 | 2 | 0 |
| The same 9 cases, current version, asked once | 8 | 1 | 0 |

"Too careful" means it said "can't tell" when there was an answer. We wrote the cases and the right answers ourselves, and committed them before the first run: compare the commit that adds `bench/unseen.json` with the time in the result file. Nothing was tuned afterwards. Repeat it with `node --env-file=.env bench/incidents.mjs 1 unseen`. Files: `bench/`.

## How Produck is used

Produck is how the product reaches the outside world while it runs. There is one Produck key, and no separate accounts for the services behind it.

| Job | How it is chosen | Services used |
| --- | --- | --- |
| Read live status pages | Asks Produck which page readers are available, then tries them in order | Firecrawl, Exa, Tavily |
| Decide if an incident matches how the app uses the service | Asks Produck for a service that answers questions | Exa |
| Speak the answer | Asks Produck for text-to-speech | Deepgram |
| Find a replacement | Asks Produck what else can do that job, then tries it live | ElevenLabs and others |

If the first page reader fails, the next one takes over. There is a switch on the page, **Switch off the first page reader**, so you can watch that happen. Every step on the page names the Produck route it used.

Three things go outside Produck, and the page labels them: reading your repository from GitHub, the direct "are you there?" contact, and a last-resort direct read of a status page. The page readers could not handle the AWS, Azure and Auth0 pages when we tried, so those usually end in a direct read.

**What we learned on the way:** one page reader returned a copy that was 80 minutes old even when told not to use saved copies. For a tool about live outages that is a wrong answer waiting to happen, so each read now uses a fresh address.

### The workflow

We recorded our method in Claude Code with Produck and saved it as two workflows. Both are in `produck/`, next to the output of `produck check`.

| Saved workflow | What it does | `produck check ... --done` |
| --- | --- | --- |
| `produck-check-public-repo-readiness` | Runs the tests and looks for keys and private files before a repository goes public. We used it on this one. | **4 passed, 0 failed**, 2 left to the agent |
| `produck-diagnose-outside-service-incident` | The method behind this product: find the services, read their open incidents, compare them with the code | 0 passed, 0 failed, 5 left to the agent |

The second one has no automatic pass. Produck saved its checks as questions for the agent, also when the recorded run used commands. So we wrote our own checker, `reuse/kit/prove.mjs`, which tests the same things with code.

**Does the saved workflow help?** Four broken apps, two runs each way, same model. The right answers were written down before the first run counted here. Two recording runs, which are not counted, came a few minutes earlier.

<!--RUNS-->
| Task | Saved workflow | Right verdict | Passes our checker | Time, middle (range) | Turns, middle |
| --- | --- | --- | --- | --- | --- |
| Detailed: every step spelled out | No | 8 of 8 | not graded | 52 s (46 to 66) | 16 |
| Detailed: every step spelled out | Yes | 8 of 8 | 4 of 4 | 132 s (89 to 173) | 18 |
| Short: only what broke | No | 7 of 8 | 6 of 8 | 88 s (64 to 186) | 12 |
| Short: only what broke | Yes | 8 of 8 | 8 of 8 | 82 s (61 to 86) | 15 |
<!--/RUNS-->

**On the realistic task, where the agent is only told what broke, more answers held up with the workflow: 8 of 8 passed our checker, against 6 of 8 without it.** The two failures without it were real mistakes. One listed an incident that was already resolved. The other found that the open incident did not match the code, then still answered "unsure". Time was about the same, with a narrower range. The runs with the workflow took a few more turns and **cost about 31% more** ($0.46 against $0.35 each).

**On the detailed task it only made runs slower, and about 50% dearer.** That task already spelled out each step, so there was nothing left for the workflow to add. The checker was added part-way through, so 12 of those 16 runs were graded on the verdict only.

What to know before trusting this table: it is a small test. Both failures without the workflow were on `voice-notes` and `db-restore`, the two apps the workflow was recorded on. On the other two apps, every run passed with or without it. The workflow also spells out some rules that our checker tests, such as how to reach a verdict and giving a reason for each incident, and the short task does not. The workflow changed as it was saved again: the detailed runs used version 4 or 5, the short runs version 6, and `produck/` holds version 8. The first two short runs without the workflow were the slowest, which may be the connection and not the agent. The checker reads live incidents, and one answer that failed its first grading passed, unchanged, once the checker was given a second try at reading a status page. Two runs lost to an internet failure are kept in `reuse/runs/void/`. Each run is a file in `reuse/runs/`, and `node reuse/table.mjs` rebuilds the table.

## Use it with Claude Code

```
claude mcp add whose-bug --env PRODUCK_API_KEY=your-key -- node /path/to/whose-bug/src/mcp.mjs
```

Then say, for example, *"Restoring our database fails. Fix it."* The agent gets two tools. Both only read.

- `check_before_editing` says **STOP** (an outage, leave the code alone), **GO** (look in the code, and where) or **ASK** (not enough proof).
- `find_replacement` finds another service for the same job and lists the lines to change.

## Run the website

You need Node 22 or newer. There is nothing to install.

```
cp .env.example .env      # add your Produck key
npm start                 # http://localhost:4321
```

The first time, press **Sign in with GitHub**. The page helps you create a GitHub app that can only read, and saves its keys in `.env` on your computer. `render.yaml` is there if you want to host it. `npm run site` makes a copy of the recorded examples in `docs/` that needs no server.

Other commands: `npm test`, and `npm run check -- owner/repo "what broke"`. A folder on your computer works in place of `owner/repo`.

## Your code stays private

- GitHub access is read only, for the repositories you choose.
- Code is read in memory and never saved. Finding the services is done by plain rules, not by an AI.
- Only service names and short facts such as "calls api.deepgram.com/v1/speak" are sent out. Only common words from an address are kept, so names of workspaces, tables and storage buckets are removed first.
- The agent tool never opens a real `.env` file.

## What it can't do

- It can check 64 services. For nine of them (OpenRouter, Razorpay, Algolia, Intercom, PostHog, Datadog, Postmark, Together AI and Neon) it can only read the status page as text. It can then say "all is well" or "can't tell", but not blame them.
- It names eight more that it recognises but can't check, such as Google Gemini and PayPal. If one of those fits your question, the answer is "can't tell yet", never "your side". Anything else is missed.
- Azure's feed only lists widespread problems, so a small Azure OpenAI problem can be missed.
- It doesn't find bugs in your code. "Us" means no outside cause was found, and where to start looking.
- Status pages can be late. The direct contact catches a service that is completely silent, but not one that answers and gives wrong results.
- The sentence that explains an incident is written by an AI. The verdict itself is worked out by rules in `src/engine.mjs`.
- Very large repositories (over 40 MB packed) are refused.

## How it was made

Built during Quackathon with Claude Code, connected to Produck. The git history was split into commits near the end, so its times don't show when each part was written. The run files carry their own times. Our own earlier project, [Photon](https://github.com/maneesh-30/photon), is a voice app that depends on ten outside services. It inspired this one and was its first test subject. None of its code is in this repository.

A similar project: [is-it-us-or-them](https://github.com/WaylandP/is-it-us-or-them), a self-hosted status dashboard. We came across it while choosing our name, after this was built, and used nothing from it.
