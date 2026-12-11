# Architecture Diagrams

Mermaid diagrams illustrating AgriBook 2.0's deployment topology, offline-first sync protocol, and immutable accounting relationships.

## 1. System Architecture

```mermaid
flowchart TD
    User["Farmer / Partner / Worker Mobile PWA"]
    Admin["Super Admin Portal"]
    IDB["IndexedDB Offline Outbox + Photo Queue"]
    SW["VitePWA Workbox Service Worker"]
    Vercel["Vercel Edge (/api/* rewrite)"]
    API["Node 22 + Express 4 API (/api/v1)"]
    Auth["JWT + WebAuthn + Rate Limiter"]
    Services["Domain Services (Zod + Pure Math)"]
    Mongo["MongoDB Atlas (Replica Set Transactions)"]
    APMC["data.gov.in Mandi API"]
    Weather["Open-Meteo / NASA POWER"]
    Push["Web Push (VAPID)"]
    Cron["External Scheduler (cron-job.org)"]

    User --> SW
    User <--> IDB
    SW --> Vercel
    Admin --> Vercel
    Vercel --> API
    API --> Auth
    Auth --> Services
    Services --> Mongo
    Services --> APMC
    Services --> Weather
    Services --> Push
    Cron -->|"x-job-secret /api/v1/jobs/run"| API
```

## 2. Offline-First Write & Conflict Sync Flow

```mermaid
sequenceDiagram
    participant UI as React Form / Sheet
    participant IDB as IndexedDB Outbox
    participant Net as Axios Sync Interceptor
    participant API as Express /api/v1
    participant DB as MongoDB Transaction

    UI->>UI: Record expense with client_uuid
    alt Online
        UI->>API: POST /expenses (client_uuid, base_updated_at)
        API->>DB: Upsert by (farm_id, client_uuid) + post PartnerLedger
        DB-->>API: Committed doc + new hash
        API-->>UI: 201 Created (sync_state: synced)
    else Offline or Timeout
        UI->>IDB: Queue mutation + compressed 1200px receipt photo
        UI-->>UI: Show pending sync badge
        Note over IDB,Net: Browser triggers online event
        IDB->>Net: Flush queued items FIFO
        Net->>API: Replay POST / PATCH (client_uuid)
        alt Conflict Detected (409)
            API-->>Net: Return server copy + conflict details
            Net-->>UI: Move to /sync conflict resolver (audit loser)
        else Clean Replay
            API-->>Net: 200 / 201 Idempotent success
            Net-->>IDB: Remove item & invalidate React Query
        end
    end
```

## 3. Core Accounting & Ledger Data Model

```mermaid
erDiagram
    FARM ||--o{ PLOT : owns
    FARM ||--o{ CROP_CYCLE : runs
    FARM ||--o{ USER : has
    PLOT ||--o{ CROP_CYCLE : hosts
    CROP_CYCLE ||--o| PARTNERSHIP : optional
    CROP_CYCLE ||--o{ EXPENSE : records
    CROP_CYCLE ||--o{ SALE : records
    CROP_CYCLE ||--o{ SPRAY_LOG : tracks
    CROP_CYCLE ||--o{ ATTENDANCE : logs
    PARTNERSHIP ||--o{ SPLIT_RULE : configures
    PARTNERSHIP ||--o{ PARTNER_LEDGER : chains
    PARTNERSHIP ||--o{ PARTNER_ADVANCE : tracks
    EXPENSE }o--|| EXPENSE_CATEGORY : belongs_to
    USER ||--o{ WORKER_RATE : effective_rates
    USER ||--o{ WORKER_PAYMENT : paid_via
    SALE ||--o{ RECEIPT : settled_by
```
