# Claude automation

Four workflows run `anthropics/claude-code-action@v1` on issues and pull requests, authenticated with the `CLAUDE_CODE_OAUTH_TOKEN` repository secret and running on Opus (`--model opus`). Issue and pull request text is untrusted input in all of them.

| Workflow | Trigger | What Claude may do | GitHub identity |
|---|---|---|---|
| `claude-triage.yml` | issue opened by an author without write access | read the issue and the code, return a decision | workflow token, read-only |
| `claude-kick.yml` | `accepted` added, `in-progress` removed, a Claude pull request closed | nothing: no Claude, no secrets, it dispatches the queue | workflow token, `actions: write` |
| `claude-implement.yml` | dispatch from the kick or the previous run; six-hourly schedule | edit files, run the checks, commit to its own branch, open a pull request | Claude GitHub App |
| `claude-review.yml` | every pull request opened, updated, reopened or marked ready | read the diff, post a summary comment and inline comments | workflow token |

**Keep permissions and `--allowedTools` narrow.** No `Bash(*)`, no `Bash(git:*)`, no web tools. Read the action's [security notes](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md) before widening anything.

## Issue triage

A shell step skips issues from maintainers. For everyone else Claude reads the issue with a read-only token and returns `triage-ok`, `needs-info` or `close` (with `duplicate_of` for a duplicate). A separate shell job validates the decision, comments, and labels or closes the issue. Text in an issue can at most pick one of those outcomes and word the comment: it can never add `accepted`.

Reports that treat a rule of the settled authorization model as a gap close with a link to [access-control.md](access-control.md).

## Implementation queue

1. A maintainer labels an issue `accepted`. Only a label added by a user with write access counts.
2. `claude-kick.yml` dispatches the queue. A shell step stops if 3 pull requests labeled `claude-pr` or opened by `claude[bot]` are open. Otherwise it takes the oldest accepted issue without `in-progress` and labels it `in-progress`.
3. The same step freezes the accepted text into a file: title, description, comments from before the label, and later comments by people with write access. Claude reads that file, never the live issue.
4. Claude implements the issue on `claude/issue-<number>-<run id>`, tests first, under CLAUDE.md's rules. It may run only the checks `ci.yml` runs (vitest, Playwright, the SDK suites, the spec hash script) and commit through the action's API commit tool. It never edits `.github/`, a CHANGELOG or a manifest version.
5. A shell step finds the pull request on Claude's branch in this repository (a fork can reuse the branch name), labels it `claude-pr`, assigns it, makes sure it says `Closes #<number>` and thanks the reporter. The run then dispatches the next queue run.

**Changed after acceptance:** an issue whose title or description changed after the label loses `accepted` and gets a comment. Adding the label again approves the current text.

**No pull request:** the issue keeps `in-progress` and gets a comment. Remove the label to requeue it.

**Usage limit reached:** nothing is posted, the issue loses `in-progress`, and the six-hourly schedule picks it up again.

**Off switch:** the queue and the kick run only while the repository variable `CLAUDE_IMPLEMENT_ENABLED` is `true`.

## Pull request review

`pull_request_target`, so the review of a fork pull request has the secret. The workspace root is the base branch, the head is a read-only copy in `pr-head/` without agent instruction files or symlinks, and nothing from the pull request is built or run. Claude follows the `superpowers:requesting-code-review` skill, checks the findings, then posts one summary comment (updated on later pushes) and inline comments for Critical and Important findings.

**Dependency upgrades get a review too.** The scheduled dependency task opens its pull requests under a maintainer's account, so they trigger the review like any other. When a change is mostly manifests and lockfiles, the prompt adds an upgrade checklist: patch, minor or major per package, lockfiles in step with manifests, call sites of breaking upgrades, the `compatibility_date` cap, and the upstream changelogs a maintainer should read.

## Before you enable

Triage and review start as soon as the workflows are on `main`. The queue waits for step 5.

1. **Add the secret.** Run `claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN`. Until then every triage and review run fails at the Claude step.
2. **Install the [Claude GitHub App](https://github.com/apps/claude)** on the repository with Contents, Issues and Pull requests read and write. The App has no workflow permission, so its pull requests cannot change `.github/workflows/`.
3. **Require pull requests on `main`.** The main ruleset blocks only deletion and force pushes. The queue job holds an App token with `contents: write` and runs tests Claude wrote from an issue's text. Code in those tests could push to `main`, which publishes SDKs and releases the app. Add "Require a pull request before merging" to the ruleset. Its Organization admin bypass keeps release commits straight to `main` working.
4. **Protect `pub-v*` tags.** A `pub-v*` tag push publishes the Dart SDK. Add a tag ruleset that restricts creating `pub-v*` to maintainers. The `app-v*`, `npm-v*` and `py-v*` tags trigger nothing, since CI creates them after publishing.
5. **Turn the queue on:** `gh variable set CLAUDE_IMPLEMENT_ENABLED --body true`.

Recommended: in Settings > Actions > General, set the default workflow permissions to read-only and turn off "Allow GitHub Actions to create and approve pull requests". These workflows depend on neither.

## Risks that remain

- **The queue runs code derived from issue text.** The controls: a maintainer reads an issue before accepting it, Claude sees only that accepted text, `main` and release tags are protected (steps 3 and 4), the App cannot touch workflows, and `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` with bubblewrap keeps the OAuth token out of Claude's commands. The App token stays visible to them by design.
- **Review cost has no gate.** Anyone who opens or pushes to a pull request starts a review, bounded by 50 turns, 30 minutes and one run per pull request. If that gets abused, put the `review` job behind an environment with a required reviewer.
- **Triage bursts.** GitHub keeps one pending run per concurrency group, so issues that arrive during one triage run can stay untriaged for a maintainer.
- **Usage-limit detection** reads the wording Claude Code prints for a limit. If that wording changes, a limit shows up as a failed run with a comment on the issue.
- **Untested until on `main`.** `issues`, `schedule` and `pull_request_target` workflows run only from the default branch. Unverified: that `yarn e2e` launches Chromium and `wrangler dev` under the bubblewrap PID namespace. The prompt tells Claude to note it in the pull request body if they cannot start; CI runs the suite either way.
