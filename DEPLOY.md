# Deploying Target Acquisition — Always Online for $0

Target Acquisition runs as a **single unified Node.js service** (`server/index.ts`) that serves:
- The built 3D WebGL client (`dist/`) + installable PWA (`manifest.webmanifest`, `sw.js`, `icon.svg`)
- Real-time 60 Hz WebSocket multiplayer rooms (`ws://` / `wss://`)
- REST API (`/healthz`, `/api/servers`, `/api/auth/google`, `/api/leaderboard`, `/api/download-installer`)

Because everything lives on one HTTP+WebSocket port (`process.env.PORT || 8080`, bound to `0.0.0.0`), you can deploy it publicly in minutes for **$0/month**.

---

## Option 1: Render.com Free Web Service (Recommended — 1-Click Blueprint)

### Step 1: Push this project to GitHub
1. Install [Git](https://git-scm.com/downloads) if not already installed, and sign in to [GitHub](https://github.com).
2. Click **+** (top right) -> **New repository**, name it `target-acquisition` (Public or Private), and leave "Initialize with README" unchecked.
3. Open PowerShell in `c:\Target Acquisition` and run:
   ```powershell
   git init
   git add .
   git commit -m "Initial commit: Target Acquisition"
   git branch -M main
   git remote add origin https://github.com/<YOUR_GITHUB_USERNAME>/target-acquisition.git
   git push -u origin main
   ```

### Step 2: Deploy on Render.com ($0 Free Plan)
1. Go to [https://dashboard.render.com](https://dashboard.render.com) and sign in with GitHub (no credit card required for the Free tier).
2. Click **New +** -> **Blueprint** (recommended, uses `render.yaml` automatically) — OR click **New +** -> **Web Service**.
3. Select your `target-acquisition` GitHub repository.
4. If using **Blueprint**, Render reads [`render.yaml`](./render.yaml) automatically and fills everything in:
   - **Plan**: `Free`
   - **Build Command**: `npm ci --include=dev && npm run build`
   - **Start Command**: `npm run server`
   - **Health Check Path**: `/healthz`
   - **Auto-Deploy**: `Yes` (every `git push` updates your live server automatically)
5. *(Optional)* Add Environment Variables:
   - `GOOGLE_CLIENT_ID`: Only needed if you want real Google OAuth sign-in. Leave blank to use instant zero-cost Dev Sign-In + Guest mode.
   - `DATA_DIR`: Optional path for `accounts.json` if you later attach a persistent disk.
6. Click **Apply** / **Create Web Service**.
7. Wait ~2 minutes for the build to finish. Render gives you a permanent public HTTPS URL such as:
   `https://target-acquisition.onrender.com`
8. Share that link with anyone — they can play immediately in the browser, copy `?room=<id>` invite links, or click **[INSTALL]** on the home screen to create a Desktop App shortcut!

---

## Option 2: Free Alternatives (Koyeb / Fly.io via Included `Dockerfile`)

This repo includes a production multi-stage [`Dockerfile`](./Dockerfile) ready for any container host:

### Koyeb (Free Tier)
1. Sign in at [https://app.koyeb.com](https://app.koyeb.com) with GitHub.
2. Click **Create Service** -> **Web Service** -> **GitHub**, select `target-acquisition`.
3. Under **Builder**, choose **Dockerfile** (auto-detects `./Dockerfile`).
4. Select **Free** instance, set port `8080`, health check path `/healthz`, and click **Deploy**.

### Fly.io (Free Allowance via CLI)
1. Install `flyctl` (`powershell -Command "iwr https://fly.io/install.ps1 -useb | iex"`) and run `fly auth login`.
2. In `c:\Target Acquisition`, run:
   ```powershell
   fly launch --no-deploy
   ```
   Accept the detected `Dockerfile`, internal port `8080`, and region.
3. Deploy with:
   ```powershell
   fly deploy
   ```
   *(Optional persistence on Fly)*: Create a small volume (`fly volumes create ta_data --size 1`), mount it to `/data` in `fly.toml`, and set `DATA_DIR=/data` so `accounts.json` survives redeploys!

---

## Option 3: Instant Free Hosting From Your Own PC (Zero Accounts)

Want to host immediately from your Windows PC without creating any cloud account?
1. Double-click **`scripts\start-online.cmd`** (or run it from PowerShell).
2. It automatically:
   - Builds `dist/` if needed
   - Starts the 60 Hz authoritative server on port `8080`
   - Opens a free **Cloudflare Quick Tunnel** (`cloudflared tunnel --url http://127.0.0.1:8080`)
   - Prints your live public `https://<random>.trycloudflare.com` link!
3. Send that link to friends. Close the window when you're done hosting. *(Requires `cloudflared`, already installed on this PC or free via `winget install Cloudflare.cloudflared`.)*

---

## Honest Free-Tier Limits & Trade-Offs

Please keep these free-tier behaviors in mind:
- **Cold-start sleep (Render Free)**: Render Free spins down web services after **~15 minutes of no incoming traffic**. The first player to visit after sleep will wait **~30–60 seconds** while the server wakes up; after that, gameplay and WebSockets run at full 60 Hz speed.
- **Ephemeral filesystem**: On Render Free and Koyeb Free, local disk storage is ephemeral — `server/data/accounts.json` (signed-in Google account ELO, stats, leaderboard, and 470 achievements) resets whenever the container restarts or redeploys, **unless** you attach a persistent disk/volume and set the `DATA_DIR` environment variable to that mount path.
- **Monthly free limits**: Render's Free tier includes 750 instance hours/month per workspace (enough to run 1 service all month). WebSocket rooms live in RAM, so active matches reset on redeploy.
- **Optional Google Sign-In**: If you set `GOOGLE_CLIENT_ID`, add your live URL (e.g., `https://target-acquisition.onrender.com`) under **Authorized JavaScript origins** in Google Cloud Console. Without `GOOGLE_CLIENT_ID`, players can still sign in using local Dev Sign-In or play as a Guest (zero data saved).
