# Asset relationships and page references from a content package, with optional HydraDB indexing

Opt-in Node.js 22+ reference example, AI-assisted. It reads the Asset Share Commons sample content in [`ui.content.sample`](../../ui.content.sample/src/main/content/jcr_root) and answers two questions about an asset: which other assets share its tags, and which pages point at it. It does not change the Sling/OSGi bundles, permissions or search behavior, and it does not read from a running AEM instance.

## What it reads

[`content.mjs`](content.mjs) walks the `.content.xml` files of a FileVault `jcr_root`:

| Source | Record | Links |
| --- | --- | --- |
| `dam:Asset` under `/content/dam` | `Asset` | `IN_FOLDER` to its folder; `TAGGED` to each `cq:tags` value; `HAS_FORMAT` to its `dc:format` |
| `sling:Folder`, `sling:OrderedFolder` under `/content/dam` | `Folder` | `IN_FOLDER` to its parent |
| `cq:Page` with a property value starting with `/content/dam/` | `Page` | `REFERENCES` to that asset or folder |

Page properties found this way in the sample content include the search component's `paths`, and `placeholderPath`, `logoPath` and `missingImage`. Renditions and sub-assets are not records. Keys are repository paths and tag IDs with `/` and `:` replaced by `.`, without the `/content/dam/` or `/content/` prefix.

## Run

```sh
node --test graph.test.mjs
node cli.mjs Asset:asset-share-commons.en.public.pictures.andre-benz-243074.jpg
node cli.mjs Asset:<key> /path/to/another/jcr_root
```

The report contains:

- `tags`, `format`: the asset's own tags and format.
- `sharedTags`: other assets with at least one tag in common, most shared tags first. This is a count of shared tags, not a relevance score.
- `referencedBy`: pages that name the asset, or a folder above it, in a property, with the asset or folder they name.
- `missing`: page properties that point at a DAM path with no asset or folder in the package.

The graph is limited to 128 records and 512 links, which the sample content fits.

## Optional live validation

Create a dedicated disposable HydraDB graph; consult https://github.com/hydra-db/hydradb/blob/main/USING-HYDRADB.md. Use a single writer. Set environment variables `HYDRADB_URL`, `HYDRADB_GRAPH`, `HYDRADB_CELL`, `HYDRADB_NAMESPACE`, `HYDRADB_TOKEN`, and `HYDRADB_DISPOSABLE=yes`. Run:

```sh
node cli.mjs Asset:asset-share-commons.en.public.pictures.andre-benz-243074.jpg --live
```

The live mode preflights IDs, uses documented parameterized batch writes, propagates bookmarks, verifies actual adjacency against the content package, then computes bounded evidence reports from the returned graph. Snapshot IDs change when graph content changes; old snapshots are retained, not reconciled or deleted. Use a dedicated test instance and remove its disposable data after validation. No rollback across requests, no concurrent writers, no server-side ACL integration, no production guarantees. Client timeouts do not cancel server execution.

The same round trip is available as a test, skipped unless those variables are set:

```sh
HYDRADB_URL=http://127.0.0.1:8443 HYDRADB_GRAPH=default HYDRADB_CELL=cell-0 \
HYDRADB_NAMESPACE=default HYDRADB_TOKEN=local-development-token-32-bytes \
HYDRADB_DISPOSABLE=yes node --test graph.test.mjs
```

Those values match the single-node `docker run` recipe in the [HydraDB README](https://github.com/hydra-db/hydradb#readme). Live mode and this test passed against `ghcr.io/hydra-db/hydradb` v0.6.0 with its default Cypher engine (`GRAPH_CYPHER_ENGINE=experimental`), on a fresh store: the sample content (80 records, 204 links) indexed twice gave the same report as offline mode, and a wrong token was rejected. A deployed TLS endpoint and multi-node clusters have not been validated.

## Compatibility and licensing

- HydraDB is not needed for the report: offline mode is the default and gives the same result. Live mode only shows that the graph can be stored in and read back from HydraDB.
- HydraDB is pre-1.0 and its formats change between releases: stores written by 0.5.0 cannot be opened by 0.6.0. The indexed graph is rebuilt from the repository files on each run, so nothing here needs to survive an upgrade.
- HydraDB is under the [Elastic License 2.0](https://github.com/hydra-db/hydradb/blob/main/LICENSE), which restricts offering it as a hosted service. This example does not bundle or redistribute HydraDB; it calls the HTTP API of an instance you run, and that license is yours to review.

## Limits

- The package on disk is the input. Content authored on an instance, ACLs and closed user groups are not seen, so the report must not be used to decide what a user may view.
- References are found by property value, so a path built at runtime by a component is missed.
- Follow-up, if maintainers want it: read from a running instance through the Assets HTTP API or QueryBuilder with the caller's permissions.
