<div align="center">

# MrBooker Server

**Production-grade AI Voice Booking, Geospatial Technician Dispatch & Omnichannel Operations Backend**

[![Node.js](https://img.shields.io/badge/Node.js-26-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Express](https://img.shields.io/badge/Express-5-000000?style=for-the-badge&logo=express&logoColor=white)](https://expressjs.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Supabase-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Drizzle ORM](https://img.shields.io/badge/Drizzle-ORM-C5F74F?style=for-the-badge&logo=drizzle&logoColor=black)](https://orm.drizzle.team/)
[![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP-7C3AED?style=for-the-badge)](https://modelcontextprotocol.io/)
[![Docker](https://img.shields.io/badge/Docker-OCI%20linux%2Famd64-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)
[![CI/CD](https://img.shields.io/badge/GitHub%20Actions-Zoho%20Catalyst-2088FF?style=for-the-badge&logo=githubactions&logoColor=white)](./.github/workflows/ci-cd.yml)

[API Reference (`/api-docs`)](#-api-endpoints) • [Architecture](#-system-architecture) • [MCP Voice AI Tools](#-mcp-voice-agent-server) • [Security & RBAC](#-authentication--rbac) • [Quick Start](#-getting-started)

</div>

---

## Overview

**MrBooker Server** is the backend platform powering an automated home-services booking and field-dispatch company (plumbing, electrical, carpentry, appliance repair, and general maintenance).

Instead of rigid IVR phone menus, customers call in and speak naturally with a **LiveKit AI Voice Agent** connected to MrBooker over **Stateless Streamable HTTP MCP**. The backend automatically identifies repeat callers from SIP caller ID (`x-caller-phone`), geocodes customer addresses, selects the **nearest available technician** using live GPS coordinates and past job history, prevents double-booking under concurrent requests using PostgreSQL transactional locks, and keeps everyone synchronized via **Twilio WhatsApp/SMS**, **Resend HTML Emails**, **Expo Push Notifications**, and a **real-time public tracking link**.

---

## Engineering Highlights

| Capability | Implementation |
| :--- | :--- |
| **Geospatial Technician Dispatch** | Combines live employee GPS telemetry (`PATCH /api/employees/:id/location`) and prior job locations with Nominatim geocoding + Haversine distance calculation (`src/utils/geo.ts`) to assign the closest conflict-free technician — or propose alternative slots (`MAX_SUGGESTED_SLOTS`) when everyone is busy. |
| **Race-Condition & Double-Booking Safety** | Wraps bookings and reschedules in short PostgreSQL transactions with buffer-window overlap detection (`APPOINTMENT_BUFFER_MINUTES`) and idempotent request handling so simultaneous callers never double-book a technician. |
| **Stateless Streamable HTTP MCP Server** | Exposes **11 structured MCP tools** at `POST /mcp` (`@modelcontextprotocol/sdk`), reusing the exact same service layer as REST controllers with zero duplicated business logic and constant-time API key verification (`timingSafeEqual`). |
| **Hardened Auth & Fine-Grained RBAC** | Argon2id password hashing (`64 MiB`, `timeCost: 3`), dual authentication (**encrypted JWE `HttpOnly` cookies** via `jose` + Origin validation for browsers, **HS256 Bearer JWT** for mobile/CLI), rotating refresh tokens with reuse detection, and normalized module/action RBAC (`module:action`). |
| **Omnichannel Notifications & Live Tracker** | Unified notification dispatcher (`src/modules/notifications/`) sending customer WhatsApp & Email confirmations with a tokenized live-tracking link (`GET /api/appointments/track/:trackingToken`), technician SMS & Expo push alerts, and persistent delivery logs in PostgreSQL. |
| **Full Auditability & Observability** | Immutable `appointment_events` timeline for every lifecycle transition (`booked`, `rescheduled`, `arrived`, `in_progress`, `completed`, `cancelled`), structured Pino JSON logs with secret redaction, `/health` DB latency probes, and `/metrics`. |
| **Cloud-Native Container CI/CD** | Multi-stage `node:26-bookworm-slim` non-root `Dockerfile` with built-in healthchecks, `X_ZOHO_CATALYST_LISTEN_PORT` support, and a GitHub Actions workflow deploying OCI `linux/amd64` images directly to **Zoho Catalyst AppSail**. |

---

## System Architecture

```mermaid
flowchart LR
    subgraph Clients["Clients & Channels"]
        Voice["LiveKit Voice Agent (SIP Caller)"]
        Admin["Admin Dashboard (Browser)"]
        TechApp["Technician Mobile App"]
        Customer["Customer Tracking Link"]
    end

    subgraph API["MrBooker Server (Express 5 + Node 26)"]
        MCP["POST /mcp\nStateless Streamable HTTP\n(API Key + x-caller-phone)"]
        REST["REST API (/api/*)\nJWE HttpOnly Cookies / Bearer JWT\nRBAC + Origin Check"]
        Docs["Scalar OpenAPI Docs\n(/api-docs & /api-docs.json)"]
        Metrics["Observability\n/health & /metrics (Pino)"]
    end

    subgraph Core["Shared Domain Services (src/modules/*)"]
        Dispatch["Dispatch & Scheduling Engine\nGeo Distance + Slot Buffer"]
        Lifecycle["Appointment State Machine\n+ Audit Event Recorder"]
        Notify["Notification Orchestrator\n+ Branded Templates"]
    end

    subgraph Infra["Data & External Integrations"]
        PG[("Supabase PostgreSQL\nDrizzle ORM")]
        Geo["OpenStreetMap Nominatim\n(Geocoding Cache)"]
        Twilio["Twilio\nWhatsApp & SMS"]
        Resend["Resend\nTransactional Email"]
        Expo["Expo\nPush Notifications"]
    end

    Voice -->|MCP JSON-RPC| MCP
    Admin -->|Cookie Auth + CORS| REST
    TechApp -->|Bearer JWT + GPS| REST
    Customer -->|Public Token| REST

    MCP --> Dispatch
    MCP --> Lifecycle
    REST --> Dispatch
    REST --> Lifecycle

    Dispatch --> Geo
    Dispatch --> PG
    Lifecycle --> PG
    Lifecycle --> Notify

    Notify --> PG
    Notify --> Twilio
    Notify --> Resend
    Notify --> Expo
```

---

## Tech Stack

- **Runtime & Language:** Node.js `v26` (ESM), TypeScript `v7`
- **Web Framework & Docs:** Express `v5`, Scalar (`@scalar/express-api-reference`), OpenAPI `3.0.3`, Zod `v4`
- **AI Agent Protocol:** Model Context Protocol (`@modelcontextprotocol/sdk` — Stateless `StreamableHTTPServerTransport`)
- **Database & ORM:** PostgreSQL (Supabase Transaction Pooler + Direct URL), Drizzle ORM & Drizzle Kit
- **Security:** `argon2` (`argon2id`), `jose` (JWE `EncryptJWT` cookies + `SignJWT` Bearer tokens), `cookie-parser`, Origin validation
- **Messaging & Alerts:** Twilio (`twilio` for SMS & WhatsApp), Resend (`resend` for HTML Emails), Expo Push API
- **Logging & Telemetry:** `pino` (with sensitive header/field redaction) + runtime metrics collector
- **DevOps & Deployment:** Docker (multi-stage non-root build), GitHub Actions CI/CD, Zoho Catalyst AppSail

---

## MCP Voice Agent Server

Mounted at `POST /mcp`, the MCP server enables an AI voice agent (such as a LiveKit SIP agent) to handle complete phone bookings end-to-end. Every session reads the optional `x-caller-phone` SIP header so existing customers are recognized immediately when they call.

| Tool | Purpose | Key Behavior |
| :--- | :--- | :--- |
| `get_caller_context` | Identify incoming caller | Checks `x-caller-phone` against registered customers & active appointments first |
| `get_current_datetime` | Resolve relative dates | Returns current timestamp in `APP_TIMEZONE` (`Asia/Kolkata`) before parsing "today"/"tomorrow" |
| `find_customer` | Search customers | Lookup by normalized phone number or name |
| `create_customer` | Onboard new caller | Registers customer name, phone, address, and optional email |
| `get_service_types` | List service catalog | Returns `plumbing`, `electrical`, `carpentry`, `appliance_repair`, `general` |
| `check_availability` | Slot & proximity check | Validates business hours (`08:00–20:00`), finds nearest technician, suggests alternative slots if full |
| `book_appointment` | Confirm booking | Assigns technician atomically, generates booking code, writes audit event, triggers notifications |
| `list_customer_appointments` | List caller jobs | Lists active or historical appointments for the caller |
| `get_appointment` | Fetch job details | Retrieves status, arrival window, tracking URL, and assigned technician |
| `reschedule_appointment` | Change time slot | Re-validates technician availability / reassigns nearest, records audit event & notifies parties |
| `cancel_appointment` | Cancel job | Marks appointment cancelled safely, logs event, and sends cancellation notifications |

> **Security:** Protect `POST /mcp` in production by setting `MCP_API_KEY` (verified via constant-time `x-api-key` or `Authorization: Bearer` header comparison).

---

## Authentication & RBAC

MrBooker supports **two authentication mechanisms** seamlessly on the same middleware (`src/http/middleware/authenticate.ts`):

1. **Browser Clients (Admin Dashboard):**
   - `POST /api/auth/login` sets encrypted **JWE `HttpOnly` cookies** (`mb_sid` for access, scoped `mb_rt` on `/api/auth` for refresh) without exposing raw tokens in JSON.
   - Cookie-authenticated mutating requests enforce `Origin` / `Referer` validation (`verifyCookieOrigin.ts`).
2. **Non-Browser / Mobile / Service Clients (Technician App & API Integrations):**
   - `POST /api/auth/token` and Bearer `Authorization` headers authenticate with HS256 JWTs + rotating SHA-256 hashed refresh tokens stored in PostgreSQL (`refresh_tokens` table with reuse detection & session revocation).

### Role-Based Access Control Matrix

Permissions follow a normalized `<module>:<action>` schema (`roles`, `permissions`, `role_permissions`):

| Role | `employees` | `appointments` | `customers` | `monitoring` | Scope Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`admin`** | `read`, `create`, `edit`, `delete` | `read`, `create`, `edit`, `delete` | `read`, `create`, `edit`, `delete` | `read` | Full operational & metrics visibility |
| **`employee`** | `read`, `edit` | `read`, `edit` | — | — | Scoped to own profile/GPS & assigned appointments |

---

## API Endpoints

Interactive documentation is served automatically at **`GET /api-docs`** (Scalar UI) and **`GET /api-docs.json`**.

<details>
<summary><strong>View Complete HTTP Route Table</strong></summary>

### Health, Monitoring & Docs
| Method | Endpoint | Auth / Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Server uptime, memory snapshot, and live PostgreSQL latency check |
| `GET` | `/metrics` | `monitoring:read` | Runtime request, appointment, availability-miss, and notification counters |
| `GET` | `/api-docs` | Public | Interactive Scalar OpenAPI 3.0 reference |

### Authentication (`/api/auth`)
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public | Browser login — sets encrypted JWE `HttpOnly` cookies (`mb_sid`, `mb_rt`) |
| `POST` | `/api/auth/token` | Public | Non-browser/mobile login — returns Bearer access & refresh token pair |
| `POST` | `/api/auth/refresh` | Cookie or Body | Rotates refresh token (with reuse detection) and refreshes session |
| `POST` | `/api/auth/logout` | Authenticated | Revokes refresh token and clears auth cookies |
| `GET` | `/api/auth/me` | Authenticated | Returns current authenticated user claims & RBAC permissions |

### Employees & Live GPS (`/api/employees`)
| Method | Endpoint | Permission | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/employees` | `employees:create` | Create a technician + linked RBAC user account |
| `GET` | `/api/employees` | `employees:read` | List technicians (`skill`, active/availability status) |
| `GET` | `/api/employees/:id` | `employees:read` | Get technician profile & current location |
| `PATCH` | `/api/employees/:id/status` | `employees:edit` | Toggle technician availability/active status |
| `PATCH` | `/api/employees/:id/location` | `employees:edit` | Ingest live `latitude` / `longitude` from technician mobile app |
| `PATCH` | `/api/employees/:id/push-token` | `employees:edit` | Register Expo push notification token |
| `DELETE` | `/api/employees/:id` | `employees:delete` | Deactivate/remove employee |

### Appointments, Dispatch & Live Tracker (`/api/appointments`)
| Method | Endpoint | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/appointments/track/:trackingToken` | **Public** | Customer live tracker view (status, technician info, arrival window) |
| `GET` | `/api/appointments/my` | `appointments:read` | Technician's own assigned appointments |
| `GET` | `/api/appointments/availability` | `appointments:read` | Check nearest available technician & suggested slots |
| `GET` | `/api/appointments/by-phone` | `appointments:read` | Lookup customer appointments by phone number |
| `GET` | `/api/appointments/history` | `appointments:read` | Admin audit history across appointments |
| `POST` | `/api/appointments` | `appointments:create` | Book appointment with automatic nearest-available dispatch |
| `GET` | `/api/appointments` | `appointments:read` | List/filter appointments |
| `GET` | `/api/appointments/:id` | `appointments:read` | Get single appointment details |
| `GET` | `/api/appointments/:id/history` | `appointments:read` | Event timeline for a specific appointment |
| `PATCH` | `/api/appointments/:id/reschedule` | `appointments:edit` | Reschedule time window & re-verify availability |
| `PATCH` | `/api/appointments/:id/arrive` | `appointments:edit` | Mark technician arrived on-site + notify customer |
| `PATCH` | `/api/appointments/:id/start` | `appointments:edit` | Mark job in progress + notify customer |
| `PATCH` | `/api/appointments/:id/complete` | `appointments:edit` | Mark job completed + notify customer |
| `PATCH` | `/api/appointments/:id/cancel` | `appointments:delete` | Cancel appointment + record audit event & notify |

</details>

---

## Project Structure

```text
mrbooker-server/
├── .github/workflows/
│   └── ci-cd.yml                 # Typecheck, build, OCI Docker archive & Zoho Catalyst deploy
├── drizzle/                      # Versioned PostgreSQL SQL migrations (0000 - 0003)
├── src/
│   ├── main.ts                   # Immediate 0.0.0.0 bind + graceful shutdown + DB/RBAC warmup
│   ├── config/
│   │   └── env.ts                # Zod-validated runtime configuration & Catalyst port override
│   ├── db/
│   │   ├── index.ts              # Postgres client & Drizzle instance
│   │   ├── seed.ts               # Technician & admin database seed script
│   │   └── schema/               # constants, customers, employees, appointments, notifications, rbac
│   ├── http/
│   │   ├── app.ts                # Express 5 app, CORS, health, metrics, Scalar UI & route mounting
│   │   ├── openapi.ts            # OpenAPI 3.0.3 specification
│   │   └── middleware/           # authenticate (Cookie + Bearer), authorize (RBAC), verifyCookieOrigin, requestLogger
│   ├── mcp/
│   │   ├── http.ts               # Stateless Streamable HTTP router & constant-time API key auth
│   │   ├── server.ts             # 11 voice-agent MCP tools + SIP caller context
│   │   └── helpers.ts            # Consistent MCP tool success/error formatting
│   ├── modules/
│   │   ├── appointments/         # Geospatial dispatch, overlap locks, lifecycle, tracking & history
│   │   ├── auth/                 # Argon2id hashing, JWE cookies, JWT + rotating refresh tokens
│   │   ├── customers/            # Phone-normalized customer management
│   │   ├── employees/            # Dynamic technician CRUD, GPS telemetry & push tokens
│   │   ├── notifications/        # Twilio SMS/WhatsApp, Resend Email, Expo Push & HTML templates
│   │   └── rbac/                 # Role & permission catalog seeding and resolution
│   └── utils/                    # bookingCode, date/timezone windows, geo (Haversine + Nominatim), logger, metrics, response
├── Dockerfile                    # Multi-stage node:26-bookworm-slim production container
├── drizzle.config.ts
└── tsconfig.json
```

---

## Getting Started

### Prerequisites

- **Node.js `26+`** (or Docker for containerized execution)
- **PostgreSQL database** (configured for Supabase connection pooling)

### 1. Install & Configure Environment

```bash
git clone https://github.com/praveen93634/mrbooker-server.git
cd mrbooker-server
npm install
cp .env.example .env
```

Fill in the required variables in `.env`:

```env
DATABASE_URL="postgresql://postgres.<ref>:<password>@<host>:6543/postgres"
JWT_ACCESS_SECRET="replace-with-a-long-random-secret-at-least-32-chars"
PORT=4000
CORS_ORIGINS=http://localhost:3000
```

> Optional integrations (`MCP_API_KEY`, `TWILIO_*`, `RESEND_*`, `EXPO_ACCESS_TOKEN`, `TRACKING_BASE_URL`, `BOOTSTRAP_ADMIN_*`) are gracefully validated via Zod in [`src/config/env.ts`](./src/config/env.ts).

### 2. Run Migrations & Seed Data

```bash
npm run db:migrate
npm run db:seed
```

### 3. Start the Development Server

```bash
npm run dev
```

Verify the server is running:
- **Health Check:** `http://localhost:4000/health`
- **Interactive API Docs:** `http://localhost:4000/api-docs`
- **MCP Endpoint:** `POST http://localhost:4000/mcp`

### Useful Scripts

| Script | Description |
| :--- | :--- |
| `npm run dev` | Start hot-reloading TypeScript server via `tsx watch` |
| `npm run typecheck` | Run strict TypeScript typechecking (`tsc --noEmit`) |
| `npm run build` | Compile TypeScript into `build/` |
| `npm start` | Run compiled production entrypoint (`node build/main.js`) |
| `npm run db:generate` | Generate Drizzle SQL migrations from schema |
| `npm run db:migrate` | Apply pending database migrations |
| `npm run db:seed` | Seed initial technicians and admin accounts |
| `npm run db:studio` | Launch Drizzle Studio visual database explorer |

---

## Docker & Cloud Deployment (CI/CD)

### Run Locally with Docker

```bash
docker build --platform linux/amd64 -t mrbooker-server:latest .
docker run --rm -p 4000:4000 --env-file .env mrbooker-server:latest
```

### Automated Deployment via GitHub Actions -> Zoho Catalyst AppSail

Pushing to `main` triggers [`.github/workflows/ci-cd.yml`](./.github/workflows/ci-cd.yml):
1. **CI Stage:** Runs `npm ci`, `npm run typecheck`, `npm run build`, and verifies the production `linux/amd64` Docker build.
2. **CD Stage:** Exports an OCI-compliant container archive (`type=oci`) and deploys directly to **Zoho Catalyst AppSail** (`--port 4000`) via `zcatalyst-cli`.

Configure these GitHub Repository Secrets for automated deployment:
- `CATALYST_TOKEN`
- `CATALYST_ORG`
- `CATALYST_PROJECT_ID`
- `CATALYST_DC` (`in`, `us`, `eu`, or `au`)

---

## Author

Built by **Praveen** • Backend & AI Voice Infrastructure for **MrBooker Home Services**
