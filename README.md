# DATAWITH ME

DATAWITH ME is a learning and practice platform for data analytics technologies. The repository contains a React/Vite frontend and an Express/MongoDB API.

## Requirements

- Node.js 20 or later
- npm
- A MongoDB database for persisted content and accounts

## Local setup

1. In a terminal, install and start the frontend:

   ```powershell
   cd client
   npm install
   npm run dev
   ```

2. In a second terminal, install backend dependencies and create the local environment file:

   ```powershell
   cd server
   npm install
   Copy-Item ..\.env.example .env
   ```

3. Edit `server/.env`. Set `MONGO_URI` to your **rotated** MongoDB Atlas URI and set a long random `JWT_SECRET`. The URI shared in chat should not be reused. In Atlas, allow your current IP in Network Access and ensure the database user has the required database permissions.

4. Set `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` before the first server start to create an administrator account if that email does not exist. Set `SEED_DEFAULT_TECHNOLOGIES=true` to insert Excel, SQL, Python, Power BI, and Tableau once. New technologies can then be managed from the admin studio.

5. Start the backend in that terminal:

   ```powershell
   npm run dev
   ```

The frontend is at `http://localhost:5173`; the API is at `http://localhost:5000/api`. `GET /api/health` reports API status and whether a Mongo URI is configured.

## Optional integrations

- `GEMINI_API_KEY` enables the administrator-only AI draft endpoints. The key stays on the server. `GEMINI_MODEL` can override the default model.
- Cloudinary credentials enable administrator-only PDF and image uploads (15 MB per upload).
- SMTP settings enable sending contact messages by email. Contact records are stored in MongoDB.
- These integrations remain disabled until their credentials are configured. Review provider terms, quotas, and current plan limits before using them for a public deployment; limits and prices can change.

## Main API areas

- `/api/auth` — student registration and login, current account
- `/api/categories`, `/api/topics` — learning structure
- `/api/materials`, `/api/interview-questions`, `/api/shortcuts`, `/api/practice`, `/api/quizzes`, `/api/mock-tests`, `/api/games` — learning resources and admin CRUD
- `/api/student` — dashboard, progress, quiz history, bookmarks
- `/api/contact` — contact form and admin inbox
- `/api/uploads` — Cloudinary file uploads
- `/api/ai` — Gemini generated drafts
- `/api/admin` — administrator overview and student list

Administrator routes require a bearer token from the seeded admin account. Public resource endpoints return published records; administrators can access drafts with their token.

## Security notes

- Never commit `server/.env` or send credentials in chat. `.env` files are ignored by Git.
- The MongoDB password previously pasted into chat must be changed in Atlas before it is used again.
- The first account created through `/api/auth/register` is a student. Configure the first administrator through the environment variables above.
- Use HTTPS and provider-side access controls in production. Set `CLIENT_URL` to the deployed frontend origin.

## Deployment

The client can be built with `npm run build` in `client/`. Deploy the static `client/dist` output to Vercel and deploy `server/` as a Node service. Configure the environment variables in the hosting providers, set `VITE_API_URL` to the deployed API base URL, and set `CLIENT_URL` to the deployed site origin. Do not upload local `.env` files.
