import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

// Always load server/.env, whether the server is started from the repo root (npm start)
// or from server/ (npm run dev). On Render there is no .env file and this does nothing.
dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });
