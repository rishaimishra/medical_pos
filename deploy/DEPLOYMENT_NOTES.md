# Medical POS - Setup, Docker & CI/CD Notes

Target: https://medical.billnbite.cloud on the Hostinger VPS (187.127.135.123)
Prepared: 2026-11-27

## 1. Discovery
| Item | Finding |
|---|---|
| Stack | Next.js 16.4.3 (Cache Components), React 19, Prisma 6, **PostgreSQL**, Tailwind 4 |
| Schema | 35 models, **no `prisma/migrations`** -> deploy uses `prisma db push` |
| Health | `GET /api/health` (dynamic, checks DB; 503 if down) |
| Runtime writes | `storage/` (prescriptions), `backups/` (SQL dumps) -> named volumes |
| Build | needs no database; "Can't reach database server" lines during build are expected |
| Lint | `npm run lint` reports ~970 pre-existing problems -> **not** a CI gate. `tsc --noEmit` passes and is the gate |
| Secrets | code falls back to `DATABASE_URL` / hardcoded strings if secrets are unset -> all set explicitly in `.env` |

## 2. Pipeline
```
push to main -> check (npm ci, prisma validate/generate, tsc)
             -> build (buildx, push ghcr.io/rishaimishra/medical_pos:<sha> + latest, GHA cache)
             -> deploy (ssh with pinned key -> /usr/local/bin/medical-pos-deploy deploy <sha>)
deploy script: pull -> db up -> pg_dump -> prisma db push -> seeds -> start app -> health check -> rollback on failure
```
Pull requests run `check` only.

## 3. Files
| File | Role |
|---|---|
| `Dockerfile` | deps -> builder -> runner (non-root, app code read-only) |
| `.dockerignore` | keeps `backups/`, `.env*`, test scripts out of the image |
| `.github/workflows/deploy.yml` | CI/CD |
| `deploy/docker-compose.yml` | postgres:16 (no published port) + app on `127.0.0.1:3013` |
| `deploy/deploy.sh` | server-side deploy (forced command) |
| `deploy/env.production.example` | env template |
| `deploy/setup-ci-key.sh` | one-time CI SSH key + GitHub secrets |
| `deploy/apache-medical.billnbite.cloud.conf` | reverse proxy vhost |

`docker-compose.yml`, `deploy.sh` and the vhost are **copied to the server by hand**; the pipeline cannot change them (intentional).

## 4. One-time setup
```bash
# --- server ---
ssh hostinger-vps 'mkdir -p /opt/medical-pos && chmod 700 /opt/medical-pos'
scp deploy/docker-compose.yml hostinger-vps:/opt/medical-pos/
scp deploy/deploy.sh hostinger-vps:/usr/local/bin/medical-pos-deploy      # chmod 755, root-owned
# create /opt/medical-pos/.env from env.production.example (chmod 600)

scp deploy/apache-medical.billnbite.cloud.conf hostinger-vps:/etc/apache2/sites-available/medical.billnbite.cloud.conf
ssh hostinger-vps 'a2ensite medical.billnbite.cloud && apache2ctl configtest && systemctl reload apache2'

# --- CI key, restricted to the deploy script (adds the key + sets the 3 GitHub secrets) ---
bash deploy/setup-ci-key.sh

# --- pushing workflow files needs the scope ---
gh auth refresh -h github.com -s workflow

# --- DNS then TLS ---
# A  medical  -> 187.127.135.123
ssh hostinger-vps 'certbot --apache -d medical.billnbite.cloud --redirect'
```

## 5. Local run
```bash
npm ci && npx prisma generate
# needs a Postgres; put DATABASE_URL in .env
npx prisma db push && npx tsx scripts/seed-super-admin.ts && npm run dev
```
Production-like, in Docker:
```bash
docker build --build-arg NEXT_PUBLIC_APP_URL=http://localhost:3013 -t mpos-test:local .
mkdir /tmp/mpos && cp deploy/docker-compose.yml /tmp/mpos/   # plus a .env from the template
cd /tmp/mpos && APP_IMAGE=mpos-test IMAGE_TAG=local docker compose up -d --wait db
APP_IMAGE=mpos-test IMAGE_TAG=local docker compose run --rm app node_modules/.bin/prisma db push --skip-generate
APP_IMAGE=mpos-test IMAGE_TAG=local docker compose up -d
```
Routes: `/` landing, `/setup/wizard` store signup, `/admin/login`, `/super-admin/login`, `/supplier/login`, `/customer/login`.

## 6. Operations (on the VPS)
```bash
cd /opt/medical-pos; export IMAGE_TAG=$(cat current_tag)
docker compose ps
docker compose logs -f app
medical-pos-deploy deploy <older-sha>        # manual rollback (image must still be local: last 3 kept)
gunzip -c db-backups/<file>.sql.gz | docker compose exec -T db psql -U medical_pos medical_pos   # restore into an EMPTY database
```

## 7. Verified locally (arm64, not yet on the VPS or in GitHub Actions)
- Image builds (1.59 GB); deploy script ran twice: first-time setup, then no-op redeploy
- `/api/health` connected; `/`, `/setup/wizard`, `/admin/login`, `/super-admin/login`, `/api/public/plans` return 200; CEO login works
- App user `node`: only `storage`, `backups`, `.next/cache` writable
- Pre-deploy dump written (mode 600); malformed SSH commands rejected
- Test copy of the script had `flock` removed (not on macOS). Rollback path **not** exercised

## 7b. Production status (2026-11-27)
- DNS, `/opt/medical-pos` (+ generated `.env`), vhost, Let's Encrypt cert (expires 2027-02-25, auto-renew): done
- GitHub Actions run 46033050531: `check` ok, `build` ok, `deploy` failed because SSH secrets are not set yet
- `bece3e7` deployed **manually** on the VPS: `medical-pos-deploy deploy <sha>` (GHCR package is public, pulled without login)
- Verified: health ok, main pages 200, HTTP->HTTPS, CEO login 200 with `Secure` cookie, port 3013 not public
- **Pending:** run `deploy/setup-ci-key.sh`, then re-run the failed job
- CEO login: https://medical.billnbite.cloud/super-admin/login, user `ceo`; password is `SEED_CEO_PASSWORD` in `/opt/medical-pos/.env`
- The GHCR package stays public even if the repo is made private; change it separately

## 8. Open risks
- `next@16.4.3` has published advisories (`npm audit`), fix 16.4.6. `prisma` chain also flagged (breaking fix)
- Public repo contains `backups/*.sql` with password hashes and emails (also in git history)
- In-app "update from ZIP" is available to any store `admin`; the read-only container blocks code overwrite, but the feature should be removed or limited to the platform admin
- Default CEO password in `scripts/seed-super-admin.ts` is public -> always set `SEED_CEO_PASSWORD`
- `prisma db push` refuses destructive changes (deploy fails by design); adopt Prisma migrations before the schema churns
- Only pre-deploy dumps exist; add a nightly `pg_dump` + off-server copy
- Rollback restores the app image only, not the schema
