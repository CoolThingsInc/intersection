---
name: add-provider
description: Add a provider of models to the presets of Intersection, or correct its address, formats, models or prices.
---

# Add a provider

Any address that speaks an OpenAI or Anthropic format already works without us: **Providers**, **Your own address**. A preset only saves typing. The rules on presets, checks, errors and connections are in [internals/providers.md](../../../internals/providers.md).

1. **Read the provider's manual,** not somebody's list: the address, which formats it speaks, the header of the key, where the list of models is, how it reports usage and cached tokens.
2. **An entry in `config/presets.json`,** by the pattern of a similar one. `docs` links to the pages you have read. `ask` names a cheap model that will stay.
3. **Prices:** `mise run prices` takes them from models.dev. What is missing or wrong there goes into `config/prices.override.json` with `why`.
4. **Usage is written in a way of its own?** A recorded answer in `tests/vectors/usage.json` with the sum worked out by hand, then `ix/src/usage`.
5. **Errors that mean something of their own:** `tests/vectors/provider-errors.json`, then `ix/src/providers/fault.blood`.
6. **Documentation:** `mise run docs:fill` writes the tables of providers in both languages. Correct the text around them if it is no longer true.

Checks: `blood test ix/src/providers ix/src/usage`, `mise run check`, `mise run docs`.

Try it with a real key if the person you work for has one, through `out/ix dev --keep` and the console. Never ask for a key in the conversation and never write one into a file. Not tried? Say so in the pull request.
