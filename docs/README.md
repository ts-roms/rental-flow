# RentFlow documentation index

The specification requires the documents below. Each one is written in the phase that builds the thing it describes, so that no document describes software that does not exist. Until then, the root-level design documents are the source of truth.

| Required document                     | Status                 | Until written, see                                                 |
| ------------------------------------- | ---------------------- | ------------------------------------------------------------------ |
| `architecture/system-architecture.md` | Phase 12 consolidation | [ARCHITECTURE.md](../ARCHITECTURE.md)                              |
| `architecture/module-architecture.md` | Phase 12 consolidation | [ARCHITECTURE.md](../ARCHITECTURE.md) §3                           |
| `architecture/multi-tenancy.md`       | Phase 2                | [ARCHITECTURE.md](../ARCHITECTURE.md) §4                           |
| `database/erd.md`                     | Grows from Phase 2     | [DATABASE_DESIGN.md](../DATABASE_DESIGN.md)                        |
| `database/database-schema.md`         | Grows from Phase 2     | [DATABASE_DESIGN.md](../DATABASE_DESIGN.md)                        |
| `database/migrations.md`              | **Written**            | [database/migrations.md](database/migrations.md)                   |
| `api/api-reference.md`                | Grows from Phase 2     | Live OpenAPI at `/api/docs`                                        |
| `api/authentication.md`               | Phase 2                | [ARCHITECTURE.md](../ARCHITECTURE.md) §5                           |
| `modules/booking.md`                  | Phase 6                | [IMPLEMENTATION_PLAN.md](../IMPLEMENTATION_PLAN.md)                |
| `modules/rentals.md`                  | Phase 7                | [IMPLEMENTATION_PLAN.md](../IMPLEMENTATION_PLAN.md)                |
| `modules/payments.md`                 | Phase 8                | [IMPLEMENTATION_PLAN.md](../IMPLEMENTATION_PLAN.md)                |
| `modules/customers.md`                | Phase 9                | [IMPLEMENTATION_PLAN.md](../IMPLEMENTATION_PLAN.md)                |
| `modules/maintenance.md`              | **Written**            | [modules/maintenance.md](modules/maintenance.md)                   |
| `modules/notifications.md`            | **Written**            | [modules/notifications.md](modules/notifications.md)               |
| `modules/ai-assistant.md`             | Phase 11               | [ARCHITECTURE.md](../ARCHITECTURE.md) §12                          |
| `modules/reports.md`                  | Phase 11               | [IMPLEMENTATION_PLAN.md](../IMPLEMENTATION_PLAN.md)                |
| `security/security-architecture.md`   | Phase 2                | [ARCHITECTURE.md](../ARCHITECTURE.md) §4–5                         |
| `security/threat-model.md`            | Phase 2                | [PROJECT_ANALYSIS.md](../PROJECT_ANALYSIS.md) §5                   |
| `security/tenant-isolation.md`        | Phase 2                | [ARCHITECTURE.md](../ARCHITECTURE.md) §4                           |
| `deployment/local-development.md`     | **Written**            | [deployment/local-development.md](deployment/local-development.md) |
| `deployment/staging.md`               | Phase 12               | —                                                                  |
| `deployment/production.md`            | Phase 12               | —                                                                  |
| `deployment/backup-recovery.md`       | Phase 12               | —                                                                  |
| `testing/testing-strategy.md`         | **Written**            | [testing/testing-strategy.md](testing/testing-strategy.md)         |
| `testing/e2e-scenarios.md`            | Grows from Phase 2     | Specification §24                                                  |
| `testing/audit-report.md`             | Phase 12               | —                                                                  |
