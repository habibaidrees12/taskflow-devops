# Complete Setup Guide (Windows + Docker Desktop)

This guide takes you from an empty Windows PC to a working CI/CD pipeline:

**you push code to GitHub → Jenkins builds, tests and deploys the 4 containers automatically.**

Do the parts in order. Each part ends with a **✅ Checkpoint**. Don't move on
until the checkpoint passes; every later part depends on the earlier ones.

| Part | What you do                                      | Time   |
|------|--------------------------------------------------|--------|
| 1    | Install WSL 2, Docker Desktop, Git               | 30 min |
| 2    | Run the app by hand (proves the containers work) | 10 min |
| 3    | Push the project to GitHub                       | 10 min |
| 4    | Start Jenkins in Docker                          | 15 min |
| 5    | Create the Jenkins pipeline job, first build     | 10 min |
| 6    | Connect GitHub to Jenkins with a webhook         | 15 min |
| 7    | Test full automation: push → auto deploy         | 10 min |
| 8    | Everyday commands + troubleshooting              | —      |

> **About the commands:** every command is for **Windows PowerShell**. Open it by
> pressing the **Start** key, typing `PowerShell` and pressing Enter. Lines that
> start with `#` are comments; you don't need to type them.

---

## Key ideas in 1 minute

- **Docker image**: a packaged app (code + everything it needs). Built from a `Dockerfile`.
- **Container**: a running copy of an image. This project runs 4 of them.
- **Docker Compose**: starts several containers together from one file (`docker-compose.yml`), including their networks, volumes and settings.
- **Jenkins**: an automation server. It reads the `Jenkinsfile` and runs its stages.
- **Webhook**: GitHub calls a Jenkins URL whenever you push, saying "new code, start a build".
- **ngrok**: Jenkins runs on your PC, which GitHub can't reach. ngrok gives your Jenkins a temporary public HTTPS address so GitHub can.

How it fits together on your PC:

```
 Your Windows PC
 ┌─────────────────────────────────────────────────────────────────┐
 │ Docker Desktop                                                  │
 │                                                                 │
 │  ┌──────────┐  docker.sock   ┌────────────────────────────────┐ │
 │  │ Jenkins  │ ─────────────► │ TaskFlow app (4 containers)    │ │
 │  │ :8080    │  builds/deploys│ frontend backend database redis│ │
 │  └────▲─────┘                └────────────────────────────────┘ │
 │       │                                                         │
 │  ┌────┴─────┐                                                   │
 │  │ ngrok    │◄──── https://xxxx.ngrok-free.app ◄──── GitHub     │
 │  └──────────┘                                   (webhook)       │
 └─────────────────────────────────────────────────────────────────┘
```

Jenkins runs in a container and controls Docker Desktop through the
"Docker socket" (`/var/run/docker.sock`). So when Jenkins runs `docker compose
up`, the app containers start on your Docker Desktop, right next to Jenkins.

---

## Part 1: Install the tools

### 1.1 Check your PC

- Windows 10 (version 22H2) or Windows 11, 64-bit
- At least 8 GB RAM (16 GB is more comfortable)
- About 15 GB free disk space
- Virtualization enabled: open **Task Manager → Performance → CPU** and check that
  **Virtualization: Enabled** is shown. If it says Disabled, enable *Intel VT-x* /
  *AMD-V / SVM* in your BIOS settings (search for your laptop model + "enable virtualization").

### 1.2 Install WSL 2 (Linux inside Windows, which Docker Desktop uses)

Open PowerShell **as Administrator** (right-click PowerShell → *Run as administrator*):

```powershell
wsl --install
```

**Restart your PC** when it finishes. After the restart a Ubuntu window may open
and ask for a username/password. Choose any; you won't need them for this project.

Check:

```powershell
wsl --status
# Should show: Default Version: 2
```

If it shows version 1, run `wsl --set-default-version 2`.

### 1.3 Install Docker Desktop

1. Download from **https://www.docker.com/products/docker-desktop/** → *Download for Windows*.
2. Run the installer. Keep **"Use WSL 2 instead of Hyper-V"** ticked.
3. Restart if asked, then start **Docker Desktop** from the Start menu. Accept the terms.
   (Signing in to a Docker account is optional.)
