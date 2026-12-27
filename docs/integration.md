# Integrate Better Judge into a host application

## Install in a host

Map the package scope to GitHub Packages in the host's `.npmrc`. Provide `NODE_AUTH_TOKEN` from the environment, using a classic PAT with `read:packages` or a workflow token from a repository with read access to the package. Public packages in this registry also require authentication.

```ini
@iamnalinor:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Install a published version with `bun add --exact "@iamnalinor/better-judge@$BETTER_JUDGE_VERSION"`, where `BETTER_JUDGE_VERSION` is the version available in GitHub Packages.

## Use the contest API

The contract exports the provider interface, contest models and shared helpers.

```ts
import { providerError, summarizeLocalRun } from "@iamnalinor/better-judge/contract";
```

The package also exposes `/provider-ejudge`, `/auth`, `/adapters`, `/runner` and `/ui`. Installing the package for `/contract` does not install React, React DOM or TanStack Query.

## Add the HSE course pages

`createHseAdapter` connects Better Judge to the course pages at `https://contest.solutions/hse/`. It adds contest titles, the student's variant, deadlines and group results. Pass it to `withAdapters` together with a provider that exposes its anonymous `transport`. On other origins the adapter does nothing.

```ts
import { createHseAdapter } from "@iamnalinor/better-judge/adapters";
import { withAdapters } from "@iamnalinor/better-judge/contract";

const hse = createHseAdapter();
const adapted = withAdapters(provider, [hse]);
```

The adapter parses pages with `DOMParser`, so it needs a browser.

`session.status()` keeps the judge's contest title. To show the course title on a direct visit, keep the adapter and ask for it separately. `ref` is the open contest, `session` comes from `adapted` and `signal` cancels the wait.

```ts
const courseTitle = await hse.loadTitle(ref, provider.transport, signal);
const title = courseTitle ?? (await session.status({ signal })).title;
```

`loadTitle` returns `null` when the course page does not list the contest, and rejects when the page cannot be read. Do not cache a rejection as a missing title.

Call `hse.refreshGroup(instance, user)` periodically and when a hidden tab becomes visible. It returns false when no read is due, true after a successful refresh, and rejects on failure. `hse.isGroupExpired(instance, user)` reports whether a previously requested group is due for another attempt. The usual interval is one hour. Failed and incomplete reads back off from one minute to one hour and respect Retry-After. Only an explicit retry can bypass the local delay.

Subscribe with `hse.subscribe(listener)` and read `hse.groupSnapshot(instance, user)` for the current version, last confirmation time, error and next attempt time. A read by any feature can publish a new version. Deadlines and variants can reuse confirmed homework from the same student and group during an outage. A published deadline carries its confirmation time and stale flag. For the variant, read the same fields from `session.publication?.snapshot()?.variant`. The `deadline` field of that snapshot is `date`, `none` or `unknown`, and an outdated or unknown state carries its reason. Standings report the failure when their own rows are unavailable. Losing confirmed membership clears the group's data.

Pass `deadlineStorage` to keep confirmed deadlines between page loads. It needs synchronous `getItem`, `setItem` and `removeItem`, so `localStorage` fits. The adapter stores the group page address, contest numbers, dates and confirmation times. The key contains the participant ID, but no login or name.

```ts
const hse = createHseAdapter({ deadlineStorage: localStorage });
```

The catalog and contest titles share `hse.stream(context)` per origin. A failed catalog read rejects. A manual retry can call `stream.read(undefined, true)` before reloading the account catalog.

### Describe transport failures

By default the adapter shows the provider error's `uiDiagnostic`, or the error's own text, and builds the logged code from the error kind, HTTP status, timeout and a list of known codes. Pass `describeError` when your transport keeps failure details outside `ProviderError`.

```ts
const hse = createHseAdapter({
  describeError: (error) => ({
    code: transportCode(error),
    detail: transportMessage(error),
  }),
});
```

`transportCode` and `transportMessage` are functions of your host. The adapter calls them when a course page request fails without an HTTP response.

- `code` becomes part of the error message, which can reach logs. Return a known code or a numeric detail without request data. The adapter replaces a code that looks like a query, an address or a credential.
- `detail` is shown to the user, who can copy it. Remove credentials before returning it. The adapter also hides the credentials it recognizes.

## Using the UI

Install these dependencies in the host before importing `@iamnalinor/better-judge/ui`. Use the same version of React and React DOM.

```sh
npm install 'react@^19.3.0' 'react-dom@^19.3.0' '@tanstack/react-query@^5.108.4'
```

For TypeScript UI hosts, install the React declarations as development dependencies. The command below includes React DOM declarations for hosts that use React DOM directly.

```sh
npm install --save-dev '@types/react@19' '@types/react-dom@19'
```

Import the stylesheet in your host's Tailwind CSS v4 entry. It scans the installed UI and includes the KaTeX stylesheet.

```css
@import "tailwindcss";
@import "@iamnalinor/better-judge/ui/source.css";
```

Define the host's semantic colors, text sizes and radii. Use the [example theme](https://github.com/iamnalinor/better-judge/blob/main/packages/ui/src/tokens.example.css) as a template. Its relative source import points at the workspace, so use the package import above in an installed host.

To use `reactRouterAdapter` or `createContestRoutes` from `@iamnalinor/better-judge/ui/react-router`, install the optional peer explicitly.

```sh
npm install 'react-router@^8.5.3'
```

Hosts that use their own router can implement `RouterAdapter` with the core UI dependencies.

The package also exports `/ui/brand`, `/ui/not-found`, `/ui/skeletons`, `/ui/scrollbar-fade` and `/ui/monaco-preload`. See [UI](ui.md) for worker configuration and [runner](runner.md) for the separate compiler assets.

## Test a local change

[Build a verified archive](verification.md) from your checkout. In a disposable host checkout, run `npm install /path/to/better-judge.tgz`. Uninstall the package before installing another build with the same version. Keep the local path out of the host’s committed manifest and lockfile.

## License

You may use Better Judge, change it and build it into your app only for personal and other noncommercial purposes. For commercial use, including use in a company, first agree on it with the author, [iamnalinor](https://github.com/iamnalinor).

When you publish an app with Better Judge or pass on a copy, name the author, link to the [repository](https://github.com/iamnalinor/better-judge) and the [license](https://polyformproject.org/licenses/noncommercial/1.0.0), and keep the `Required Notice` line from the NOTICE file.

The full text of the PolyForm Noncommercial License 1.0.0 (PolyForm-Noncommercial-1.0.0) sets the terms. The package includes it as LICENSE. Third-party dependencies and assets retain their own licenses and notices.
