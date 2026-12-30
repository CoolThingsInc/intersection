# The console

React 19, TanStack Query, Tailwind 4, Radix. Static files that the gateway serves, for people who are not programmers too.

```sh
mise run console          # http://localhost:5173 beside a made-up gateway
mise run console-check    # types, tests, build
```

For the simulator, open `/dev/scene/empty` or `/dev/scene/customers` for other companies, `/dev/as/NAME` to be somebody else, `/dev/silent/on` for a gateway that does not answer.

| You need | Take |
|---|---|
| A button, switch, dialog, table state, copy field | `src/ui`, all of it exported from `src/ui/index.tsx` |
| A colour, size or shadow | the tokens in `src/styles/tokens.css`. Green, amber and red only ever mean a state |
| Money, numbers, durations, dates | `src/lib/words.ts` and `src/lib/time.ts`. Nothing had a price: show that, not `$0` |
| Data | `src/api/requests.ts`, with the types of `src/api/types.ts` |
| A call the made-up gateway does not know | add it to `dev/api.ts` and `dev/world.ts` in the same change |

- **A label must be understood without an explanation.** If it needs a caption, choose better words. Do not describe the interface inside the interface.
- **Show errors of the API as they come.** The server writes them for people.
- **What a role may not do is not shown.** The server decides; the console only follows `GET /state`.
- **It is plain what a press has done.** A window opens over the page and never changes it: closing, Escape and Back lead to the same row. A window that has saved closes and says so in a toast (`useSaved`). What was made appears where you are, and the toast offers to open it. A button that waits shows it.
- **Every screen works** empty, loading, with an error, with very long names, on a phone, in the light and the dark theme, and with the keyboard alone.

Before review, run `mise run console-check` and `mise run build`. Open the console link from `out/ix dev --port 0` in a browser. After a fix button, repeat the original request and check its status and reason. Saving a rule is not proof the request passes. For Allow, run `bun test ./tests/clients/console.test.ts`. Use only simulated data for pull request screenshots. If a screen of `docs/screens` looks different now, run `mise run screens`.
