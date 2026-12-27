# MrBooker Server — RBAC & Auth Guide

A practical reference for how **Authentication** and **Role-Based Access Control (RBAC)** work in `mrbooker-server`.

---

## 1. Core Security Pipeline (3 Checkpoints)

Every protected request passes through three checks in order:

```text
Incoming Request
   │
   ▼
[1] authenticate (src/http/middleware/authenticate.ts)
   ├─ Missing / invalid / expired JWT ──▶ 401 Unauthorized
   └─ Valid JWT ──▶ attaches claims to req.user
   │
   ▼
[2] authorize(module, action) (src/http/middleware/authorize.ts)
   ├─ req.user.permissions lacks "<module>:<action>" ──▶ 403 Forbidden
   └─ Permission present ──▶ enters controller
   │
   ▼
[3] Row-Level Ownership Check (controllers / services)
   ├─ req.user.role === 'admin'    ──▶ allowed across ALL records
   └─ req.user.role === 'employee' ──▶ restricted strictly to req.user.employeeId
```

---

## 2. Permission Model (`<module>:<action>`)

Defined in `src/modules/rbac/rbac.constants.ts`:

| Module | Available Permissions |
| :--- | :--- |
| `employees` | `employees:read`, `employees:create`, `employees:edit`, `employees:delete` |
| `appointments` | `appointments:read`, `appointments:create`, `appointments:edit`, `appointments:delete` |
| `customers` | `customers:read`, `customers:create`, `customers:edit`, `customers:delete` |
| `monitoring` | `monitoring:read` |

---

## 3. Roles & Data Scope

| Role | Granted Permissions | Data Scope |
| :--- | :--- | :--- |
| **`admin`** | All 13 permissions (`read`, `create`, `edit`, `delete`) | **`all`** — full access across all employees, appointments, customers, and `/metrics` |
| **`employee`** | `appointments:read`, `appointments:edit`, `employees:read`, `employees:edit` | **`own` only** — can only read/start/complete appointments assigned to their `employeeId`, and view/update their own profile, status, and GPS location |

---

## 4. Database Tables (`src/db/schema/rbac.ts`)

```text
users ──(role_id)──▶ roles ◀── role_permissions ──▶ permissions
  │                                                  (code: "employees:create")
  └─(employee_id, nullable)──▶ employees

refresh_tokens ──(user_id)──▶ users
```

- **`roles`**: `admin`, `employee`
- **`permissions`**: `<module>:<action>` rows with unique `(module, action)` and unique `code`
- **`role_permissions`**: many-to-many join between `roles` and `permissions`
- **`users`**: stores `email`, Argon2id `password_hash` (`src/modules/auth/password.service.ts`), `role_id`, nullable `employee_id`, `is_active`, `last_login_at`
- **`refresh_tokens`**: stores SHA-256 `token_hash`, `family_id`, `expires_at`, `revoked_at`, `replaced_by_id`

On startup, `ensureRbacSeeded()` (`src/modules/rbac/rbac.service.ts`) idempotently seeds roles, permissions, role mappings, and (when `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` are set in `.env`) the initial admin account.

---

## 5. Token & Rotation Flow (`src/modules/auth/`)

1. **Browser Login (`POST /api/auth/login`)**:
   - Verifies email + password against the Argon2id hash (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`).
   - Sets two **`HttpOnly` cookies** automatically (`mrbooker_access_token` on `path: '/'`, `mrbooker_refresh_token` on `path: '/api/auth'`) and omits raw tokens from the JSON response.
   - Cookie-authenticated state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) require a valid `Origin` (or `Referer`) matching `CORS_ORIGINS` or same host.
2. **Non-Browser Login (`POST /api/auth/token`)**:
   - Intended for mobile apps, CLI tools, or scripts; returns `accessToken` and `refreshToken` in the JSON body (`Authorization: Bearer <token>`). If an invalid `Bearer` header is explicitly sent, `authenticate` rejects it (`401`) without falling back to cookies.
3. **Refresh (`POST /api/auth/refresh`)**:
   - Validates the refresh token (from body for non-browser clients, or `mrbooker_refresh_token` cookie for browsers).
   - **Token rotation**: marks the old token revoked (`replaced_by_id`) and issues a fresh access + refresh token pair in the same `family_id`, re-reading the user's permissions from Postgres.
   - **Reuse detection**: if an already-revoked refresh token is presented again, revokes the entire `family_id`, clears cookies (if cookie mode), and returns `401`.
4. **Logout (`POST /api/auth/logout`)**:
   - Revokes the current refresh token (or all active sessions for the user with `{ allDevices: true }`) and clears both `HttpOnly` cookies.

---

## 6. Endpoint Access Matrix

| Endpoint | Auth | Permission | Admin | Employee |
| :--- | :--- | :--- | :--- | :--- |
| `GET /health`, `GET /api-docs*`, `POST /api/auth/login`, `/token`, `/refresh` | Public | — | Allowed | Allowed |
| `POST /api/auth/logout`, `GET /api/auth/me` | Required | Authenticated user | Own profile/session | Own profile/session |
| `GET /metrics` | Required | `monitoring:read` | Allowed | `403` |
| `POST /api/employees` | Required | `employees:create` | Allowed (can also pass `email` + `password` to create login) | `403` |
| `DELETE /api/employees/:id` | Required | `employees:delete` | Allowed (soft-deactivates if bookings exist; hard-deletes otherwise) | `403` |
| `GET /api/employees`, `GET /api/employees/:id` | Required | `employees:read` | All employees | Own `employeeId` only (`403` on others) |
| `PATCH /api/employees/:id/status`, `/location` | Required | `employees:edit` | Any employee | Own `employeeId` only (`403` on others) |
| `GET /api/appointments/my` | Required | `appointments:read` | Own `employeeId` if linked (`403` if unlinked) | Own assigned appointments only |
| `GET /api/appointments` | Required | `appointments:read` | All appointments | Filtered to `WHERE employee_id = req.user.employeeId` |
| `GET /api/appointments/:id` | Required | `appointments:read` | Any appointment | Only if `appointment.employeeId === req.user.employeeId` (`403` on others) |
| `GET /api/appointments/availability`, `/by-phone` | Required | `appointments:read` | Allowed | `403` (admin-only dispatch/support) |
| `POST /api/appointments` | Required | `appointments:create` | Allowed | `403` |
| `PATCH /api/appointments/:id/reschedule` | Required | `appointments:edit` | Allowed | `403` |
| `PATCH /api/appointments/:id/start`, `/complete` | Required | `appointments:edit` | Any appointment | Only own assigned appointments (`403` on others) |
| `PATCH /api/appointments/:id/cancel` | Required | `appointments:delete` | Allowed | `403` |
| `POST /mcp` | Optional `MCP_API_KEY` | — | Dedicated API key for voice agent | Dedicated API key for voice agent |

---

## 7. Quick Key Files

- RBAC constants & catalog: `src/modules/rbac/rbac.constants.ts`
- Startup seeding & role lookup: `src/modules/rbac/rbac.service.ts`
- Auth routes/controller/service/tokens/passwords: `src/modules/auth/*`
- Middleware guards: `src/http/middleware/authenticate.ts`, `src/http/middleware/authorize.ts`
- Employee & Appointment scoping: `src/modules/employees/*`, `src/modules/appointments/*`
