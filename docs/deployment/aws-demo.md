# AWS Demo Deployment Runbook

This deployment is for the hackathon/demo shape: a public FastAPI host, Amazon
RDS PostgreSQL, Amazon SES, and a Windows Electron app that uploads only
approved anonymous numeric aggregates.

## Target Shape

```text
Windows Electron app
  -> HTTPS/HTTP API_BASE_URL
  -> AWS Linux host: Nginx + FastAPI container
  -> Amazon RDS PostgreSQL

Caregiver browser
  -> CAREGIVER_BASE_URL/caregiver/{magic-token}
  -> FastAPI verifies token hash and renders read-only dashboard

Amazon SES
  -> caregiver invite, Tier 2 alert, weekly digest
```

For a judged demo, HTTP on a public IP is workable if time is tight. For anything
shared beyond the team, put a domain and TLS in front of the host and set both
`CAREGIVER_BASE_URL` and desktop `API_BASE_URL` to `https://...`.

## 1. Create RDS PostgreSQL

1. Open Amazon RDS and create a PostgreSQL database.
2. Use a small/free-tier eligible instance such as `db.t4g.micro` or
   `db.t3.micro`.
3. Database name: `cognitive_fingerprint`.
4. Master/app username: `cf_app`.
5. Generate a strong password and store it outside the repo.
6. Enable encryption at rest.
7. For the fastest demo setup, make it publicly accessible but restrict the
   security group inbound rule for port `5432` to:
   - the AWS API host static public IP, and
   - your current dev machine IP for seeding/debugging.

The API connection string should look like:

```text
postgresql+psycopg://cf_app:<password>@<rds-endpoint>:5432/cognitive_fingerprint?sslmode=require
```

## 2. Create SES Sender

1. Open Amazon SES in the same region you will set as `EMAIL_AWS_REGION`.
2. Verify either a sender email address or a domain.
3. If the account is still in SES sandbox, verify every recipient used in the
   demo, or request production access.
4. Create an IAM user or role that can send email through SES.

Minimum IAM action for the demo sender:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["ses:SendEmail", "ses:SendRawEmail"],
      "Resource": "*"
    }
  ]
}
```

## 3. Create The Public API Host

Use a small Ubuntu Lightsail instance or EC2 instance. Attach a static public IP.

Open inbound ports:

- `22` from your IP only, for SSH.
- `80` from anywhere, for the demo API and caregiver links.
- `443` from anywhere if you add TLS.

On the host, install Docker and the Compose plugin, then clone/copy this repo.

Create the API env file on the host:

```bash
cp deploy/env.api.aws.example deploy/.env.aws
nano deploy/.env.aws
```

Fill:

- `DATABASE_URL`
- `INGESTION_AUTH_SECRET`
- `CAREGIVER_BASE_URL`
- `EMAIL_FROM`
- `EMAIL_AWS_REGION`
- AWS credentials, unless the host has an IAM role

Start the API:

```bash
docker compose -f deploy/docker-compose.aws.yml --env-file deploy/.env.aws up -d --build
docker compose -f deploy/docker-compose.aws.yml --env-file deploy/.env.aws ps
curl http://localhost/health
```

From your laptop, verify:

```bash
curl http://<public-host>/health
```

## 4. Seed Demo Data Into RDS Through The API

From a machine that has the repo, set the same public API URL and ingestion
secret used by the deployed API:

```bash
cd api
API_BASE_URL=http://<public-host> INGESTION_AUTH_SECRET=<same-secret> \
  uv run python -m app.synthetic seed-demo
```

Use PowerShell syntax instead if needed:

```powershell
cd api
$env:API_BASE_URL="http://<public-host>"
$env:INGESTION_AUTH_SECRET="<same-secret>"
uv run python -m app.synthetic seed-demo
```

## 5. Wire The Windows App To AWS

On the Windows machine:

```powershell
Copy-Item desktop\env.aws.example desktop\.env
notepad desktop\.env
```

Set:

```text
APP_ENV=demo
API_BASE_URL=https://cognitive-fingerprint.work.gd
INGESTION_AUTH_SECRET=<same-secret>
DEMO_MODE=true
```

Run or build the desktop app:

```powershell
cd desktop
npm run dev
```

Packaging as an installer is a separate step because this repo currently has an
Electron build but no installer packager dependency.

## 6. Verify The Caregiver Flow From Another Device

1. In the Windows app, invite a caregiver.
2. Confirm SES sends the invite.
3. Open the magic link from a phone or a different laptop.
4. Confirm the page loads at:

```text
https://cognitive-fingerprint.work.gd/caregiver/<token>
```

5. Revoke access in the demo flow.
6. Refresh the same magic link and confirm it no longer renders the dashboard.

## Operational Notes

- Do not expose RDS to `0.0.0.0/0`.
- Do not commit `.env`, `desktop/.env`, AWS keys, RDS passwords, or magic links.
- Keep `DEMO_MODE=true` only for the hackathon deployment.
- Keep the desktop privacy boundary: raw keystrokes, raw coordinates, and text
  content stay on-device.
