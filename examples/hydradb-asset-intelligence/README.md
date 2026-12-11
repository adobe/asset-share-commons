# Synthetic creative asset relationship recommendations and reverse dependency impact

Opt-in standalone Node.js 22+ reference example. AI-assisted. This is an initial synthetic-fixture demonstration, not a deployed Adobe integration. It does not change upstream CLI, Sling/OSGi, permissions or search behavior. No production data is permitted. Input is a normalized synthetic fixture, not a parser for Adobe exports.

## Run

```sh
node --test graph.test.mjs
node cli.mjs fixture.json Asset:hero
```

## Optional live validation

Create a dedicated disposable HydraDB graph with the legacy Cypher engine; consult https://github.com/hydra-db/hydradb/blob/main/USING-HYDRADB.md. Use a single writer. Set environment variables `HYDRADB_URL`, `HYDRADB_GRAPH`, `HYDRADB_CELL`, `HYDRADB_NAMESPACE`, `HYDRADB_TOKEN`, and `HYDRADB_DISPOSABLE=yes`. Run:

```sh
node cli.mjs fixture.json Asset:hero --live
node cli.mjs fixture.json Asset:hero --live
```

The live mode preflights IDs, uses documented parameterized batch writes, propagates bookmarks, verifies actual adjacency against the fixture, then computes bounded evidence reports from the returned graph. Snapshot IDs change when graph content changes; old snapshots are retained, not reconciled or deleted. Use a dedicated test instance and remove its disposable data after validation. No rollback across requests, no concurrent writers, no server-side ACL integration, no production guarantees. Client timeouts do not cancel server execution.

The same round trip is available as a test, skipped unless those variables are set:

```sh
HYDRADB_URL=http://127.0.0.1:8443 HYDRADB_GRAPH=default HYDRADB_CELL=cell-0 \
HYDRADB_NAMESPACE=default HYDRADB_TOKEN=local-development-token-32-bytes \
HYDRADB_DISPOSABLE=yes node --test graph.test.mjs
```

Those values match the single-node `docker run` recipe in the [HydraDB README](https://github.com/hydra-db/hydradb#readme). Live mode and this test passed against `ghcr.io/hydra-db/hydradb` v0.5.0 with the default `legacy` Cypher engine, including a repeated run, a 128-record / 512-link fixture and a rejected token. A deployed TLS endpoint and multi-node clusters have not been validated.

## Follow-up

Confirm maintainer interest and preferred location; map actual Adobe fixture schemas, implement authorization and Adobe runtime integration where applicable, validate against a deployed HydraDB endpoint and repository CI, and measure performance on a documented workload.
