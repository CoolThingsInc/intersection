---
name: open-pr
description: Prepare a change to Intersection for review. Use before pushing a branch, opening or updating a pull request, or answering its review.
---

# Open a pull request

1. **Is somebody on it already?** `gh pr list --search "WORDS"` and `gh issue list --search "WORDS"`. Link what is related. Somebody is building the same? Say so before you go on.
2. **Is it one change?** `git diff origin/main...HEAD --stat`. Move unrelated files out. Is it large? Link the issue where it was talked about.
3. **Read the whole diff as a reviewer.** Remove what the task did not need, notes, debug output, and code that is now unused.
4. **Look for what must not become public:** keys, real names, addresses, company names, recorded texts of requests.
5. **Do the parts agree?** Behaviour with `internals/`, `ARCHITECTURE.md` and `docs/`, both languages, the console with its made-up gateway.
6. **Run the checks of the table in [AGENTS.md](../../../AGENTS.md)** after the last edit, on what is committed. For a bug, see its test fail without the fix.
7. **Show the diff to the person you work for** and wait until they have read it. They answer for every line. Push only when they say so.
8. **Fill in the [template](../../../.github/pull_request_template.md).** What changed and why is said in the words of the person who sends it: ask for that sentence, do not write it. Name the checks you ran, with their results, and what you did not check.

The title is written like a commit: imperative, plain words, no prefix, no full stop.

## Answer a review

Read all of it first, inline comments too: `gh api --paginate repos/{owner}/{repo}/pulls/NUMBER/comments`. Fix the cause and look for the same mistake elsewhere. If a remark is wrong, show why with the code. One commit per remark helps; do not rewrite commits that somebody has read. Run the checks again.
