# The database

SQLite, and during an upgrade the old and the new version write to the same file for up to an hour. Most rules come from that. Each was paid for with a failure; [how the writing works](../../../ARCHITECTURE.md#the-database).

- **Columns are only added.** Add a migration with the next version at the end of `schema.blood`, with a default the old version can live with. Never edit one that is released. Remove or rename a column one release after nobody reads it.
- **Add nothing to `request`.** The whole table would be read while everybody waits. A new fact goes into its `details`.
- **`INSERT` names its columns.** Otherwise the old version breaks on the new one.
- **Open only with `ix.store.options()`.**
- **Long writes come in pieces of 500 rows** with `ix.store.let_others_write()` between them. The scribe that cannot write for too long ends the process.
- **`UPDATE` and `DELETE` are fast in two cases only:** the condition names the whole primary key, or one indexed column. For anything else `SELECT` first, then change row by row.
- **Changes are written to the audit log in the same transaction.**

## Checks

1. `blood test ix/src/store`. For a migration add a case to `schema_tests.blood`: a database of the version before, with rows in it, goes on.
2. `mise run crash`: the writing half is killed 500 times and no record may be lost.
3. `mise run crowd` when a write can touch many rows.