4. Wait until the bottom-left of Docker Desktop shows **Engine running** (green).
5. Recommended: Docker Desktop → ⚙ **Settings → General** → tick
   **"Start Docker Desktop when you sign in to your computer"**.

Check in a **new** PowerShell window:

```powershell
docker --version
docker compose version
docker run --rm hello-world
```

The last command should print **"Hello from Docker!"**.

### 1.4 Install Git

1. Download from **https://git-scm.com/download/win** and run the installer.
2. The defaults are fine. Make sure **"Git Credential Manager"** stays selected;
   it handles GitHub sign-in for you.

Then tell Git who you are (use your own name and the email of your GitHub account):

```powershell
git --version
git config --global user.name  "Your Name"
git config --global user.email "you@example.com"
git config --global init.defaultBranch main
```

### 1.5 Create the accounts you need

- **GitHub**: https://github.com/signup (free)
- **ngrok**: https://dashboard.ngrok.com/signup (free; needed in Part 6)

### 1.6 Optional: a code editor

**Visual Studio Code**: https://code.visualstudio.com/ (makes editing files easier).

### ✅ Checkpoint 1

```powershell
docker run --rm hello-world   # prints "Hello from Docker!"
git --version                 # prints a version
```

---

## Part 2: Run the app by hand

Before automating anything, prove that the 4 containers build and work together.

### 2.1 Put the project in a simple folder

Unzip the project so that you have **`C:\devops\taskflow-devops`** with
`docker-compose.yml` and `Jenkinsfile` directly inside it. (Avoid OneDrive
folders and paths with spaces.)

```powershell
cd C:\devops\taskflow-devops
dir
# You should see: backend, database, docs, frontend, jenkins, redis, scripts,
#                 docker-compose.yml, Jenkinsfile, README.md ...
```

### 2.2 (Optional) Create your settings file

The project works with built-in defaults. To change ports or passwords:

```powershell
Copy-Item .env.example .env
notepad .env
```

`.env` is in `.gitignore`, so your passwords are never pushed to GitHub.

### 2.3 Build and start all 4 containers

```powershell
docker compose up -d --build
```

What happens:
- `--build` builds an image from each service's `Dockerfile` (the first build downloads base images and takes a few minutes).
- `-d` ("detached") runs the containers in the background.
- Compose creates 2 networks (`taskflow-frontend-net`, `taskflow-backend-net`) and 2 volumes (database and Redis data).
- Containers start in the right order thanks to `depends_on` + healthchecks:
  **database + redis → backend → frontend**.

### 2.4 Check the containers

```powershell
docker compose ps
```

Wait until all 4 show **`(healthy)`** in the STATUS column (about 30 seconds;
re-run the command to refresh):

```
NAME                IMAGE                      STATUS                    PORTS
taskflow-backend    taskflow-backend:latest    Up 40 seconds (healthy)   5000/tcp
taskflow-database   taskflow-database:latest   Up 51 seconds (healthy)   5432/tcp
taskflow-frontend   taskflow-frontend:latest   Up 29 seconds (healthy)   0.0.0.0:3000->80/tcp
taskflow-redis      taskflow-redis:latest      Up 51 seconds (healthy)   6379/tcp
```

Only the frontend has a host port (3000). The backend, database and Redis can
only be reached inside Docker's networks, which is the secure setup.

### 2.5 Use the app

Open **http://localhost:3000** in your browser.

- The **Services** panel should show 4 green dots and "all systems operational".
- Add a task, tick it, delete it.
- Refresh twice: the badge switches between **"served from PostgreSQL"** and
  **"served from Redis cache"**. That's the cache working.

### 2.6 Run the automated tests by hand

These are the same tests Jenkins will run.

```powershell
# Unit tests (17 tests, inside a container)
docker build --target test -t taskflow-backend-test ./backend
docker run --rm taskflow-backend-test
```

Expected ending: `Tests: 17 passed, 17 total`.

```powershell
# End-to-end smoke test through the frontend
docker compose exec backend node scripts/smoke-test.js http://frontend
```

Expected ending: `SMOKE TEST PASSED`.

### 2.7 Useful commands while exploring

```powershell
docker compose logs -f backend        # live logs of one service (Ctrl+C to stop)
docker compose logs --tail=50         # last 50 lines of all services
docker compose restart backend        # restart one service
docker compose down                   # stop and remove containers (data is kept)
docker compose down -v                # ...and also delete the database/Redis data
```

