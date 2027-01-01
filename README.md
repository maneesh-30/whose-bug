# Whose Bug?

[![tests](https://github.com/maneesh-30/whose-bug/actions/workflows/test.yml/badge.svg)](https://github.com/maneesh-30/whose-bug/actions/workflows/test.yml)

[![Two answers side by side: us, with the line of code to check, and them](.github/hero.jpg)](https://maneesh-30.github.io/whose-bug/)

**Something broke. Is it your app, or a service it depends on?**

**[Open the demo](https://maneesh-30.github.io/whose-bug/)**. It needs no key and no sign-in. **[Watch the video](https://youtu.be/AaN7oyiymIc)** (1 min 54 s). **[Check your own app](https://whose-bug.onrender.com)** by signing in with GitHub. That site sleeps when idle, so its first load can take about a minute.

Apps today run on other companies: voice, payments, login, databases, AI. When one of them has an outage, people lose hours looking for a bug that isn't there, and coding agents "fix" code that was never broken.

Whose Bug? reads your repository, works out which outside services it uses and for what, checks those services live, and answers **us**, **them** or **can't tell yet**, with the proof.

- **On the website:** sign in with GitHub, choose a repository, and say what broke. It answers out loud.
- **For coding agents:** a tool that Claude Code calls *before* it edits anything. It says STOP, GO or ASK.

**What the [demo page](https://maneesh-30.github.io/whose-bug/) shows:** recorded checks of four small sample apps, with the real steps, answer and voice, and the date they were made. It also lists which of seven big services have an open incident right now. To check your own app, [install the command](#use-it-with-claude-code) or sign in on the [live site](https://whose-bug.onrender.com).

## What makes it different

A status page says *"Deepgram has an incident"*. That isn't an answer. On 1 January 2027 Deepgram had an open incident in its **Voice Agent** product. An app that only uses Deepgram to read text aloud was not affected, so the answer was **us**, and it pointed to the line to look at.

Tools such as [OutageDeck](https://github.com/outagedeck/mcp) already let an agent ask whether a provider is down. We start from your code and work out whether that incident affects you.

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

We then improved the tool and ran it four more times. All four were told STOP, found the outage and changed nothing (31 to 59 s), so it is **7 of 7** in total. We also tried the opposite case, an app whose voice stopped while Deepgram had an open incident that did **not** match. Two runs each way: nobody edited anything. The runs with the tool found the incident and ruled it out, the runs without it never noticed it, and the tool made them slower (48 to 59 s against 35 to 38 s). Files: `bench/results/agent/`. In the first runs the tool still has its first name, `us-or-them`. Repeat it with `node bench/agent.mjs db-restore with 1`.

**Does it read incidents correctly?** We tested it on 27 past incidents from 18 status pages that it had never seen. Each case is a few lines of code and the first notice of a real incident. The scanner works out how the code uses the service, and the tool says whether the incident hits it.

| 27 new incidents | Right | Too careful | Confidently wrong | No reply |
| --- | --- | --- | --- | --- |
| **First run** | **24** | 2 | 1 | 0 |
| Second run, after a scanner fix | 21 | 2 | 3 | 1 |
| Third run, with one more rule | 24 | 1 | 0 | 2 |
| Current version | 25 | 0 | 2 | 0 |

"Too careful" means it said "can't tell" when there was an answer. Of the 8 incidents that really hit the code, it recognised 6, 6, 7 and 7. What to know:

- We chose the cases and wrote the right answers ourselves, and committed them in `bench/fresh.json` before the first run. Only the first row is a clean test, because later changes were made after seeing its results and those of the second run.
- Produck had a failure during the first run, so 15 cases were asked again a minute later. Answers that had arrived were kept.
- The same case can get a different answer on another day, because an AI reads the incident. The service we use for that can also see the web, so for a past incident it sometimes says "this is resolved". Both mistakes in the last row are of that kind.
- An earlier test of 18 cases (`bench/unseen.json`) got 15 right and none wrong, but it caught only 1 of the 3 real outages. That is why we changed the question we ask. Those cases, and the 9 in `bench/incidents.json`, were then used for tuning. Two of those tuning runs, also saved, have one confident mistake each.

Repeat it with `node --env-file=.env bench/incidents.mjs 1 fresh`. Every answer is in `bench/results/`.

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

**Does the saved workflow help?** Yes, most of all on apps it has never seen. Eight broken apps, two runs each way, same model. The right answers were written down before the first run counted here.

<!--RUNS-->
| Task | Saved workflow | Right verdict | Passes our checker | Time, middle (range) | Turns, middle |
| --- | --- | --- | --- | --- | --- |
| **New apps**, only told what broke | No | 3 of 8 | 3 of 8 | 102 s (52 to 125) | 13.5 |
| **New apps**, only told what broke | Yes | 8 of 8 | 6 of 8 | 76 s (52 to 94) | 15 |
| First four apps, only told what broke | No | 7 of 8 | 6 of 8 | 88 s (64 to 186) | 12 |
| First four apps, only told what broke | Yes | 8 of 8 | 8 of 8 | 82 s (61 to 86) | 15 |
| First four apps, every step spelled out | No | 8 of 8 | not graded | 52 s (46 to 66) | 16 |
| First four apps, every step spelled out | Yes | 8 of 8 | 4 of 4 | 132 s (89 to 173) | 18 |
<!--/RUNS-->

**On four new apps the workflow was not recorded on, 8 of 8 runs reached the right verdict with it, against 3 of 8 without.** The middle run was also faster (76 s against 102 s). It **cost about 28% more** ($0.49 against $0.39 each). Without the workflow, the agent blamed the wrong side: it cleared a service that really was failing for that app, blamed one whose problem only hits one phone network, or couldn't decide. We wrote those four answers and committed them (`reuse/expected.json`) before the first run. Two of the runs with the workflow had the right verdict but failed our checker, because they also listed Google, whose status page the checker can't read.

On the first four apps the gain was smaller: 8 of 8 passed our checker, against 6 of 8 without it, at about 31% more cost ($0.46 against $0.35).

**When the task already spelled out every step, the workflow only made runs slower, and about 50% dearer.** There was nothing left for it to add.

What to know before trusting this table:

- It is a small test, and we chose the apps. In `photo-alerts` the right answer is "can't tell". Someone could argue for "them", which is what both runs without the workflow said.
- The workflow spells out some rules that our checker tests, such as how to reach a verdict. The short task does not.
- On the first four apps, both failures without the workflow were on the two apps it was recorded on. Two recording runs, which are not counted, came a few minutes before those answers were written.
- The checker was added part-way through, so 12 of the 16 detailed runs were graded on the verdict only.
- The workflow changed as it was saved again: version 4 or 5 in the detailed runs, 6 in the first short runs, and 8 on the new apps. `produck/` holds version 8.
- The checker reads live incidents. One answer that failed its first grading passed, unchanged, once the checker got a second try at reading a status page. Two runs lost to an internet failure are kept in `reuse/runs/void/`.

Each run is a file in `reuse/runs/`, and `node reuse/table.mjs` rebuilds the table.

## Use it with Claude Code

You need Node 22 or newer and a Produck key. Install it inside Claude Code:

```
/plugin install whose-bug --marketplace maneesh-30/whose-bug
/plugin configure whose-bug@whose-bug
```

The second line saves your Produck key. Restart Claude Code, then type this in any project:

```
/whose-bug:check restoring our database fails
```

It answers *your app*, *their outage* or *can't tell yet*, with the proof. The command never edits a file. You don't have to type it, either: when you say *"Restoring our database fails. Fix it."*, the agent can call the same check by itself.

It gets two tools. Both only read.

- `check_before_editing` says **STOP** (an outage, leave the code alone), **GO** (look in the code, and where) or **ASK** (not enough proof).
- `find_replacement` finds another service for the same job and lists the lines to change.

## Run the website

You need Node 22 or newer. There is nothing to install.

```
cp .env.example .env      # add your Produck key
npm start                 # http://localhost:4321
```

The first time, press **Sign in with GitHub**. The page helps you create a GitHub app that can only read, and saves its keys in `.env` on your computer. `render.yaml` is there if you want to host it. `npm run site` builds the demo page in `docs/`, which needs no server.

To add only the agent tools, without the plugin: `claude mcp add whose-bug --env PRODUCK_API_KEY=your-key -- node /path/to/whose-bug/src/mcp.mjs`.

Other commands: `npm test`, and `npm run check -- owner/repo "what broke"`. A folder on your computer works in place of `owner/repo`.

## Your code stays private

- GitHub access is read only, for the repositories you choose.
- Code is read in memory and never saved. Finding the services is done by plain rules, not by an AI.
- Only service names and short facts such as "calls api.deepgram.com/v1/speak" are sent out. Only common words from an address are kept, so names of workspaces, tables and storage buckets are removed first. The name of a model you trained yourself is removed too.
- Your question isn't sent to any outside service by us. If you speak it, your browser's own speech service turns it into text. The spoken answer goes to a voice service, without file names or line numbers.
- The agent tool never opens a real `.env` file.

## What it can't do

- It can check 64 services. For nine of them (OpenRouter, Razorpay, Algolia, Intercom, PostHog, Datadog, Postmark, Together AI and Neon) it can only read the status page as text. It can then say "all is well" or "can't tell", but not blame them.
- It only blames an outage that fits what you asked about. It also looks at the other services in your code, up to ten in all. If one of those is down, it says so, and the answer is "can't tell yet".
- It doesn't look for planned maintenance, only for open incidents.
- It names eight more that it recognises but can't check, such as Google Gemini and PayPal. If one of those fits your question, the answer is "can't tell yet", never "your side". The same goes for a database when it can't see where it is hosted. Anything else is missed.
- Azure's feed only lists widespread problems, so a small Azure OpenAI problem can be missed.
- It doesn't find bugs in your code. "Us" means no outside cause was found, and where to start looking.
- Status pages can be late. The direct contact catches a service that is completely silent, but not one that answers and gives wrong results.
- The sentence that explains an incident is written by an AI. The verdict itself is worked out by rules in `src/engine.mjs`.
- Very large repositories (over 40 MB packed) are refused.

## How it was made

Built during Quackathon with Claude Code, connected to Produck. The git history was split into commits near the end, so its times don't show when each part was written. The run files carry their own times. Our own earlier project, [Photon](https://github.com/maneesh-30/photon), is a voice app that depends on ten outside services. It inspired this one and was its first test subject. None of its code is in this repository.

A similar project: [is-it-us-or-them](https://github.com/WaylandP/is-it-us-or-them), a self-hosted status dashboard. We came across it while choosing our name, after this was built, and used nothing from it.
