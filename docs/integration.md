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

const adapted = withAdapters(provider, [createHseAdapter({ describeError })]);
```

Use the optional `describeError` when your transport keeps failure details outside `ProviderError`. The adapter calls it when a course page request fails without an HTTP error status. It receives the original error and returns two strings.

- `code` becomes part of the error message, which can reach logs. Return a known code or a numeric detail without request data.
- `detail` is shown to the user, who can copy it. Remove credentials before returning it.

Without this option the adapter uses the provider error's message or a known browser message as `code`, and the redacted error text as `detail`.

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

Better Judge is licensed under the PolyForm Noncommercial License 1.0.0 (PolyForm-Noncommercial-1.0.0). See the LICENSE file included in this package. Third-party dependencies and assets retain their own licenses and notices.
