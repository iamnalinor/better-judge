# `@better-judge/auth`

Keeps Better Judge signed in across the two ways a judge session ends. The UI package never imports
this one: the host wires it in through the `CredentialStore` and `OnSessionExpired` interfaces of
`@better-judge/contract`.

## The two scenarios

**The judge session expired** (its cookie lives for 24 hours). `createSilentReauth({ provider, credentials })`
takes the password the browser holds for the account whose request failed, signs in with it once and
returns the session after checking its account and contest. The read that failed is then repeated once;
nothing else is repeated, so a submission is never sent again on the user's behalf.
Without a usable password, or when the judge refused it, the handler rejects with `sessionExpired`
and the UI asks the user instead. A second sign-in for the same account and contest does not follow
within a minute of the last one: a judge that rejects a session it has just issued is not helped by
signing in again.

**The user signed out explicitly.** The host calls `credentials.preventSilentAccess()` while signing
out, so the browser will not sign in silently next time and the user is asked. Only a sign-out does
this; an expired session never does.

## Stores

- `passwordCredentialStore({ logger })` is the browser password manager, always asked with
  `mediation: "optional"`. Where the platform has no `PasswordCredential` (Firefox, Safari) or the
  context is not secure, every call is a no-op and an expired session goes back to the user.
- `memoryCredentialStore()` keeps nothing, for hosts without a password manager and for tests.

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

With `credentials` the app offers a password typed by hand to the password manager once the judge has
accepted it, and stops silent sign-in when the user signs out.
