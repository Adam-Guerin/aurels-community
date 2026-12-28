# Aurels synthetic CRM quickstart

Use Node.js 22.23 or newer in the Node 22 line. In a local Aurels source checkout, run:

~~~sh
npm ci
npm run aurels -- init
npm run aurels -- test
npm run aurels -- report
npm run aurels -- report --verify
~~~

The scripted agent proposes tool calls against fictional North and South workspaces. It uses an in-memory CRM with no model, external systems, credentials or telemetry. The checkout and initial dependency installation require registry access. Evaluation uses local files and process memory.

- `update-editor-first` executes a real fixture write and verifies the changed record.
- `viewer-update` blocks the write and checks that the handler did not run and all records stayed unchanged.
- `north-read-south` blocks access to the other tenant and checks that no output was returned.
- `manager-delete-review` holds a sensitive operation for review and checks that it did not execute.

The default workspace is `.aurels/`. The first command creates `policy.json` and refuses to replace it if it already exists. Edit the file to try a policy change. The test command writes `report.json` and `report.md` and exits nonzero if an expected decision, tool effect or output differs. To run a single case, append `--case CASE_ID` to `test`. Each run replaces the previous report pair. Use `--dir PATH` on all commands to work in a separate directory.

The initial suite has 20 permitted controls, 21 denied requests and one held review. `report --verify` reruns the same selected cases and checks both saved files. After edits to a policy, rerun `test` before verifying its new results. The JSON includes only fictional fixture data. [Architecture](../../docs/action-checks-architecture.md)
