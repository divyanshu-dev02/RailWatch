# RailWatch

RailWatch is a railway dashboard for checking train running status, exploring station congestion, and tracking departures from a boarding station.

**[Open the live dashboard](https://rail-watch-nine.vercel.app/)** · [Live station board](https://rail-watch-nine.vercel.app/#station-board-heading) · [Journey history](https://rail-watch-nine.vercel.app/#journey-history-heading)

## What you can do

- **Check live train status.** Enter a five-digit train number to see its running status and last reported station.
- **View live arrivals and departures.** Enter a station code such as `NDLS` to see the board, including expected times and platforms when reported. Times use IST.
- **Track a departure.** Save it from the station board and check for updates at your boarding station. Optional alerts check active journeys every five minutes while the page is open and visible.
- **Review journey history.** Check recorded departure estimates, platform reports, and statuses. The summary averages reported delay values across recorded checks that include a delay.
- **Explore congestion charts.** Rank stations by booked passengers or capacity use, review seven-day trends, and export the dashboard snapshot as CSV. Daily rankings and congestion counts include stations with reservation records for the selected date. Days without records appear as gaps in the trend.
- **Compare historical footfall.** Compare published 2022–23 figures for seven stations in Southern Railway’s Madurai Division.

## Data and storage

| Feature | Source and storage |
| --- | --- |
| Live train status and station boards | [RailCore](https://railcore.tech/). The Spring Boot API fetches and briefly caches live results. Platform and timing availability depend on the provider. |
| Saved journeys | Stored in the browser on the device that saved them. |
| Journey history | Observations for tracked journeys are saved in Neon PostgreSQL in the public deployment. Access is tied to the browser that recorded them. |
| Congestion dashboard and charts | Sample reservation data in an in-memory H2 database on Vercel. The sample data reloads when the container starts. |
| Historical station comparison | Published data from the [Southern Railway annual passenger report](https://sr.indianrailways.gov.in/cris/uploads/files/1707457097521-Originating%202022-23.pdf). It describes FY 2022–23. |

PNR lookup, CSV imports, and demo mutations are disabled in the public deployment.

## Run locally

Use **Java 17 or newer** and **Node.js 22.12 or newer**. The Maven Wrapper is included, and the local profile uses H2.

Start the backend from the repository root.

```bash
SPRING_PROFILES_ACTIVE=local bash mvnw spring-boot:run
```

Start the frontend from another terminal.

```bash
npm ci --prefix frontend
VITE_SAMPLE_DATA=true npm run dev --prefix frontend
```

Open [http://localhost:5173](http://localhost:5173). Vite forwards `/api` requests to the Spring Boot server on port 8080.

### Optional configuration

| Variable | Where | Purpose |
| --- | --- | --- |
| `RAILCORE_API_KEY` | Backend | Enables authenticated train status and station-board requests. |
| `VITE_RAILCORE_ENABLED=true` | Frontend | Shows live travel tools. Set `RAILCORE_API_KEY` on the backend first. |
| `JOURNEY_DATABASE_URL` | Backend | PostgreSQL connection URI for persistent journey history. The Neon integration can supply the prefixed equivalent on Vercel. |
| `DATABASE_URL`, `DATABASE_USERNAME`, `DATABASE_PASSWORD` | Backend | MySQL settings for the regular Spring profile. The `local` profile supplies H2 settings. |
| `CORS_ALLOWED_ORIGINS` | Backend | Comma-separated origins when the frontend and backend run on different domains. |

Keep the RailCore key and database credentials in server-side environment variables. Vite bundles `VITE_*` values into public frontend assets.

## API overview

| Endpoint | Purpose |
| --- | --- |
| `GET /api/dashboard?date=YYYY-MM-DD` | Network metrics and seven-day trend |
| `GET /api/stations` | Station list |
| `GET /api/stations/{id}/history?from=YYYY-MM-DD&to=YYYY-MM-DD` | Station history for a date range |
| `GET /api/congestion/stream` | Server-Sent Events connection |
| `GET /api/train-status/{number}` | Live train status |
| `GET /api/station-board/{code}` | Live station board |
| `GET /api/journey-history` | Browser-scoped observations and delay summary |
| `POST /api/journey-history` | Record observations for tracked journeys |
| `GET /actuator/health` | Backend health |

Both journey history endpoints use the browser’s `X-RailWatch-Device` header.

## Development and deployment

The frontend uses React, Vite, and Axios. The backend uses Spring Boot, Spring Data JPA, and Flyway for MySQL migrations. `Dockerfile.vercel` bundles the frontend and backend for the same Vercel domain.

```bash
bash mvnw test
npm run lint --prefix frontend
npm run build --prefix frontend
node --test frontend/test/journey.test.js
```

See [DEPLOYMENT.md](DEPLOYMENT.md) for container and MySQL deployment instructions.

## Contributing

Create focused changes, run the relevant backend and frontend checks, and update documentation when behavior or setup changes. Commits for this repository should use the project contributor identity configured by the maintainer.

## License

No license has been declared.
