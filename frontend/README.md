# ReadTrack Frontend

Lightweight, international React + Vite frontend built specifically for **ReadTrack API**.

## Features
- **100% Backend-Compatible**: Directly aligned with all `ReadTrack API` routes (`/api/users`, `/api/books`, `/api/reading-progress`, `/health`, `/db_test`), exact payload schemas (`username`, `total_pages` integer validation, `pages_read <= total_pages`), and rate-limiter error handling (`429`).
- **Lightweight**: Only `react`, `react-dom`, and `react-router-dom` runtime dependencies — custom SVG charts, crisp inline SVG icons, and CSS custom properties.
- **International (i18n + RTL)**: Instant language switching between **English**, **አማርኛ (Amharic)**, **Español**, **Français**, **العربية (Arabic with automatic RTL layout)**, and **Deutsch**, plus `Intl.DateTimeFormat` and `Intl.NumberFormat` localization.
- **Light / Dark / System Themes**: Persisted theme preference with warm editorial palette.

## Setup & Run

1. Start the **ReadTrack API** backend in `../`:
   ```bash
   npm run dev
   ```
2. Install and start the frontend in `frontend/`:
   ```bash
   npm install
   npm run dev
   ```
3. Open **http://localhost:5173** (configured via `.env` with `VITE_API_BASE_URL=http://localhost:3000`).

