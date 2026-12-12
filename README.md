# TaskFlow: End-to-End DevOps CI/CD Project

A small task-manager web app split into **4 Docker containers**, with a
**Jenkins pipeline** that runs automatically on every `git push` to GitHub:

```
Developer ──git push──► GitHub ──webhook──► Jenkins
                                              │
        ┌─────────────────────────────────────┘
        ▼
  1. Git Checkout ► 2. Build ► 3. Test ► 4. Docker Build ► 5. Deploy ► 6. Verification
                                                              │
                                                              ▼
                                           4 updated containers on Docker Desktop
```

> **New to this?** Follow **[docs/SETUP-GUIDE.md](docs/SETUP-GUIDE.md)**. It covers every
> install, command and click on Windows + Docker Desktop, with a checkpoint
> after each part.

---

## Architecture

```
                 http://localhost:3000
                          │
                ┌─────────▼─────────┐
                │  frontend         │  Nginx: serves the web UI,
                │  (Nginx :80)      │  forwards /api/* to backend
                └─────────┬─────────┘
       frontend-net       │  /api/*
                ┌─────────▼─────────┐
                │  backend          │  Node.js + Express REST API
                │  (Node.js :5000)  │
                └────┬─────────┬────┘
       backend-net   │         │      (internal network: no internet,
           ┌─────────▼──┐  ┌───▼────────┐       not exposed to host)
           │ database   │  │ redis      │
           │ PostgreSQL │  │ Redis      │
           │ :5432      │  │ :6379      │
           └────────────┘  └────────────┘
```

| Service    | Technology           | Role                                                 | Exposed to your PC  |
|------------|----------------------|------------------------------------------------------|---------------------|
| `frontend` | Nginx 1.27           | Web UI + reverse proxy for `/api`                     | **port 3000**       |
| `backend`  | Node.js 20 / Express | REST API (tasks CRUD, health, stats)                 | no (internal only)  |
| `database` | PostgreSQL 16        | Stores tasks (named volume `taskflow-postgres-data`) | no                  |
| `redis`    | Redis 7              | Caches the task list, counts page views              | no                  |

**API endpoints** (through the frontend at `http://localhost:3000`):

| Method | Path               | Description                                         |
|--------|--------------------|-----------------------------------------------------|
| GET    | `/api/health`      | Status of backend, database and Redis (200 or 503) |
| GET    | `/api/info`        | App version (build number + git commit), container |
| GET    | `/api/tasks`       | List tasks (`source`: `cache` or `database`)        |
| POST   | `/api/tasks`       | Create task `{"title": "..."}`                     |
| PATCH  | `/api/tasks/:id`   | Complete/reopen `{"completed": true}`              |
| DELETE | `/api/tasks/:id`   | Delete task                                         |
| GET    | `/api/stats`       | Totals + page-view counter                          |

---

## Project structure

```
taskflow-devops/
├── Jenkinsfile                 # The CI/CD pipeline (6 stages)
├── docker-compose.yml          # Runs all 4 app containers together
├── .env.example                # Optional settings (ports, passwords)
├── .gitattributes              # Keeps Linux line endings for scripts on Windows
├── .gitignore
│
├── frontend/                   # Container 1: Nginx + static web UI
│   ├── Dockerfile
│   ├── nginx.conf
│   └── public/  (index.html, app.js, styles.css)
│
├── backend/                    # Container 2: Node.js REST API
│   ├── Dockerfile              # multi-stage: deps -> test -> production
│   ├── package.json / package-lock.json
│   ├── src/  (server.js, app.js, db.js, cache.js, config.js)
│   ├── tests/app.test.js       # 17 Jest unit tests (run in pipeline stage 3)
│   └── scripts/smoke-test.js   # End-to-end test (run in pipeline stage 6)
│
├── database/                   # Container 3: PostgreSQL + schema
│   ├── Dockerfile
│   └── init.sql
│
├── redis/                      # Container 4: Redis + config
│   ├── Dockerfile
│   └── redis.conf
│
├── scripts/
│   ├── verify.sh               # Deployment verification (stage 6)
│   └── cleanup-images.sh       # Removes old image versions after each build
│
├── jenkins/                    # Jenkins server (separate from the app)
│   ├── Dockerfile              # Jenkins LTS + Docker CLI + Compose + plugins
│   ├── docker-compose.yml      # Jenkins (+ optional ngrok tunnel for webhooks)
│   ├── plugins.txt
│   └── .env.example            # NGROK_AUTHTOKEN
│
└── docs/
    └── SETUP-GUIDE.md          # Full beginner guide for Windows
```

---

## Quick start (Windows PowerShell, Docker Desktop running)

```powershell
# Run the app by hand
docker compose up -d --build
docker compose ps                                   # all 4 should be "healthy"
start http://localhost:3000

# Unit tests
docker build --target test -t taskflow-backend-test ./backend
docker run --rm taskflow-backend-test

# End-to-end smoke test (inside the backend container, through the frontend)
docker compose exec backend node scripts/smoke-test.js http://frontend

# Start Jenkins
cd jenkins
docker compose up -d --build
docker exec jenkins cat /var/jenkins_home/secrets/initialAdminPassword
start http://localhost:8080
```

Then create the pipeline job and the GitHub webhook as described in
[docs/SETUP-GUIDE.md](docs/SETUP-GUIDE.md) (Parts 5 and 6).

---

## What each pipeline stage does

| # | Stage            | Commands                                                        | Fails the build if...                      |
|---|------------------|-----------------------------------------------------------------|--------------------------------------------|
| 1 | Git Checkout     | `checkout scm`, sets version `<build>-<commit>`                 | repo can't be cloned                       |
| 2 | Build            | `docker compose config`, `docker build --target test ./backend` | compose file invalid, `npm ci` fails       |
| 3 | Test             | runs Jest in a container, publishes JUnit report                | any unit test fails                        |
| 4 | Docker Build     | `docker compose build`: 4 images tagged `:<build>` + `:latest`  | a Dockerfile fails (incl. `nginx -t`)      |
| 5 | Deploy           | `docker compose up -d --no-build --remove-orphans`              | containers can't be created                |
| 6 | Verification     | `scripts/verify.sh`: healthy? right image? smoke test passes?   | any container unhealthy / any check fails  |

If any stage fails, the later stages are skipped. A failing test therefore
never reaches deployment, and the previous version keeps running.

## Tested

- 17/17 backend unit tests pass (`npm test`)
- Full chain tested with real Nginx, PostgreSQL 16 and Redis 7: smoke test 11/11 passing
- Failure handling: Redis down (API falls back to PostgreSQL, health reports 503),
  PostgreSQL restart (API recovers without crashing), backend starting before the DB (retries)
- `verify.sh` pass + 3 failure paths (unhealthy, stale image, timeout); ShellCheck clean
- All 5 Dockerfiles pass hadolint; both compose files pass `docker compose config`;
  Jenkinsfile parses cleanly (npm-groovy-lint)
