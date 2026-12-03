# CI diagnosis

Why GitHub CI can fail while the same suite passes locally, and how the pin file
and shard runner close that gap.

Update sibling pins after pushing each sibling's `active-dev` head:

```bash
node tools/update-ci-sibling-shas.mjs
npm run siblings:check
```

| Cause                                 | How CI differs                                                                                                  | Evidence                                                | Fix                                                              | Status                                                      |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------- |
| Sibling heads vs local working copies | CI used to clone `active-dev` tip each run                                                                      | Pin file `ci-sibling-shas.json`; `siblings:check`       | Fetch exact SHAs via `.github/actions/siblings`                  | fixed                                                       |
| `file:` links vs registry             | Runtime resolves `@stallforge/plugin-sdk` via `file:../plugin-sdk`; contracts is version-pinned in the lockfile | `npm ls @stallforge/plugin-sdk`                         | Keep siblings side by side in CI (same layout as local)          | ruled out for plugin-sdk; contracts stays lockfile-resolved |
| Fewer CPUs / slower disk              | GitHub runners share CPU; fixed sleeps flake                                                                    | Worker/cutover waits already poll where changed earlier | Shard runner timeouts + concurrency cap 4                        | fixed                                                       |
| 57P01 from database drops             | Parallel jobs on one server can terminate another backend                                                       | Known flake text in driver output                       | Unique scratch DB names; retry only 57P01 once in `run-pg-shard` | fixed                                                       |
| PostgreSQL version differences        | Push CI is PG 18 only; PG 16 runs nightly                                                                       | `postgres-16` nightly job                               | Keep assertions on shared behavior                               | needs owner log if PG 16 alone fails                        |
| Node 24 vs 26                         | Verify matrix runs both; PG on Node 24 is nightly                                                               | `postgres-node24` nightly job                           | Feature-check APIs at use sites                                  | needs owner log if Node 24 alone fails                      |
| Timing assumptions                    | Wall clocks differ under load                                                                                   | Per-file timeout in shard runner                        | Fail by file name; no silent raise of ceilings                   | fixed                                                       |

First green CI run (owner fills in): _open until recorded_.
