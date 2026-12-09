# Codex Notes

## Windows command behavior

- On this Windows machine, prefer explicit Windows command shims for Flutter and Dart commands from Codex.
- Run Flutter as `flutter.bat ...` rather than bare `flutter ...`.
- Use `dart format ...` for formatting Dart files; do not use `flutter format`.
- Flutter and Dart commands may need SDK, Pub, Gradle, Android, and temp cache access outside the repository. If a Flutter/Dart command hangs or shows sandbox/cache access symptoms, rerun it with escalated permissions instead of retrying the same sandboxed command.

## UI consistency

- New controls get their styling from the shared rules and `:root` variables in `src/viewer.css`. If no variable fits a new color, add one there rather than hard-coding it.
- Use a positively labeled checkbox for on/off settings (for example, "Show shadows"). Use buttons only for actions and tabs.
- Text must meet WCAG AA contrast (4.5:1), and control borders 3:1, against the adjacent background. Disabled controls are exempt.
- Before adding a new pattern, match an existing one: visible labels, heading order (h1 → h2 → h3), spacing, and wording.

## Required workflow for every change

Every change, including documentation and instruction changes, must complete these steps in order:

1. **Zero-context review:** Ask a fresh sub-agent with no inherited conversation history to review the complete pending diff. Give it the repository path and let it inspect the repository, instructions, and changes independently. Resolve actionable findings before continuing; request another review if fixes materially change the implementation.
2. **Verification:** Run the checks appropriate to the final change, including relevant tests and builds, and inspect `git diff --check`. Fix failures before continuing. Documentation-only changes need content and diff checks rather than unrelated application tests.
3. **Commit:** Commit the reviewed and verified changes with a descriptive commit message.
4. **Push:** Push the commit to the intended remote branch and verify that the push succeeded.

Do not report a change as complete until review, verification, commit, and push are finished. If a step is blocked, state the blocker and what remains. Explicit user instructions to stop before committing or pushing take precedence.
