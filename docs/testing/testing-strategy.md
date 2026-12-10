# Testing strategy

One runner (Vitest) across the workspace. Supertest for HTTP. Playwright for browser E2E, introduced in Phase 2 when there are user flows to drive.

## Layers

| Layer       | Command                 | Needs           | What belongs here                                                                                             |
| ----------- | ----------------------- | --------------- | ------------------------------------------------------------------------------------------------------------- |
| Unit        | `pnpm test`             | Nothing         | Pure logic: pricing, state machines, validators, mappers. Also the HTTP pipeline with infrastructure replaced |
| Integration | `pnpm test:integration` | `pnpm infra:up` | Anything whose correctness depends on PostgreSQL or Redis: constraints, RLS, locking, transactions, queues    |
| E2E         | Phase 2 onwards         | Full stack      | The 32 scenarios in the specification, through the browser                                                    |

## Rules

1. **Database behaviour is tested against the database.** Tenant isolation, exclusion constraints, and row locking are never asserted against mocks. A mocked Prisma client cannot tell you whether a double booking is prevented.
2. **Concurrency is tested concurrently.** Booking and payment race tests issue real parallel requests and assert on the exact number of successes.
3. **Money is tested with tables.** Pricing and ledger tests are table-driven with expected values written out by hand, including rounding edges.
4. **Security properties are tests.** Each phase adds tests that an unauthenticated, unauthorised, or wrong-tenant caller is refused, and that error bodies do not leak internals.
5. **A test is reported as passing only if it ran.** Phase reports quote the counts printed by the runner.

## File conventions

- `src/**/*.spec.ts` — unit tests, next to the code.
- `test/**/*.integration.spec.ts` — integration tests (API).
- NestJS tests compile with SWC so decorator metadata is emitted (`apps/api/vitest.config.ts`).

## Current coverage (Phase 1)

| Project    | Unit tests    | Covers                                                                                |
| ---------- | ------------- | ------------------------------------------------------------------------------------- |
| config     | 12            | Environment schema: defaults, coercion, rejection, no values in errors                |
| validation | 13            | Pagination and sort parsing, including injection-shaped input                         |
| sdk        | 5             | Envelope unwrapping, error mapping, transport failure                                 |
| worker     | 7             | Redis URL parsing, job routing                                                        |
| api        | 25            | Error mapping, validation pipe, request IDs, health endpoints, CORS, security headers |
| api        | 5 integration | Readiness against real services, runtime role privileges, extensions                  |

The web app has no tests yet: it contains one status component and no business logic. Browser tests start in Phase 2.