### ✅ Checkpoint 2

- `docker compose ps` shows 4 containers **(healthy)**
- http://localhost:3000 works
- Unit tests: **17 passed**, smoke test: **SMOKE TEST PASSED**

You can leave the app running. Jenkins will take over and update these same
containers (same project name `taskflow`).

---

## Part 3: Push the project to GitHub

### 3.1 Create an empty repository

1. Go to **https://github.com/new**
2. **Repository name:** `taskflow-devops`
3. **Public** (simplest: Jenkins can read it without a password. For Private, see 5.3.)
4. Do **not** tick "Add a README", ".gitignore" or "license" (the repo must be empty).
5. Click **Create repository**. Keep the page open; you need its URL:
   `https://github.com/YOUR-USERNAME/taskflow-devops.git`

### 3.2 Push the code

In PowerShell, inside the project folder (replace `YOUR-USERNAME`):

```powershell
cd C:\devops\taskflow-devops
git init -b main
git add .
git commit -m "Initial commit: TaskFlow 4-service app with Jenkins CI/CD"
git remote add origin https://github.com/YOUR-USERNAME/taskflow-devops.git
git push -u origin main
```

The first push opens a browser window to sign in to GitHub (Git Credential
Manager). Approve it; future pushes won't ask again.

> **Why `.gitattributes` matters:** Windows Git normally converts line endings
> to Windows style (CRLF). Linux containers can't run shell scripts with CRLF
> endings. The included `.gitattributes` forces Linux endings (LF) for scripts
> and configs, so the pipeline works no matter what.

### ✅ Checkpoint 3

Refresh the GitHub page. You should see all folders (`backend`, `frontend`,
`jenkins`, …) and the `Jenkinsfile`.

---

## Part 4: Start Jenkins

Jenkins runs in its own container. The image (`jenkins/Dockerfile`) adds the
Docker CLI, Docker Compose and the needed plugins (Git, GitHub, Pipeline, Stage
View, JUnit, Timestamper) to the official Jenkins image.

### 4.1 Build and start Jenkins

```powershell
cd C:\devops\taskflow-devops\jenkins
docker compose up -d --build
```

This takes 3–5 minutes the first time. Check it's running:

```powershell
docker compose ps
docker logs jenkins --tail 20
```

Wait until the log shows **"Jenkins is fully up and running"**.

### 4.2 Unlock Jenkins

Get the one-time admin password:

```powershell
docker exec jenkins cat /var/jenkins_home/secrets/initialAdminPassword
```

1. Open **http://localhost:8080**
2. Paste the password → **Continue**
3. Click **Install suggested plugins** and wait. (Our plugins are already
   installed; this adds the standard ones.)
4. **Create First Admin User**: fill in username, password, name, email →
   **Save and Continue**. Remember this login.
5. **Instance Configuration**: leave `http://localhost:8080/` → **Save and Finish** →
   **Start using Jenkins**.

### 4.3 Check that Jenkins can control Docker

```powershell
docker exec jenkins docker ps
docker exec jenkins docker compose version
```

The first command should list your containers (including `jenkins` and the 4
`taskflow-*` containers). This proves the Docker socket connection works.

### ✅ Checkpoint 4

- http://localhost:8080 shows the Jenkins dashboard and you can log in
- `docker exec jenkins docker ps` lists containers (no "permission denied")

---

## Part 5: Create the pipeline job and run the first build

### 5.1 Create the job

1. Jenkins dashboard → **+ New Item**
2. **Name:** `taskflow-pipeline` → select **Pipeline** → **OK**
3. In the configuration page:

   **General**
   - Tick **GitHub project** → *Project url*: `https://github.com/YOUR-USERNAME/taskflow-devops/`

   **Triggers** (called *Build Triggers* in older versions)
   - Tick **GitHub hook trigger for GITScm polling**
     (this lets the webhook start builds)

   **Pipeline**
   - *Definition*: **Pipeline script from SCM**
   - *SCM*: **Git**
   - *Repository URL*: `https://github.com/YOUR-USERNAME/taskflow-devops.git`
   - *Credentials*: **- none -** (public repo)
   - *Branch Specifier*: `*/main`
   - *Script Path*: `Jenkinsfile`
   - Leave *Lightweight checkout* ticked

