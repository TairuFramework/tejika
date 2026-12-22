---
"@tejika/db": patch
---

Type the `stores` of `openLocalDatabase` as `Array<AnyStoreDefinition>`, so stores with their own tables are accepted with Kysely 0.29.10.
