# Türkiye Route Planner

An offline, non-AI itinerary planner for multi-center trips across Türkiye. It
uses synthetic local fixtures and deterministic rules to compare lodging,
transit, date windows, budget, and trip pace. It makes no live bookings and
does not connect to external services.

## Run locally

Requires Node.js 22 or later. No package installation or internet connection is
needed.

```sh
npm start
```

Open <http://localhost:3000>. Run the test suite with:

```sh
npm test
```

## Current planning model

The fixture catalog covers Istanbul, Cappadocia, Bodrum, Ölüdeniz, Antalya,
Uludağ, Erciyes, and Palandöken. All prices, room counts, timetables, and
seasonal rules are synthetic examples, not current travel or availability
information.

Enter an ordered route, travel date, total nights, travelers, budget, pace, and
any required activities. The solver searches night allocations, lodging
options, and available transit paths, rejects seasonal or occupancy conflicts,
and returns a Pareto-ranked set by cost, travel time, and pace fit. Skiing uses
a December–March window and requires ski and cold-weather gear. Beach and
boat-tour activities use a May–October window; destinations remain available
for other activities outside that season.

The solver intentionally accepts the route order from the traveler; it does
not yet permute destinations. Hotel holds are local, temporary, and backed by
an append-only journal. Hold coordination is serialized within one Node.js
process; this prototype is not a distributed booking service and must not be
scaled across processes without adding shared locking.

## Local API

- `GET /api/health` — process health.
- `GET /api/catalog` — synthetic destinations, lodgings, activities, and routes.
- `POST /api/itineraries` — solve a route. Body fields: `route` (ordered city
  IDs), `startDate` (`YYYY-MM-DD`), `nights`, `travellers`, optional
  `maxBudget`, `pace` (`relaxed`, `balanced`, or `fast`), `activities` (map of
  city IDs to activity IDs), and `packing` (gear IDs).
- `POST /api/holds` — atomically hold every lodging stay in a package. Body:
  `stays` with `propertyId`, `checkIn`, `checkOut`, and optional `rooms`.
- `DELETE /api/holds` — release holds by `holdIds`.

The local journal is written under `data/runtime/`; it is excluded from Git.
The application does not collect accounts or real traveler data.

## Planned milestones

1. Grow and validate the synthetic offline catalog and file-backed repository.
2. Expand seasonal eligibility, activity windows, and gear constraints.
3. Add richer time-dependent transit schedules, connection buffers, and route
   closure scenarios.
4. Extend lodging continuity, room allocation, minimum stays, and blackout
   handling.
5. Improve bounded multi-objective search and route-order exploration.
6. Strengthen durable multi-center holds and recovery behavior.
7. Add a brute-force reference solver, broader randomized tests, and measured
   performance benchmarks.

## License

The source code is licensed under the MIT License; see [LICENSE](LICENSE).
Brand and trademark details are in [NOTICE](NOTICE).
