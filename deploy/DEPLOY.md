# NirmalDhara Micro Foundation — Hostinger Ubuntu Deployment Guide

This folder contains production deployment configuration for:
- **Domains**: `aryanexplus.io`, `www.aryanexplus.io` (Nginx `default_server` also serves VPS IP during DNS cutover)
- **Backend**: Node.js 22 LTS + Express on `127.0.0.1:3000` managed by PM2 (`ecosystem.config.js`)
- **Frontend**: Static React + Vite bundle at `/var/www/nirmaldhara/frontend/dist` served by Nginx
- **Legacy Upload Assets**: Copy existing `DocumentUpload/` and `EmployeePhoto/` folders into `/var/www/nirmaldhara/backend/uploads/`

---

## 1. Install System Packages (Ubuntu Server)

```bash
sudo apt update && sudo apt upgrade -y
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs nginx git unzip certbot python3-certbot-nginx
sudo apt install -y libnss3 libatk-bridge2.0-0 libgbm1 libasound2t64 libxkbcommon0 libgtk-3-0t64 || sudo apt install -y libnss3 libatk-bridge2.0-0 libgbm1 libasound2t64 libxkbcommon0 libgtk-3-0
sudo npm install -g pm2
```

> Note: `unzip` is required before installing Puppeteer's Chrome binary (`npx puppeteer browsers install chrome` in `/var/www/nirmaldhara/backend`), and `libnss3 ... libgtk-3-0t64` are required so Puppeteer can render A4 PDF prints (`Loan Card`, `Mandates Report`, `NOC`, etc.).

---

## 2. Database & Legacy Uploads Setup

1. Ensure MySQL/MariaDB server uses IST timezone or session `+05:30`:
   ```sql
   SET GLOBAL time_zone = '+05:30';
   ```
2. Import your latest production database dump into `nirmaldharadb` (never alter table/column names).
3. Copy the uploaded application directories into `/var/www/nirmaldhara/`:
   - `/var/www/nirmaldhara/backend`
   - `/var/www/nirmaldhara/frontend`
   - `/var/www/nirmaldhara/deploy`
4. Copy existing historical files (`old_published/DocumentUpload/*` -> `/var/www/nirmaldhara/backend/uploads/DocumentUpload/` and `old_published/EmployeePhoto/*` -> `/var/www/nirmaldhara/backend/uploads/EmployeePhoto/`).

---

## 3. Configure `.env`, Start Backend (PM2) & Build Frontend

```bash
sudo mkdir -p /var/log/nirmaldhara
cd /var/www/nirmaldhara/backend
npm ci
cp .env.example .env
# Edit .env with production DB credentials, a strong SESSION_SECRET, COOKIE_SECURE=true,
# SETU_MODE=live, SETU_ALLOW_LIVE=true, SETU_CLIENT_ID, SETU_SECRET, SETU_MERCHANT_ID, SETU_MERCHANT_VPA
# (Revoke mandate, loan settlement, and loan closing are strictly MANUAL — never automated.)
nano .env

cp /var/www/nirmaldhara/deploy/ecosystem.config.js /var/www/nirmaldhara/backend/ecosystem.config.js
pm2 start ecosystem.config.js && pm2 save && pm2 startup

cd ../frontend
npm ci && npm run build
```

---

## 4. Configure Nginx, HTTPS (Certbot) & Firewall

```bash
sudo cp /var/www/nirmaldhara/deploy/nginx-nirmaldhara.conf /etc/nginx/sites-available/nirmaldhara
sudo ln -sf /etc/nginx/sites-available/nirmaldhara /etc/nginx/sites-enabled/nirmaldhara
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

sudo certbot --nginx -d aryanexplus.io -d www.aryanexplus.io
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable
```

---

## 5. Post-Deploy Production Verification Checklist

1. `curl -s https://aryanexplus.io/api/health` -> `{"ok":true,"service":"nirmaldhara-backend","tz":"Asia/Kolkata"}`
2. `curl -s https://aryanexplus.io/CallBackSubscriptionWebhook.aspx` -> `{"status":"ok","message":"Webhook endpoint ready"}`
3. Log in at `https://aryanexplus.io/login` and check:
   - Dashboard totals & session persistence across reload
   - `/predebit-notification`, `/predebit-execution`, `/retry-predebit-execution` show **LIVE PRODUCTION** badge cleanly (NO `TEST MODE`, NO `COMPLETED` mandates); revoke/settle/close remain manual-only
   - `/mandates-report` (`View` button), `/mandates-on-date-report`, `/loan-card` (Print PDF via Puppeteer)
   - Verify PM2 logs cleanly: `pm2 logs nirmaldhara-backend --lines 50`
