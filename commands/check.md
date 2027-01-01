---
description: Is it my app, or a service it depends on? Checks before any code is changed.
argument-hint: what stopped working
allowed-tools: mcp__plugin_whose-bug_whose-bug__check_before_editing, mcp__plugin_whose-bug_whose-bug__find_replacement
---

What stopped working: $ARGUMENTS

1. Call `check_before_editing` with those words as `problem`. If there are none, call it without a problem for a general look at every service this project uses.
2. Start your answer with one plain sentence: it's probably this app, it's the named service, or you can't tell yet. Then give the proof, with the incident link or the file and line.
3. Follow the result:
   - **STOP:** change nothing. Say what is down, and offer to look for another service with `find_replacement`.
   - **GO:** read the file and line it names, and say what you think is wrong. Ask before you edit.
   - **ASK:** say what is unclear, and ask one question that would settle it.

If `check_before_editing` isn't available, don't guess and don't check in another way. Say that Whose Bug? needs a Produck key, which `/plugin configure whose-bug@whose-bug` saves, and stop.

Don't edit any file during this command.