4. Click **Save**.

### 5.2 Run the first build by hand

Click **Build Now** (left menu). This first manual build is required: it is
when Jenkins reads the `Jenkinsfile` and registers the GitHub trigger.

Watch it: click the build (**#1**) → **Console Output**, or look at the
**Stage View** on the job page. You'll see the 6 stages run:

```
1. Git Checkout   -> Commit: a1b2c3d | Author: You | Message: Initial commit...
2. Build          -> docker-compose.yml is valid ... building test image
3. Test           -> Tests: 17 passed, 17 total
4. Docker Build   -> taskflow-frontend 1, taskflow-backend 1, taskflow-database 1, taskflow-redis 1
5. Deploy         -> Container taskflow-backend  Recreated ... Started
6. Verification   -> OK database/redis/backend/frontend healthy
                     OK each container runs taskflow-<service>:1
                     SMOKE TEST PASSED
                     Deployment verified: all 4 services are up and working
Finished: SUCCESS
```

The first build takes a few minutes; later builds are much faster thanks to
Docker's layer cache. The test results also appear under the build's **Tests**
tab.

Open **http://localhost:3000**. The **Deployment** panel now shows
**Frontend build / Backend build: `1-<commit>`**: version 1 deployed by Jenkins.

### 5.3 Only if your repository is Private

Jenkins needs a token to read a private repo:

1. GitHub → your picture → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**
2. *Repository access*: **Only select repositories** → `taskflow-devops`
3. *Permissions → Repository permissions → Contents*: **Read-only**
4. Generate and copy the token.
5. Jenkins → **Manage Jenkins → Credentials → System → Global credentials → + Add Credentials**
   - *Kind*: **Username with password**
   - *Username*: your GitHub username
   - *Password*: the token
   - *ID*: `github-token` → **Create**
6. In the job's configuration (5.1), select this credential under *Credentials*.

### ✅ Checkpoint 5

- Build **#1** is green (**SUCCESS**) with all 6 stages passed
- http://localhost:3000 shows build `1-xxxxxxx` in the Deployment panel

---

## Part 6: Connect GitHub to Jenkins (webhook)

GitHub must be able to reach Jenkins. `localhost:8080` only exists on your PC,
so we use **ngrok** to create a public HTTPS address that forwards to Jenkins.
The ngrok container is already defined in `jenkins/docker-compose.yml`.

### 6.1 Add your ngrok token

1. Sign in at https://dashboard.ngrok.com → **Your Authtoken** → copy it.
2. In PowerShell:

```powershell
cd C:\devops\taskflow-devops\jenkins
Copy-Item .env.example .env
notepad .env
```

3. Replace `paste-your-ngrok-authtoken-here` with your token. Save and close Notepad.

### 6.2 Start the tunnel

```powershell
docker compose --profile tunnel up -d
```

Get your public URL:

```powershell
(Invoke-RestMethod http://localhost:4040/api/tunnels).tunnels[0].public_url
```

It looks like `https://abcd-1234.ngrok-free.app`. You can also see it on the
ngrok dashboard at http://localhost:4040.

Test it: open that URL in your browser. You should get the Jenkins login page
(ngrok may first show a "You are about to visit…" notice; click **Visit Site**).

### 6.3 Tell Jenkins its public URL (recommended)

Jenkins → **Manage Jenkins → System** → *Jenkins Location* → **Jenkins URL** →
paste your ngrok URL with a slash at the end, e.g. `https://abcd-1234.ngrok-free.app/` → **Save**.

### 6.4 Add the webhook on GitHub

1. Your repository on GitHub → **Settings → Webhooks → Add webhook**
2. Fill in:
   - **Payload URL**: your ngrok URL + `/github-webhook/`
     e.g. `https://abcd-1234.ngrok-free.app/github-webhook/`
     ⚠ The **slash at the end** is required.
   - **Content type**: `application/json`
   - **Secret**: leave empty
   - **SSL verification**: Enable
   - **Which events?** **Just the push event**
   - **Active**: ticked
3. **Add webhook**

GitHub immediately sends a test "ping". Open the webhook → **Recent Deliveries**:
it should show a green ✔ with response **200**.

### ✅ Checkpoint 6

- The webhook's Recent Deliveries shows a green ✔ / **200**

> **Note on ngrok URLs:** if your ngrok URL changes (for example after a restart
> on some free plans), update the webhook's Payload URL and the Jenkins URL. Your
> ngrok dashboard shows whether your account has a fixed (static) domain.

---

## Part 7: Test full automation

This is the goal of the project: change code → `git push` → everything else is automatic.

### 7.1 Make a visible change

Open `frontend\public\index.html` in VS Code or Notepad and change the subtitle:

```html
<p class="subtitle">4-container app deployed by Jenkins CI/CD</p>
```
to
```html
<p class="subtitle">Deployed automatically on every git push!</p>
```

### 7.2 Commit and push

```powershell
cd C:\devops\taskflow-devops
git add .
git commit -m "Update subtitle to test the webhook"
git push
```

### 7.3 Watch it happen

1. Within a few seconds a new build (**#2**) starts in Jenkins **by itself**.
   Its page says *"Started by GitHub push by YOUR-USERNAME"*.
2. It runs all 6 stages.
3. When it's green, refresh **http://localhost:3000**: the new subtitle is
   there, and the Deployment panel shows build `2-<new commit>`.

That's the complete flow:

```
git push → GitHub webhook → ngrok → Jenkins → Checkout → Build → Test
        → Docker Build → Deploy → Verification → new version live
```

### 7.4 See the safety net: a failing test blocks deployment

1. Open `backend\tests\app.test.js` and change one expectation, e.g. in the test
   `"rejects a missing title"` change `toBe(400)` to `toBe(401)`.
2. Commit and push:

   ```powershell
   git add .
   git commit -m "Break a test on purpose"
   git push
   ```

3. Jenkins build **#3** fails at **3. Test** (red). Stages 4–6 are **skipped**,
   so nothing is deployed and http://localhost:3000 keeps running build 2.
   The build's **Tests** tab shows exactly which test failed.
4. Fix it again (`toBe(400)`), commit and push; build **#4** is green and deploys.

### ✅ Checkpoint 7 (final)

- A push starts a build **without clicking anything** in Jenkins
- Successful builds update http://localhost:3000 (build number changes)
- A failing test stops the pipeline before deployment

🎉 You have a working CI/CD pipeline.

---

## Part 8: Everyday commands and troubleshooting

### Everyday commands

| Task                                 | Command (PowerShell)                                                  |
|--------------------------------------|-----------------------------------------------------------------------|
| App status                           | `cd C:\devops\taskflow-devops; docker compose ps`                      |
| App logs                             | `docker compose logs -f backend`                                       |
| Stop the app                         | `docker compose down`                                                  |
| Stop the app + delete its data       | `docker compose down -v`                                               |
| Start/stop Jenkins                   | `cd jenkins; docker compose start` / `docker compose stop`            |
| Start Jenkins + tunnel               | `cd jenkins; docker compose --profile tunnel up -d`                    |
| Current ngrok URL                    | `(Invoke-RestMethod http://localhost:4040/api/tunnels).tunnels[0].public_url` |
| Jenkins logs                         | `docker logs -f jenkins`                                               |
| List app images & versions           | `docker image ls "taskflow-*"`                                         |
| Free disk space                      | `docker system prune` (removes stopped containers and unused images)  |

After restarting your PC: start Docker Desktop. Jenkins, the tunnel and the app
containers restart automatically (`restart: unless-stopped`). If the ngrok URL
changed, update the webhook (Part 6.4).

### Troubleshooting

| Problem | Cause and fix |
|---|---|
| `docker: command not found` / `error during connect` | Docker Desktop isn't running. Start it and wait for **Engine running**. |
| `Bind for 0.0.0.0:3000 failed: port is already allocated` | Another program uses port 3000. Create `.env` (Part 2.2) and set `FRONTEND_PORT=3001`, then use http://localhost:3001. For 8080 (Jenkins), change `"8080:8080"` to `"8081:8080"` in `jenkins/docker-compose.yml`. |
| Container stuck at `(health: starting)` or `(unhealthy)` | `docker compose logs <service>` shows why. Common: you changed `DB_PASSWORD` after the database was first created. The password is stored in the volume; run `docker compose down -v` (deletes data) and start again. |
| Jenkins: `permission denied ... /var/run/docker.sock` | Jenkins must run as root (already set with `user: root` in `jenkins/docker-compose.yml`). Recreate it: `cd jenkins; docker compose up -d --force-recreate`. |
| Jenkins: `No such DSL method 'githubPush'` | GitHub plugin missing. **Manage Jenkins → Plugins → Available** → install **GitHub**, restart Jenkins. |
| Webhook delivery shows **404** | Payload URL is missing `/github-webhook/` or the trailing `/`. |
| Webhook delivery fails with a timeout / ngrok error | Tunnel not running or URL changed. Check `docker ps` for `jenkins-ngrok`, get the current URL (6.2) and update the webhook. |
| Webhook delivery is **200** but no build starts | (1) Run one build manually first (5.2). (2) Tick **GitHub hook trigger for GITScm polling** in the job. (3) The job's *Repository URL* must match the GitHub repo exactly. |
| `/usr/bin/env: 'bash\r': No such file or directory` | Windows line endings got into a script. Make sure `.gitattributes` is committed, then run: `git add --renormalize .; git commit -m "Fix line endings"; git push` |
| Stage **3. Test** fails | A unit test failed: the pipeline is doing its job. Open the build's **Tests** tab or Console Output, fix the code, push again. |
| Stage **6. Verification** fails | The log shows which check failed, followed by container logs. Fix and push; the previous build's images still exist, so nothing is lost. |
| Docker Desktop uses too much memory | Create `C:\Users\<you>\.wslconfig` with `[wsl2]` and `memory=6GB` on the next line, then run `wsl --shutdown` and restart Docker Desktop. |
| Can't use ngrok at all (e.g. blocked network) | Fallback: in the job configuration tick **Poll SCM** with schedule `H/2 * * * *`. Jenkins then checks GitHub every 2 minutes and builds when there is a new commit. Still automatic, just not instant. |

---

## Appendix: how the pieces work

### Docker networking

`docker-compose.yml` defines two networks:

- **frontend-net**: `frontend` ↔ `backend`
- **backend-net** (`internal: true`): `backend` ↔ `database` ↔ `redis`. No internet
  access, and the frontend container can't reach the database.

Containers find each other by **service name**: the backend connects to
`database:5432` and `redis:6379`; Nginx forwards `/api/` to `http://backend:5000`.
Docker's built-in DNS (`127.0.0.11`) resolves these names.

### Environment variables

| Variable | Used by | Default |
|---|---|---|
| `FRONTEND_PORT` | host port for the web app | `3000` |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD` | database (creates them) and backend (connects with them) | `taskflow`, `taskflow`, `taskflow_pass` |
| `REDIS_PASSWORD` | redis (`--requirepass`) and backend | `redis_pass` |
| `CACHE_TTL_SECONDS` | backend: how long the task list stays cached | `30` |
| `IMAGE_TAG` | image tag; Jenkins sets it to the build number | `latest` |
| `APP_VERSION` | version shown in the UI and `/api/health`; Jenkins sets `<build>-<commit>` | `dev` |

For a real production server, keep secrets in Jenkins **Credentials** (or a
secrets manager) instead of defaults.

### Healthchecks

Each `Dockerfile` has a `HEALTHCHECK`:

| Service | Healthy when… |
|---|---|
| database | `pg_isready` succeeds |
| redis | `redis-cli ping` returns `PONG` |
| backend | `GET /api/health` returns 200 (it can reach **both** database and Redis) |
| frontend | `GET /nginx-health` returns 200 |

Compose uses them for start order (`depends_on: condition: service_healthy`) and
`scripts/verify.sh` uses them to decide whether a deployment succeeded.

### Resilience built into the backend

- Waits and retries at startup until PostgreSQL and Redis are reachable.
- If Redis goes down, the API keeps working by reading from PostgreSQL (health shows `degraded`).
- If PostgreSQL restarts, the API reconnects instead of crashing.
- Handles `SIGTERM` so `docker compose` can stop it cleanly.

### Image versions and cleanup

Every build tags images as `taskflow-<service>:<build number>` and `:latest`.
`verify.sh` checks that each running container uses **this** build's tag (so a
stale container can't pass verification). `cleanup-images.sh` keeps the newest 3
numbered versions of each image and removes older ones.

**Manual rollback** to an earlier build (e.g. build 5), from the project folder:

```powershell
$env:IMAGE_TAG="5"; docker compose up -d --no-build; Remove-Item Env:IMAGE_TAG
```
