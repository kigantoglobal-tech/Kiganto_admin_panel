# Phase 0 setup

## What is needed

1. Node.js 26 LTS
2. pnpm
3. WSL 2
4. Docker Desktop
5. Supabase CLI
6. GitHub organisation and private repository
7. Supabase Free project
8. Google sign-in clients

## Steps

### 1. Node.js 26 LTS

1. Open PowerShell as administrator.
2. Run `winget install OpenJS.NodeJS.LTS`.
3. Close and reopen PowerShell.
4. Run `node -v`. It shows `v26`.

### 2. pnpm

1. Run `npm install -g pnpm`.
2. Run `pnpm -v`. It shows a version number.

### 3. WSL 2

1. Open PowerShell as administrator.
2. Run `wsl --install --no-distribution`.
3. Restart the computer.

### 4. Docker Desktop

1. Open PowerShell as administrator.
2. Run `winget install Docker.DockerDesktop`.
3. Open Docker Desktop. Keep **Use WSL 2 instead of Hyper-V** ticked. Skip the sign-in.
4. Run `docker info`. It shows no error.

### 5. Supabase CLI

1. Open PowerShell (not as administrator).
2. Run these four lines:

   ```powershell
   Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
   irm get.scoop.sh | iex
   scoop bucket add supabase https://github.com/supabase/scoop-bucket.git
   scoop install supabase
   ```

3. Run `supabase -v`. It shows a version number.

### 6. GitHub organisation and private repository

1. Go to [github.com](https://github.com) and sign in with the company account.
2. Click **+**, then **New organization**, then **Free**.
3. Name it, for example `kiganto-global`.
4. In the organisation, open **Repositories**, then **New**.
5. Name it `kiganto-os`, choose **Private**, add no README, licence or .gitignore, then click **Create repository**.
6. In PowerShell, run `gh auth login`. Choose GitHub.com, HTTPS, and log in with a web browser.

### 7. Supabase Free project

1. Go to [supabase.com/dashboard](https://supabase.com/dashboard) and sign up with the company account.
2. Create an organisation: name `Kiganto Global`, type Company, plan **Free**. Free is enough for the whole build.
3. Click **New project**: name `kiganto-os-staging`, region **South Asia (Mumbai)**.
4. Click **Generate a password** and save it in the password manager.
5. Copy the **project reference**: the code after `/project/` in the address bar. Step 8 needs it.

### 8. Google sign-in clients

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and sign in with the Google Workspace admin account.
2. Open the project picker, click **New project**, name it `kiganto-os`, then **Create**.
3. Open **Google Auth Platform**, then **Get started**.
4. Enter app name `Kiganto OS` and a company group email for support. Choose **Audience: Internal**, then **Create**. It must stay Internal: External would open this sign-in screen to every Google account. The Google Ads API needs an External project, so it gets one of its own later (docs/08, Google Ads API, step 2).
5. Open **Clients**, then **Create client**. Choose **Web application**:
    1. Name: `Kiganto OS local`.
    2. Authorised redirect URI: `http://127.0.0.1:54321/auth/v1/callback`.
    3. Click **Create**, then save the client ID and secret in the password manager.
6. Create a second client the same way:
    1. Name: `Kiganto OS staging`.
    2. Authorised redirect URI: `https://<project reference>.supabase.co/auth/v1/callback`.
    3. Click **Create** and keep the window open.
7. In Supabase, open **Authentication**, then **Sign In / Providers**, then **Google**.
8. Turn Google on, paste the staging client ID and secret, then click **Save**.
