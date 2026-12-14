---
paths:
  - 'src/app/**'
  - 'src/bootstrap/**'
  - 'src/platform/**'
  - 'src/native/**'
  - 'src/services/**'
  - 'src/config/**'
  - 'src/features/*.ts'
  - 'src/features/*/manifest*.ts'
---

# Hosts, ports, start-up, the feature registries

Review rules; the layer policies, `check:import-cycles` and the
`core-portability` Jest project hold the rest. Why: `docs/architecture.md`
§ Layers, § Platform ports, § Five registries.

- The registry split is load-bearing: navigation iterates `registry.ts`; launch-path code reads `registry.static.ts` (i18n, push routes) and `registry.cache.ts` (type policies); the write kernel reads `registry.data.ts`, the feed engine `registry.feed.ts`. Shell wiring goes in `manifest.static.ts`, never an import of `registry.ts`. `choice`
- A host registers its presenters, its session steps (`registerSessionHost`) and its start-up steps (`StartupHost`); persisted stores hydrate when the host starts them (`startPersistedStores`). `choice`
- `docs/architecture.md` § Layers lists exactly the core's paths (`tsconfig.core.json`'s `include`, read by `scripts/lib/layers.js`), and § Platform ports exactly the members of `PlatformServices` (`src/platform/ports.ts`): a change to either updates the doc. `choice`
- Every metric an emitter sends (`Telemetry.histogram`/`increment`/`gauge`/`counter`, `emitHistogram`, …) has a row in `docs/telemetry-setup.md` § Metric Reference, and every documented metric has an emitter. `choice`
