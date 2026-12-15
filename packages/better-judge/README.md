# Better Judge

A package for integrating programming contests into a host application. The contract contains the provider interface, contest models and shared helpers.

```ts
import { providerError, summarizeLocalRun } from "@iamnalinor/better-judge/contract";
```

The package also exposes `/provider-ejudge`, `/auth`, `/adapters`, `/runner` and `/ui`. Installing the package for `/contract` does not install React, React DOM or TanStack Query.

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

See the repository's [release guide](https://github.com/iamnalinor/better-judge/blob/main/docs/releasing.md) for registry setup and local development.

## License

Better Judge is licensed under the PolyForm Noncommercial License 1.0.0 (PolyForm-Noncommercial-1.0.0). See the LICENSE file included in this package. Third-party dependencies and assets retain their own licenses and notices.
