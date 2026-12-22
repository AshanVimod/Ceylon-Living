# Decisions

Newest last. Add a line when something important is chosen or changed.

| Date       | Decision                                                 | Why                                                                         |
| ---------- | -------------------------------------------------------- | --------------------------------------------------------------------------- |
| 2026-12-22 | One repository with `frontend/`, `backend/` and `docs/`  | Everything is easy to find, and a change to both sides stays together.      |
| 2026-12-22 | Build the frontend first, on sample data                 | The design can be finished and shown before the backend exists.             |
| 2026-12-22 | Keep the existing design unchanged while moving it       | Any difference is a mistake in the move, so it is easy to find.             |
| 2026-12-22 | Group code by task in `features/`                        | One task means one folder to open.                                          |
| 2026-12-22 | Get all data through `services/`                         | The backend can replace the sample data without changing the screens.       |
| 2026-12-22 | Take orders through WhatsApp, with slips checked by hand | A simple way to start selling. See [the plan](features/whatsapp-orders.md). |
