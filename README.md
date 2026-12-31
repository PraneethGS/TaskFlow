# TaskFlow

TaskFlow is a MERN task management app for keeping personal work visible and moving. It provides account registration and login, a dashboard, and an owner-private task list with priorities, statuses, due dates, search, and filters.

## Problem

Small work items are easy to lose across notes and conversations. TaskFlow keeps tasks, deadlines, and progress in one responsive workspace.

## Features

- JWT registration and login with bcrypt password hashing and protected profile access.
- Passwords are limited to 72 UTF-8 bytes to match bcryptjs input handling.
- Per-user JWT token-version revocation, protected logout, and frontend startup session verification through `/api/auth/me`.
- Task create, edit, delete, status changes, priority, description, and due date.
- Owner-scoped task access, combined search/status/priority/overdue filters, sorting, and pagination.
- Date-only due date display, overdue labels, and quick status changes.
- Dashboard totals, overdue count, and completion summary calculated from the signed-in user's tasks, independent of list filters.
- Responsive React interface with empty/loading/error states and toast feedback.
- Separate liveness and database readiness endpoints.

## Technology and architecture

- **Frontend:** React 19, Vite, React Router, Axios, Lucide, react-hot-toast.
- **Backend:** Node.js, Express, Mongoose, MongoDB Atlas, JWT, bcryptjs, express-validator, express-rate-limit.
- **Architecture:** Vite SPA calls the Express JSON API. The API verifies bearer tokens and scopes task database operations to the token user ID. Mongoose connects before the HTTP server listens.

## Project structure

```text
backend/
  controllers/       Authentication handlers
  middleware/        Authentication and request validation
  models/            User and Task schemas
  routes/            Auth and task API routes
  server.js          API, health endpoints, startup and shutdown
frontend/
  src/App.jsx        Auth screens, workspace, dashboard, task UI
  src/App.css        Responsive application styles
  src/index.css      Global styles
```

## Requirements

- Node.js 20.19+ or 22.12+ (Vite 8 requirement)
- npm
- MongoDB Atlas database or a reachable MongoDB instance

## Setup and run

Open two terminals from the repository root.

### Backend

```powershell
cd backend
Copy-Item .env.example .env
npm install
npm run dev
```

Edit `backend/.env`: set `MONGO_URI` to your database connection string, `JWT_SECRET` to a private random value at least 32 characters long, and `CLIENT_URL` to the frontend origin. Never commit `.env`.

### Frontend

```powershell
cd frontend
Copy-Item .env.example .env
npm install
npm run dev
```

`VITE_API_URL` defaults to `http://localhost:5000/api`. Open the Vite URL printed in the terminal (normally `http://localhost:5173`).

## Environment variables

| Variable | Service | Purpose |
| --- | --- | --- |
| `PORT` | Backend | HTTP port (default `5000`) |
| `MONGO_URI` | Backend | MongoDB connection string |
| `JWT_SECRET` | Backend | Private signing secret, minimum 32 characters |
| `JWT_EXPIRES_IN` | Backend | Token lifetime (default `7d`) |
| `CLIENT_URL` | Backend | Exact allowed browser origin for CORS |
| `VITE_API_URL` | Frontend | API base URL, including `/api` |

Templates are in `backend/.env.example` and `frontend/.env.example`.

## API

