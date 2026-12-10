# RentFlow — Development Roadmap

Sequencing and milestones. Detailed scope per phase is in `IMPLEMENTATION_PLAN.md`; live status is in `PROGRESS.md`.

## Milestones

| Milestone                         | Phases | What becomes possible                                                                           |
| --------------------------------- | ------ | ----------------------------------------------------------------------------------------------- |
| **M0 — Foundation**               | 1      | The stack boots, builds, and is checked by CI                                                   |
| **M1 — Secure multi-tenant core** | 2, 3   | Tenants register, staff sign in, permissions and plan limits are enforced, tenants are isolated |
| **M2 — Catalogue and pricing**    | 4, 5   | A tenant models any rental business and gets deterministic quotes                               |
| **M3 — Booking engine**           | 6      | Bookings are taken without double booking, including under concurrency                          |
| **M4 — Operations and money**     | 7, 8   | Full rental lifecycle with contracts, payments, deposits, refunds, and a reconciling ledger     |
| **M5 — Customer-facing**          | 9      | Public booking site and customer portal                                                         |
| **M6 — Support systems**          | 10, 11 | Maintenance, notifications, reports, AI assistant                                               |
| **M7 — Production readiness**     | 12     | Audit, security and E2E results, deployment and recovery procedures                             |

## Dependency graph

```
P1 ──► P2 ──► P3 ──► P4 ──► P5 ──► P6 ──► P7 ──► P8 ──► P9
                                    │             │
                                    └──► P10 ◄────┘
                                          │
                                          ▼
                                         P11 ──► P12
```

- P6 cannot start before P4 and P5: availability needs inventory, bookings need prices.
- P8 depends on P7 for charges produced at check-in.
- P9 reuses P6–P8 endpoints with customer-scoped authorisation; it adds no new business rules.
- P10 notifications are wired to events emitted from P6–P8. The event bus exists from P2, so earlier phases only emit.
- P12 is a gate, not a place to defer testing. Every phase ships its own tests.

## Highest-risk work, scheduled early on purpose

| Risk                  | Where it is retired                                                          |
| --------------------- | ---------------------------------------------------------------------------- |
| Tenant isolation      | P2 — RLS and the isolation test suite exist before any business table        |
| Double booking        | P6 — constraint and concurrency tests are the first thing built in the phase |
| Financial correctness | P5 (pricing as a pure function) and P8 (ledger invariants as tests)          |

## Definition of done for a phase

1. Backend, frontend, and migrations for the phase are implemented.
2. `pnpm lint`, `pnpm typecheck`, `pnpm build`, and the phase's tests were run and pass.
3. Security review of the phase's endpoints: authentication, permission, tenant scope, validation, rate limiting where relevant.
4. Module documentation under `docs/` is updated.
5. `PROGRESS.md` and `CHANGELOG.md` are updated, including known gaps.

## Out of scope until a real dependency exists

- Live payment gateway credentials and certification.
- Live SMS provider.
- Third-party e-signature provider contract.
- Legal review for Data Privacy Act and BIR compliance.

Each has an adapter or documented hook so that it is configuration plus one adapter class, not a redesign.
