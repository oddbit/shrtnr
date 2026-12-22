# Claude automation

Claude runs on issues and pull requests through `anthropics/claude-code-action@v1`, authenticated with the secret `CLAUDE_CODE_OAUTH_TOKEN` and running on Opus. Triage and review are the shared workflows of [oddbit/actions](https://github.com/oddbit/actions), called from `agent-triage.yml` and `agent-review.yml`: this repository holds their triggers and the prompts in `.github/agent/`, and that repository's README says how they work. The implementation queue is this repository's own. Issue and pull request text is untrusted input in all of them.

| Workflow | Trigger | What Claude may do | GitHub identity |
|---|---|---|---|
| `agent-triage.yml` | every new issue and comment, a daily sweep | read the issue and the code, write a verdict and a comment to files | workflow token, read-only |
| `claude-kick.yml` | `accepted` added, `in-progress` removed from an open issue, a Claude pull request closed | nothing: no Claude, no secrets, it dispatches the queue | workflow token, `actions: write` |
| `claude-implement.yml` | dispatch from the kick or the previous run; six-hourly schedule | edit files and run the checks; a shell job commits and opens the pull request | workflow token, read-only, for Claude; Claude GitHub App for the shell job |
| `claude-done.yml` | an issue labeled `in-progress` closed | nothing: no Claude, no secrets, it removes `in-progress` | workflow token, `issues: write` |
| `agent-review.yml` | a pull request from this repository's own branches opened ready, marked ready, or labeled `review` | read the diff, write the review to a file | Claude GitHub App |

**Keep permissions and `--allowedTools` narrow.** No `Bash(*)`, no `Bash(git:*)`, no web tools. Read the action's [security notes](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md) before widening anything.

## Issue triage

Runs for every new issue and comment, whoever wrote it. Claude reads with the workflow's read-only token and writes a verdict and a comment; a shell job applies them: `ready`, `needs-info`, `needs-decision`, `not-an-issue` (explained and closed as not planned) or `duplicate` (closed with a link to the original). It can never add `accepted`. Text in an issue can at most pick one of those verdicts and word the comment. At most 30 runs a day start from issues and comments (the variable `TRIAGE_MAX_PER_DAY`); the daily sweep takes what was left.

`.github/agent/triage-prompt.md` says when a report is not an issue. Reports that treat a rule of the settled authorization model as a gap close with a link to [access-control.md](access-control.md). A duplicate is closed with the label `duplicate` and a link to the issue that covers it; the number is checked before anything is closed.

## Implementation queue

Three jobs, so no write token shares a job with code Claude wrote:

| Job | Runs | Token |
|---|---|---|
| `pick` | shell | workflow token, `issues: write` |
| `implement` | Claude and the checks it runs | workflow token, `contents: read` |
| `publish` | shell, nothing from the repository | Claude GitHub App, revoked when the step ends |

1. A maintainer labels an issue `accepted`. Only a label added by a user with write access counts.
2. `claude-kick.yml` dispatches the queue. `pick` stops if 3 pull requests labeled `claude-pr` or opened by `claude[bot]` are open. Otherwise it takes the oldest accepted issue without `in-progress` and labels it `in-progress`.
3. `pick` freezes the accepted text into a file, from one GraphQL read: the rendered title and description (hidden HTML comments are not in it), comments from before the label, and later comments by people with write access.
4. `implement` runs Claude on that file, tests first, under CLAUDE.md's rules. It may run only the checks `ci.yml` runs (vitest, Playwright, the SDK suites, the spec hash script). It hands over a patch, a commit message and the pull request text. It never edits `.github/`, a CHANGELOG or a manifest version.
5. `publish` applies the patch as data and refuses one that touches `.github/` or adds a symlink or submodule. It commits through the API as the Claude GitHub App, opens the pull request with `claude-pr`, an assignee and `Closes #<number>`, and thanks the reporter. The run then dispatches the next queue run.

**Changed after acceptance:** an issue whose title or description changed after the label, or in the same second, loses `accepted` and gets a comment. Adding the label again approves the current text.

**No pull request:** the issue keeps `in-progress` and gets a comment. Remove the label to requeue it. That run is red and does not start the next issue: if the cause is the workflow and not the issue, the next one would end the same way. The schedule or the next event starts the queue again.

**Issue closed:** `claude-done.yml` removes `in-progress`, so a merged pull request leaves no stale label. While the issue is open the label stays, because it is what keeps the queue from picking the issue again: a pull request closed without merging leaves its issue open and `in-progress`. Remove the label to requeue it, or close the issue. Reopening a closed issue that is still `accepted` puts it back in the queue.

**Usage limit reached:** nothing is posted, the issue loses `in-progress`, and the six-hourly schedule picks it up again.

**Off switch:** the queue and the kick run only while the repository variable `CLAUDE_IMPLEMENT_ENABLED` is `true`.

## Pull request review

Reviews pull requests from this repository's own branches, when opened ready, marked ready, or labeled `review`. Not on every push, and never a fork's: a maintainer reviews those. Claude writes the review to a file and a shell step posts it. `.github/agent/review-prompt.md` holds what a review checks here, the upgrade checklist for dependency pull requests included. To have a pull request reviewed again, add the label `review`; `no-review` keeps the reviewer off.

## Before you enable

Triage and review start as soon as the workflows are on `main`. The queue waits for step 5.

1. **The secret.** `CLAUDE_CODE_OAUTH_TOKEN` is an organization secret. A fork sets its own: `claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN`. Until then every triage and review run fails at the Claude step.
2. **Install the [Claude GitHub App](https://github.com/apps/claude)** on the repository with Contents, Issues and Pull requests read and write. The App has no workflow permission, so its pull requests cannot change `.github/workflows/`.
3. **Require pull requests on `main`.** The main ruleset blocks only deletion and force pushes. The queue job holds an App token with `contents: write` and runs tests Claude wrote from an issue's text. Code in those tests could push to `main`, which publishes SDKs and releases the app. Add "Require a pull request before merging" to the ruleset. Its Organization admin bypass keeps release commits straight to `main` working.
4. **Protect `pub-v*` tags.** A `pub-v*` tag push publishes the Dart SDK. Add a tag ruleset that restricts creating `pub-v*` to maintainers. The `app-v*`, `npm-v*` and `py-v*` tags trigger nothing, since CI creates them after publishing.
5. **Turn the queue on:** `gh variable set CLAUDE_IMPLEMENT_ENABLED --body true`.

Recommended: in Settings > Actions > General, set the default workflow permissions to read-only and turn off "Allow GitHub Actions to create and approve pull requests". These workflows depend on neither.

## Risks that remain

- **The queue runs code derived from issue text.** The controls: a maintainer reads an issue before accepting it, Claude sees only that accepted text, the job that runs Claude's code holds only a read-only token, `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` with bubblewrap (required) keeps the OAuth token out of Claude's commands, and the publish job refuses workflow changes and symlinks. `main` and release tags still need protecting (steps 3 and 4) against any other path to a write token.
- **The API commit drops the executable bit.** A file Claude makes executable lands as a regular file; the publish job warns about it.
- **Review cost.** Only people who can push a branch here start a review, once per pull request unless it is labeled `review` again.
- **Triage bursts.** Triage stops starting from issues and comments after `TRIAGE_MAX_PER_DAY` runs in a day; those issues wait for the daily sweep.
- **Usage-limit detection** reads the wording Claude Code prints for a limit. If that wording changes, a limit shows up as a failed run with a comment on the issue.
- **Untested until on `main`.** `issues` and `schedule` workflows run only from the default branch. Unverified: that `yarn e2e` launches Chromium and `wrangler dev` under the bubblewrap PID namespace, and that the publish job's App token exchange (the same request the action makes, read from its source) succeeds from a shell step. The prompt tells Claude to note it in the pull request body if they cannot start; CI runs the suite either way.
