# Recursive optimization reference example

Offline hybrid search ranking example using synthetic pre-scored lexical, semantic and metadata features. Measures NDCG@3 on labeled queries; excludes unauthorized assets before ranking or evaluating. Does not implement AEM authorization or live embeddings: a future adapter must enforce the actual AEM permissions before supplying candidates.

## Run locally

Requires Node.js 18+; no dependencies, network, or credentials.

```sh
node examples/recursive-asset-retrieval/demo.mjs
node examples/recursive-asset-retrieval/test.mjs
```

## Algorithm

A bounded hill-climbing search tests candidate policies against training fixtures. Every operator is explored initially; subsequent selections use its mean observed improvement with seeded exploration. Constraints are checked before scoring. The untouched holdout is evaluated once after search; candidates must improve both training and holdout to be recommended. JSON output contains baseline, candidate, scores, operator learning history and approval requirement. The example does not apply any recommendation automatically. Fixture results demonstrate mechanics only, not real-world gains. Use fresh independent evaluation sets before real adoption.

## Scope

Standalone experimental example, no change to production runtime. Optional model adapters, persistent on-disk history across runs and live product integration are follow-up work. This is an adaptive search demonstration, not LLM retraining.
