# `@better-judge/auth`

The host connects the browser password manager to the UI through `CredentialStore` and
`OnSessionExpired` from `@better-judge/contract`. See [Wiring](#wiring) for the setup.

## Session expiry and sign-out

When a session expires, `createSilentReauth({ provider, credentials })`
takes the password the browser holds for the account whose request failed, signs in with it once and
returns the session after checking its account and contest. The read that failed is then repeated once.
The app never resends a submission automatically.
Without a usable password, or when the judge refused it, the handler rejects with `sessionExpired`
and the UI asks the user instead. After a successful automatic sign-in or a rejected stored
password, that account and contest wait one minute before another automatic sign-in. Manual
sign-in is available immediately. Other provider failures, such as `offline`, `timeout` and
`rateLimited`, retain their kind and retryability with upstream diagnostics removed.

When cancelled, the handler attempts to log out a session it received from the provider. Before
the provider returns a session, cleanup belongs to the provider and requires enough information
from the judge's response to identify the session.

When the user signs out, the host calls `credentials.preventSilentAccess()` so the browser asks
before signing in again. Session expiry alone leaves this setting unchanged.

## Stores

- `passwordCredentialStore({ logger })` is the browser password manager, always asked with
  `mediation: "optional"`. The browser can show a system prompt, for example to choose among
  saved entries. An already-aborted save rejects before calling the browser. Once the browser
  starts saving, its API cannot cancel the offer. In Firefox, Safari and insecure contexts the
  platform lacks `PasswordCredential`. The store then skips browser calls and the user can sign
  in manually.
- `noopCredentialStore()` keeps nothing, for hosts without a password manager and for tests.

The package stores no password itself: it is passed to `provider.login` or to the platform and is
never logged.

## Wiring

```ts
const credentials = passwordCredentialStore({ logger });
const app = createContestApp({
  provider,
  instance,
  credentials,
  onSessionExpired: createSilentReauth({ provider, credentials, logger }),
});
```

With `credentials` the app offers a password typed by hand to the password manager after the app has
accepted the session, and stops silent sign-in when the user signs out.
