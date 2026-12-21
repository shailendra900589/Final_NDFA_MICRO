# NDFA Micro Finance

React and Vite frontend with a Node.js and Express API for loan servicing, collections, accounting, reporting and document printing.

## Offline demo

Download and extract the repository, then open [Open-Demo.html](Open-Demo.html) in a browser. It includes four fictional loan accounts, branch filters and loan details. The demo runs locally and does not seed the database.

## Application setup

Use Node.js 22 with npm. The API requires a separately provisioned, compatible MySQL database. This source package contains no database dump, schema, production credentials or uploaded customer files.

1. Create a local backend/.env with DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME and a new random SESSION_SECRET. Set SETU_MODE=test and SETU_ALLOW_LIVE=false for development.
2. Start the API in one terminal.

~~~sh
cd backend
npm ci
npm start
~~~

3. Start the UI in another terminal.

~~~sh
cd frontend
npm ci
npm run dev
~~~

Open http://localhost:5173/login. The local proxy targets port 3000. Application login requires a user in the configured database. Run npm run build from frontend to build the UI.

## Data protection

Keep credentials, customer records, transaction exports, uploaded documents and backups outside Git. This repository contains the Micro application and static UI templates. The separate marketing website is excluded.
