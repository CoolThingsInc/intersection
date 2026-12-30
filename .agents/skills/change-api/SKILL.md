---
name: change-api
description: Add or change a call or a field of the Intersection API under /api. Use for any change that the console, a script or `ix api` can see.
---

# Change the API

Decide on the contract first, because the server, the console and scripts follow it.

1. **The contract:** the call or the field, its shape, and who may use it: owner, admin, member, viewer. An unknown field stays a 400, somebody else's thing a 404.
2. **The server, `ix/src/manage`** (people, sign-in and SCIM are in `ix/src/access`): the shape in `shapes.blood` or `setup_shapes.blood`, what is accepted in `input.blood`, the rule with its role in the table that `describe.blood` walks through. A call without a description does not compile. Money is `…_nusd`, time RFC 3339, `null` means no value.
3. **An example** in `examples.blood`. A test sends it and compares the answer with the shape.
4. **A write** changes the database and the audit log in one transaction and answers with the fresh state.
5. **The console:** `console/src/api/types.ts`, `requests.ts`, then `console/dev/api.ts` and `world.ts`, then the screen.
6. **The setup file:** does `ix apply` need it too? `ix/src/apply` and `config/apply.schema.json`.
7. **Documentation:** `mise run docs:fill`, then the pages in both languages.

Checks: `blood test ix/src/manage`, `mise run check`, `mise run console-check`, `mise run docs`.

Scripts of other people use this API. Add; do not rename or remove.