All responses use JSON and include `success`. Protected routes require `Authorization: Bearer <token>`.

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/` | Public | API welcome response |
| `GET` | `/api/health/live` | Public | Process liveness |
| `GET` | `/api/health/ready` | Public | Database readiness (503 when disconnected) |
| `POST` | `/api/auth/register` | Public, rate limited | Create account; returns token and safe user |
| `POST` | `/api/auth/login` | Public, rate limited | Authenticate; returns token and safe user |
| `GET` | `/api/auth/me` | Protected | Current user profile |
| `POST` | `/api/auth/logout` | Protected | Revoke the current user's JWTs by incrementing their token version |
| `GET` | `/api/tasks` | Protected | Tasks; supports `page`, `limit` (max 100), `search`, `status`, `priority`, `overdue=true`, and `sort` values `createdAt`, `dueDate`, `priority`, or `title` |
| `GET` | `/api/tasks/summary` | Protected | Unfiltered owner-specific dashboard totals |
| `POST` | `/api/tasks` | Protected | Create task |
| `PATCH` | `/api/tasks/:id` | Protected | Update task fields or status/priority |
| `DELETE` | `/api/tasks/:id` | Protected | Delete task |

Task statuses: `Pending`, `In Progress`, `Completed`. Priorities: `Low`, `Medium`, `High`. Task responses include `title`, `description`, `status`, `priority`, `dueDate`, `owner`, `createdAt`, and `updatedAt`.

## Checks

```powershell
cd frontend
npm test
npm run lint
npm run build
```

Run the backend suite with `cd backend; npm test` and the frontend date utility suite with `cd frontend; npm test`. Both use Node's built-in test runner. Backend route tests use in-memory model stubs, so they never connect to or mutate any MongoDB database. They cover authentication and expiry, bcrypt, validation, task CRUD, owner isolation, sorting, overdue filters, page clamping, summary totals, UTC midnight boundaries, and safe errors. Real MongoDB connection/startup behavior still needs verification with a dedicated test database (see below).

## Screenshots

Application screenshots are stored in `screenshots/`:

![TaskFlow dashboard](screenshots/dashboard.png)

![TaskFlow task list](screenshots/task-list.png)

![TaskFlow login](screenshots/login.png)

## How I Used Code0

### Session 1 — Full-stack code quality and security review/hardening

- **Task given:** Review TaskFlow across authentication, JWT security, bcrypt limits, owner-based task isolation, middleware and error handling, validation, startup/shutdown, and frontend session persistence; fix confirmed issues.
- **Changes implemented:** Strengthened environment validation and bounded graceful shutdown in `backend/server.js`; enforced the 72 UTF-8 byte bcryptjs password limit; added per-user JWT token-version revocation and a protected logout route; added startup `/auth/me` session verification in `frontend/src/App.jsx`.
- **Reported verification:** Backend tests 17/17, frontend tests 2/2, frontend lint and production build passed, and `git diff --check` passed with Windows LF-to-CRLF notices.

### Session 2 — UI/UX and accessibility review

- **Task given:** Improve dashboard hierarchy, task row readability, responsive navigation, dialog keyboard focus handling, retry/error states, and accessibility without changing core task/API workflows.
- **Files modified:** `frontend/src/App.jsx`, `frontend/src/App.css`, and `frontend/src/index.css`.
- **Reported verification:** Frontend tests 2/2, lint, production build, and `git diff --check` passed with Windows LF-to-CRLF notices.
- **Remaining manual browser checks:** Desktop, tablet, and phone layouts; mobile drawer focus, Escape and backdrop dismissal; dialog focus cycling and restoration; and loading, empty, retry, and form-error states.

## Manual verification

1. Start MongoDB and both dev servers, then register a new user and sign in.
2. Create a task with a description, priority, and due date; verify it appears on the dashboard and task list.
3. Change status, edit fields, and delete a task; verify the dashboard counts refresh and deletion asks for confirmation.
4. Use search and status/priority filters, then test the empty state.
5. Try each sort option, page through more than 20 tasks, select overdue-only, and clear filters. Confirm dashboard totals remain unchanged while filters are active and task dates keep the selected calendar day.
6. Register a second account and confirm it cannot see the first account's tasks. For direct API checks, try the first task ID in a request authenticated as the second user; update/delete should return 404.
7. Call `/api/health/live` and `/api/health/ready`; stop MongoDB and confirm readiness returns 503.

## Known limitations

- Automated backend tests use model stubs and do not exercise a live MongoDB server or connection-loss behavior.
- The browser has not been visually inspected at device sizes in this environment; verify the documented mobile and tablet flows before submission.
- Account settings are a placeholder action. The current profile is read-only.
