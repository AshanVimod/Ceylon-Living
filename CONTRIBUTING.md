# Making a change

1. Find the task in the [task map](docs/task-map.md). It names the folder to open.
2. Create a branch from `main`: `feature/<task>`, `fix/<problem>` or `docs/<topic>`.
3. Keep to one task per branch.
4. In `frontend/`, run `npm run check`. It checks format, code rules, types and tests.
5. If the change is visible, look at it on phone, tablet and computer sizes.
6. Open a pull request that says what changed and how it was checked.
7. Update the [roadmap](docs/roadmap.md) and the task map if they changed.

## Rules

- Follow the [architecture rules](docs/architecture.md#rules).
- Never commit passwords, keys, `.env` files, bank details or real customer data. This repository is public.
- Write commit messages as short instructions: "Add the WhatsApp number page".
