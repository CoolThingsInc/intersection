# The documentation

For people who use Intersection: programs, keys, limits, installation. The gateway serves these pages itself, for its own version and with the reader's address in the examples. How the code works is explained in [internals](../internals/README.md).

- **Two languages.** Change `docs/en/PAGE.md` and `docs/ru/PAGE.md` together. The Russian page is written, not translated word by word. If only one had to change, say so: `mise run docs:same PAGE`.
- **Blocks between `<!-- gen:… -->` and `<!-- /gen -->` come from the program.** Change the program, then run `mise run docs:fill`. Never edit them by hand.
- **Examples run.** A block with `test=` is executed against a gateway. Its address is always `https://ix.example.com`.
- **Every refusal has a page:** `errors/CODE.md` in both languages, with `fix:` in its head.
- **A new page needs a place** in the menu of `tools/docs/config.ts` or a link to it. A link to a heading needs a fixed name there: `## Undo {#undo}`.
- **Say what to do first,** then why. Short sentences, words of the console as they are on the button. The words that are refused are `banned` in `tools/docs/words`.
- **Screenshots** in `screens/` come from `mise run screens`, in both themes. A page names the light one, the dark one is found by itself. Never put one of a real installation there.
- **Numbers need a source:** a measurement in `bench/results`, or the program itself.

```sh
mise run docs:fill    # after any change in the program or in a page
mise run docs         # pages, links, examples, both languages
```
