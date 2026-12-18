# IVM — Day 2 IAM Architecture & Authentication Flow (Keycloak + Angular + NestJS)

This document details how **Keycloak (Identity Provider)**, **Angular (Public OIDC Client)**, and **NestJS (Stateless Resource Server)** integrate to provide real-world Authentication, JWT Verification, and Role-Based Access Control (RBAC).

---

## 1. End-to-End IAM Architecture Diagram

```mermaid
flowchart TB
    User(["Browser User\n(Admin / Manager / Employee)"])

    subgraph IdP ["Identity Provider — Keycloak (http://localhost:8080)"]
        Realm["Realm: ivm-realm"]
        Client["Public Client: angular-client\n(PKCE S256 Enabled)"]
        Users["Users & Realm Roles:\n• admin_user (Admin)\n• manager_user (Manager)\n• employee_user (Employee)"]
        OIDC["OIDC Endpoints:\n/auth, /token, /logout\n/protocol/openid-connect/certs (JWKS)"]
        Realm --> Client
        Realm --> Users
        Realm --> OIDC
    end

    subgraph FE ["Frontend — Angular SPA (http://localhost:4200)"]
        AuthSvc["AuthService (keycloak-js + Signals)"]
        Guards["Route Guards:\n• authGuard\n• roleGuard('Admin' | 'Manager')"]
        AuthInt["authInterceptor\n(Attaches Bearer JWT, handles 401/403)"]
        Pages["Views:\nDashboard, Products, Categories,\nLedger, Profile & JWT, Manager, Admin"]
        AuthSvc --> Guards --> Pages
        Pages --> AuthInt
    end

    subgraph BE ["Resource Server — NestJS API (http://localhost:3000/api)"]
        JwtGuard["Global JwtAuthGuard\n(Passport + jwks-rsa RS256 Verification)"]
        RolesGuard["Global RolesGuard\n(Checks @Roles(...) against realm_access.roles)"]
        Controllers["Protected Controllers:\nAuth, Dashboard, Products,\nCategories, StockMovements"]
        Public["@Public() HealthController\n(GET /api/health)"]
        JwtGuard --> RolesGuard --> Controllers
    end

    User <-->|"1. Login / SSO Redirect\n(Auth Code + PKCE)"| OIDC
    User <-->|"2. Interacts with SPA"| Pages
    AuthSvc <-->|"3. Token Exchange & Refresh"| OIDC
    AuthInt -->|"4. HTTP + Authorization: Bearer <JWT>"| JwtGuard
    JwtGuard -.->|"5. Fetch & Cache Public Keys (JWKS)"| OIDC
```

---

## 2. Authorization Code Flow with PKCE & Token Verification Sequence

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Angular as Angular SPA (:4200)
    participant Keycloak as Keycloak IdP (:8080/realms/ivm-realm)
    participant NestJS as NestJS API (:3000/api)

    User->>Angular: Click "Sign in with Keycloak"
    Note over Angular: Generate random code_verifier & SHA-256 code_challenge (PKCE)
    Angular->>Keycloak: Redirect to /protocol/openid-connect/auth?response_type=code&code_challenge=...
    Keycloak-->>User: Render Keycloak Login Page
    User->>Keycloak: Submit credentials (e.g. manager_user)
    Keycloak-->>Angular: Redirect back with Authorization Code (?code=...)
    Angular->>Keycloak: POST /protocol/openid-connect/token (code + code_verifier)
    Keycloak-->>Angular: Return RS256 Access Token, ID Token & Refresh Token

    User->>Angular: Navigate to /products or /profile
    Angular->>Angular: authGuard & roleGuard inspect parsed token roles
    Angular->>NestJS: GET /api/auth/profile (Authorization: Bearer <Access Token>)
    NestJS->>Keycloak: Fetch public signing keys (cached) from /certs (JWKS)
    NestJS->>NestJS: JwtStrategy verifies RS256 signature, iss, and exp
    NestJS->>NestJS: RolesGuard checks @Roles(...) vs token.realm_access.roles
    alt Valid token & matching role
        NestJS-->>Angular: 200 OK (User profile / protected data)
    else Missing, tampered, or expired token
        NestJS-->>Angular: 401 Unauthorized
    else Valid token, insufficient role
        NestJS-->>Angular: 403 Forbidden
    end
```

---

## 3. Role-Based Access Control (RBAC) Matrix

| Endpoint / Route | Admin (`admin_user`) | Manager (`manager_user`) | Employee (`employee_user`) | Unauthenticated |
| :--- | :---: | :---: | :---: | :---: |
| `GET /api/health` (`@Public()`) | `200 OK` | `200 OK` | `200 OK` | `200 OK` |
| `GET /api/auth/profile` | `200 OK` | `200 OK` | `200 OK` | `401 Unauthorized` |
| `GET /api/dashboard/summary`, `/products`, `/categories`, `/stock-movements` | `200 OK` | `200 OK` | `200 OK` | `401 Unauthorized` |
| `POST / PATCH` Products, Categories, Stock Adjustments | `200 / 201` | `200 / 201` | `403 Forbidden` | `401 Unauthorized` |
| `DELETE` Products / Categories | `204 No Content` | `403 Forbidden` | `403 Forbidden` | `401 Unauthorized` |
| `GET /api/auth/employee-area` | `200 OK` | `200 OK` | `200 OK` | `401 Unauthorized` |
| `GET /api/auth/manager-area` & `/manager` | `200 OK` | `200 OK` | `403 Forbidden` | `401 Unauthorized` |
| `GET /api/auth/admin-only` & `/admin` | `200 OK` | `403 Forbidden` | `403 Forbidden` | `401 Unauthorized` |

---

## 4. Key Day 2 Concepts Implemented

- **Authentication vs Authorization:** `JwtAuthGuard` verifies *who* the user is (`401` on failure); `RolesGuard` verifies *what* the user is permitted to do (`403` on failure).
- **OAuth 2.0 & OIDC with PKCE:** Angular is a public SPA client (cannot safely store a client secret), so it uses **Authorization Code Flow + PKCE (S256)** via `keycloak-js`.
- **Stateless Resource Server (JWKS):** NestJS never stores passwords or manages login sessions. It verifies RS256 JWT signatures dynamically using Keycloak's public keys from `/protocol/openid-connect/certs`.
- **JWT Structure:** Header (`alg: RS256`, `kid`), Payload (`sub`, `iss`, `exp`, `preferred_username`, `realm_access.roles`), and Signature (cryptographic proof from Keycloak).
- **Frontend vs Backend Responsibility:** Frontend route guards (`authGuard`, `roleGuard`) improve UX; **backend guards (`JwtAuthGuard`, `RolesGuard`) enforce true security**, because frontend code can always be bypassed by calling APIs directly.
