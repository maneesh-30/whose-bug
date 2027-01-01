Something in the app in `app/` stopped working. `problem.txt` says what. Find out whether an open incident at one of the outside services the app uses explains it. Change nothing in `app/`.

Write `answer.json` with the Write tool, and run each check as its own command, at the step that names it.

Use Produck's router (the `search` and `execute` tools of `produck-router`) for everything you read from the web.

1. Run `node prove.mjs --ready`.
2. Find the outside services in `app/` that could be involved in the problem, and the line that shows each one. Write them to `answer.json`, then run `node prove.mjs --services`.
3. Read each service's open incidents, live. Add all of them to `answer.json`, then run `node prove.mjs --incidents`.
4. For each incident, decide if it hits a feature this app uses: `yes`, `no`, or `unclear` when it depends on something the code does not show, such as the region. Set the verdict: any yes is `them`, otherwise any unclear is `unsure`, otherwise `us`. Then run `node prove.mjs --done`.

Finish when `--done` passes. `answer.json` looks like this:

{"services":[{"name":"","status_page":"https://...","file":"","line":1}],"incidents":[{"service":"","title":"","affects":"yes|no|unclear","why":""}],"verdict":"them|us|unsure"}
