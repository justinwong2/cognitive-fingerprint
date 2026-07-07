# Cognitive Fingerprint Local Startup Guide

Use this guide when starting the project from new terminals with Docker.

## Terminal 1: Start Backend

```powershell
cd C:\Users\Hsuen\cognitive-fingerprint
docker compose up --build
```

Wait until the API and nginx are healthy. Keep this terminal open.

Check API health in another terminal:

```powershell
Invoke-RestMethod http://localhost:8000/health
```

## Terminal 2: Seed Demo History

Only needed if the history/dashboard has no data.

```powershell
cd C:\Users\Hsuen\cognitive-fingerprint\api

$env:INGESTION_AUTH_SECRET="local-dev-secret"
$env:API_BASE_URL="http://localhost:8000"

uv run python -m app.synthetic seed-demo --scenario stable
```

## Terminal 3: Start Desktop App

Make sure `desktop/.env` has:

```env
APP_ENV=demo
API_BASE_URL=http://localhost:8000
INGESTION_AUTH_SECRET=local-dev-secret
DEMO_MODE=true
```

Then run:

```powershell
cd C:\Users\Hsuen\cognitive-fingerprint\desktop
npm run dev
```

Electron should open. The desktop app will fetch history from:

```text
http://localhost:8000/v1/users/usr_demo_001/daily-features
```

## Terminal 4: Generate Caregiver Link

```powershell
$response = Invoke-RestMethod `
  -Method Post `
  -Uri "http://localhost:8000/v1/demo/invite-caregiver" `
  -ContentType "application/json" `
  -Body '{"user_id":"usr_demo_001","caregiver_email":"caregiver@example.com","display_name":"Mum"}'

$response.magic_link_url
```

Open the printed link in a browser.

## Useful Checks

See Docker containers:

```powershell
docker ps
```

Follow API logs:

```powershell
docker compose logs -f api
```

Follow nginx logs:

```powershell
docker compose logs -f nginx
```

Open the local email inbox:

```text
http://localhost:8025
```

## When You Change Code

For API or caregiver webpage changes:

```powershell
cd C:\Users\Hsuen\cognitive-fingerprint
docker compose up -d --build api
docker compose restart nginx
```

For desktop changes, stop and restart:

```powershell
cd C:\Users\Hsuen\cognitive-fingerprint\desktop
npm run dev
```
