# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues in
`ruslankholost/corporate-insurance-workbench`. Use the `gh` CLI for all operations.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body-file <file>`.
- **Read an issue**: `gh issue view <number> --comments`.
- **List issues**: `gh issue list --state open --json number,title,labels` with `--label` filters as needed.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: `gh issue close <number> --comment "..."`

Run `gh` inside this clone, or pass `-R ruslankholost/corporate-insurance-workbench`.

**PRs as a request surface: no.**

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Run `gh issue view <number> --comments`.

## Blocking between tickets

Use GitHub's native issue dependencies (`blocked_by`). Where they are not available,
put a `Blocked by: #<n>` line at the top of the ticket body.
