# eJudge for local E2E

The same Dockerfile builds eJudge 3.10.3 and 3.14.0. Docker Compose publishes them on loopback at ports 8080 and 8081, respectively. The build installs three disposable contests. [The seed manifest](../docker/ejudge/seed/manifest.json) lists their problems, language IDs, test-only accounts, and expected capabilities for each release.

## Build and run

From the repository root, build and run one service at a time. The default `JOBS=3` bounds compiler parallelism.

```sh
docker compose -f docker/compose.yml build ejudge-3-10-3
docker compose -f docker/compose.yml up -d --wait ejudge-3-10-3
docker compose -f docker/compose.yml ps
```

Each service in [compose.yml](../docker/compose.yml) supplies its upstream tag and commit SHA. A direct `docker build` requires both `--build-arg EJUDGE_TAG=…` and `--build-arg EJUDGE_SHA=…`. The build verifies that the tag resolves to the supplied commit before compiling eJudge. The image records the SHA in its OCI revision label. Both stages use `debian:trixie-slim` and Debian's current Trixie and Trixie security repositories. APT verifies archive signatures and metadata expiry with its standard settings. Package versions can change between builds.

Use `docker compose -f docker/compose.yml build --pull --no-cache <service>` to refresh the Debian base and reinstall the current system packages. To run an exact published image, pass its registry reference with `@sha256:<digest>` to `docker run`.

The healthcheck verifies the required processes and pings MariaDB through its local socket, then requests the public registration page through nginx, fcgiwrap and eJudge. Its contest selection page loads even when the catalog is empty.

The [stand tests](../e2e/ejudge/stand.test.ts) check the seeded contests against the manifest. To inspect the first contest manually, request its public information.

```sh
curl -fsSi "http://127.0.0.1:8080/cgi-bin/new-client?action=contest-info-json&json=1&contest_id=1"
```

The body has `ok: true`. The two releases return different media types (`text/json` and `application/json`, respectively). With `login-json`, read both `SID` and `EJSID` from the JSON body. On these versions, the login response has no `Set-Cookie: EJSID` header. Pass both values on authenticated calls. The seed exposes GCC, G++ and Python 3 as submission languages. For participant requests, use the numeric IDs listed by `contest-status-json`.

Use `docker compose -f docker/compose.yml down` when done. To switch releases, repeat the build and run commands for `ejudge-3-14-0` and use port 8081. The contest and userlist are baked into the image. A restart of the same container retains submissions. A newly created container starts with the same seeded users, problems and languages. An empty bind mount over `/home/judges` hides the seeded contests and exits at startup because `data/ejudge.xml` is missing. On both releases an empty bind mount over `/var/lib/ejudge` hides the prepared runtime directories and `ej-compile` fails before HTTP readiness. A new named volume is populated from the image by default, so it can retain those directories and start normally.

Compose project names isolate containers and networks. Both projects still use the same local image tags and fixed loopback ports (8080 and 8081). Running the same service in two projects at once requires a different host port; building it in either project updates the shared local tag.

To test an invalidated session, call the server's `logout` with that session and then retry an authenticated request with the same `SID` and `EJSID`.

## Seed and stand tests

- **BJ Full** uses ACM scoring and exposes standings, clarifications, custom runs and full test data. The eJudge provider does not probe or use the server’s custom input forms. Better Judge runs examples and custom input locally in the browser. Problem B has a soft deadline on 3.14.0. Problem D uses XML on 3.10.3 and uses Markdown as its source on 3.14.0, where eJudge renders it to HTML. Both releases serve its PNG through `get-file` in legacy CGI mode with `SID` and an `EJSID` request cookie.
- **BJ Minimal** uses ACM scoring and exposes only the verdict. Participants have neither standings nor custom runs.
- **BJ Closed** is scheduled for January 2099. Its dedicated account can log in and receive the contest-not-started business error.

`EJ_CONTEST_SELECT=no` is the default. A request to `/cgi-bin/new-client` without `contest_id` returns HTTP 200 with an “Invalid contest” page. Set `EJ_CONTEST_SELECT=yes` to list the seeded contests instead. The entrypoint applies the setting before eJudge starts. Recreate a Compose container after changing the setting.

```sh
EJ_CONTEST_SELECT=yes docker compose -f docker/compose.yml up -d --wait ejudge-3-10-3
docker compose -f docker/compose.yml down
```

With the selected image already built, run the schema and live HTTP checks in a fresh container. Leave `EJ_CONTEST_SELECT` unset to verify the default.

```sh
bun install --frozen-lockfile --ignore-scripts
EJUDGE_TAG=v3.10.3 bash e2e/ejudge/run-stand.sh better-judge-ejudge:3.10.3
EJUDGE_TAG=v3.10.3 EJ_CONTEST_SELECT=yes bash e2e/ejudge/run-stand.sh better-judge-ejudge:3.10.3
```

The publication workflow runs these checks on the built image before uploading it to GHCR. It tags that image with the version, the version and repository commit SHA, and the version and Git tree SHA of `docker/`. Pull request CI can reuse the last tag when its Docker inputs match. If the tag is unavailable, CI builds the image locally.

The weekly run and a manual dispatch on `main` both pull the current Debian base and rerun all build steps, including APT installation. Ordinary pushes to `main` reuse cached build layers. The workflow summary lists the registry reference with the digest of each image that passed the stand tests. Pass that exact reference to `docker run` to reproduce the tested setup.

## Lost submission receipts

If a connection drops after the server has read a POST, the browser can send it again without telling the page. Current Firefox makes up to 10 attempts. The page sees only the last reply or a network error. On 3.10.3 and 3.14.0 the first copy of `submit-run` creates a run. An immediate repeat gets HTTP 200 with `ERR_DUPLICATE_SUBMIT` (82) and creates nothing. The error does not name the existing run. eJudge compares a submission only with the participant's last run on the same problem, by language, size and SHA-1. After A and B, another A is accepted as new.

Both releases check other conditions before duplicates, in this order: suspended clients, the end of the contest, the run quota, the problem's start, its deadline, the attempt limit, the language and the variant. A repeat can therefore get one of these rejections instead of error 82, although the first copy created a run.

| Rejection                           | Why the first copy passed                                                     |
| ----------------------------------- | ----------------------------------------------------------------------------- |
| `ERR_CONTEST_ALREADY_FINISHED` (25) | The contest ended between the copies                                          |
| `ERR_RUN_QUOTA_EXCEEDED` (78)       | It used up the number (`max_run_num`) or total size (`max_run_total`) of runs |
| `ERR_PROB_DEADLINE_EXPIRED` (80)    | The deadline passed between the copies                                        |
| `ERR_PROB_TOO_MANY_ATTEMPTS` (147)  | It was the last attempt allowed by `max_user_run_count`                       |

[The provider](../packages/provider-ejudge/src/session/submit-recovery.ts) looks for the run after error 82, these four rejections, a network error or an unreadable reply to `submit-run`. It only reads and never sends the solution again.

1. `list-runs-json` with `prob_id` returns run IDs, times in whole seconds and `server_time`. It has no language.
2. `run-status-json` adds `lang_id` and `run_time_us`.
3. `download-run` returns the stored source byte for byte. Because eJudge does not report whether `ignore_bom` is enabled, a BOM-only difference is treated as inconclusive rather than confirmed.

A run belongs to the submission if its problem, language and source match byte for byte and its microsecond timestamp fits the start window inferred from the session's `server_time` bounds (both request and response times, so a delayed list response cannot turn an older run into a new one). Runs that this session observed before the submission — via `runs()`, `run()`, earlier recovery reads or previous receipts — are excluded, and overlapping identical submissions in the same session do not claim a shared run.

| What the search shows                                          | Result of `submit`                                                                                                |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Exactly one such run                                           | Its ID, as in an ordinary receipt                                                                                 |
| Error 82 and no such run                                       | `ERR_DUPLICATE_SUBMIT`. The message says that the same solution was sent earlier and no other run was created     |
| Error 82 and a failed or inconclusive search                   | `ERR_DUPLICATE_SUBMIT`. The message says that the server already has the same solution and points to the run list |
| One of the four rejections and no single such run found        | The original rejection with its text unchanged                                                                    |
| No receipt and no such run, or a failed or inconclusive search | `submitOutcomeUnknown`                                                                                            |
| The caller cancelled                                           | `AbortError`, with no further requests                                                                            |

After a rejection one successful read of the list is enough. An ordinary rejection by one of the four limits costs one extra `list-runs-json`, plus `run-status-json` and possibly `download-run` for each run from about the last second that this session does not know. If reading the list fails because the connection is lost, there are up to three reads. After a lost connection the server can still be working, so the provider reads the list at once, then after pauses of 1 and 2 seconds. Failed reads follow the same schedule. The whole search takes at most 10 seconds and 10 requests. It gives up when more than three recent runs need checking or several of them match.

Some cases stay out of reach.

- `server_time` has no fraction. An identical run sent from another tab or the eJudge site during the submission or up to about a second before it looks like the submission's own, unless this session has already listed it. It is still the participant's run with the same source.
- Sources are hidden when `team_enable_src_view` is off, as in BJ Minimal. The provider then does not guess and reports the original error.
- The provider does not search after other rejections. An administrator can suspend clients (77) or change the settings of a problem or language between the copies. While clients are suspended, `download-run` is refused too.

[The live tests](../packages/provider-ejudge/tests/live/submit-recovery.test.ts) put a TCP proxy in front of the stand. It withholds eJudge's reply to an accepted submission, then either resets the connection or sends the same bytes again. With both containers running, use this command.

```sh
EJ_BASE_3_10_3=http://127.0.0.1:8080 EJ_BASE_3_14_0=http://127.0.0.1:8081 \
  bun --cwd packages/provider-ejudge test:live
```

[The limit tests](../packages/provider-ejudge/tests/live/submit-limits.test.ts) need an image instead of a running stand. For each release they start a disposable container, set the limits in its `serve.cfg`, let the first copy use up the limit or wait for the deadline between the copies, and remove the container. They take about a minute and are skipped unless an image is named.

```sh
EJ_IMAGE_3_10_3=better-judge-ejudge:3.10.3 EJ_IMAGE_3_14_0=better-judge-ejudge:3.14.0 \
  bunx --no-install vitest run --project node packages/provider-ejudge/tests/live/submit-limits.test.ts
```

## Questions to the jury

eJudge calls them clarifications. The provider sends `submit-clar` and reads `view-clars` and `view-clar`, which are HTML pages. Both releases behave the same.

- `prob_id` is optional. The server puts the short name of the problem before the subject, as in `A: Subject`, and the provider takes it off again.
- An empty subject becomes `(no subject)`, so the provider sends the first words of the question instead. The list keeps 95 bytes of a subject.
- By default a message may take 1024 bytes with its subject, and a participant may send 50 messages of 40 KB in total. Every excess gives `ERR_CLAR_QUOTA_EXCEEDED` (86). Participants cannot read the limits, so the interface only warns about the length.
- `disable_clars` removes the feature. `disable_team_clars` forbids questions, but announcements still arrive. The link to the form in the menu shows whether asking is allowed. After the end it can remain for appeals, so the provider then ignores it.
- In the list the jury and “all” are in bold in every language, and logins are not. `N` marks an unread message, `A` an answered question.
- `view-clar` marks a message as read on the server. The interface reads texts only on the page with questions, and a notice shows the subject alone.
- An answer has no link to its question. It quotes the question, and the interface matches the quote, the subject and the problem.

eJudge does not detect duplicates: a repeated `submit-clar` creates another question. [The provider](../packages/provider-ejudge/src/session/clars-feature.ts) reads the list before sending and never repeats the request. Before the POST, the interface saves the list of existing message ids with the draft. After a lost or unreadable reply the provider looks for a new question with the same text, problem and given subject. It looks for up to 13 seconds, because the question can appear late, and only a look that starts ten seconds after the loss can rule out delivery. The accepted reply is recognised by its single redirect to the message list (`action=142`) of the same session (`SID`). If any answer about messages asks for a pause, the provider sends no other requests about them until it is over. If the tab closes during the request, an exact match can still confirm delivery.

| What the search shows                              | Result of `ask`                                             |
| -------------------------------------------------- | ----------------------------------------------------------- |
| New id, same problem, text and any given subject   | Success                                                     |
| No new questions after no reply                    | `offline`, and the participant may send the question again  |
| No new questions after a bad reply                 | `protocol`, and the participant may send the question again |
| Another new question, no answer or not enough time | `submitOutcomeUnknown`, and the interface leads to the list |

Firefox can still repeat the request by itself if the server sends no `100 Continue`, as described above. Then the jury gets copies of the question, and the provider cannot prevent it.

## Sandbox and runtime

On a stock Linux Docker Engine, the images use Docker's default capabilities and security profiles. Here is the equivalent 3.10.3 invocation with the same resource limits as Compose. For 3.14.0 use `better-judge-ejudge:3.14.0` and port 8081.

```sh
docker run --rm --name ejudge-3-10-3 \
  --memory=1g --memory-swap=1g --cpus=2 --stop-timeout=30 \
  -p 127.0.0.1:8080:80 better-judge-ejudge:3.10.3
```

The default root entrypoint starts the eJudge daemons, fcgiwrap and nginx. The eJudge setuid helpers switch compilation to `ejcompile` and run submissions under the separate `ejexec` account. The seed enables `enable_suid_run` on every problem. The upstream `secure_run` path requires secure-exec support unavailable on the stock kernel used here. The setuid path still applies ordinary process resource limits and returns real time-limit and runtime-error verdicts. The default Docker settings here use no `--privileged`, `--cap-add` or `--security-opt` overrides. The filesystem containing the helpers must honor setuid, and Docker must allow these privilege transitions. Use this image for controlled E2E submissions.

nginx serves static assets under `/ejudge/` and forwards `/cgi-bin/` requests to fcgiwrap over a private Unix socket. fcgiwrap runs the installed CGI programs as `www-data`. eJudge compiles legacy CSP pages on first access. Access logs omit query strings and Referer. The web log filters redact session tokens from paths and diagnostics.

MariaDB serves the custom-run plugins through a Unix socket. The entrypoint exits with an error if nginx, fcgiwrap, a web log filter, MariaDB or a required eJudge daemon exits unexpectedly. On shutdown it gives nginx up to 8 seconds, eJudge up to 17 seconds and MariaDB up to 3 seconds. If `ejudge-control stop` fails or times out, the container reports the stop status unless an earlier failure already supplied a nonzero exit code. During startup it clears the nginx PID file and FastCGI socket, which can survive an abrupt stop of the container.

## Source and build notes

- Build-time seeding reuses the compiler probes from upstream's batch setup and checks their IDs against the manifest. The start dates and user IDs are fixed. The built-in administrator account is also test-only.
- eJudge 3.14.0 compiles BSON reports and ZIP problem support unconditionally. Both builds install the BSON and ZIP development libraries, and their shared libraries are available at runtime. Both releases can emit deprecation warnings for Expat line and column functions when built on Debian Trixie. [BSON code](https://github.com/blackav/ejudge/blob/v3.14.0/lib/testing_report_bson.c), [ZIP code](https://github.com/blackav/ejudge/blob/v3.14.0/lib/ejudge_problem_impl.c), [Expat wrapper](https://github.com/blackav/ejudge/blob/v3.14.0/lib/expat_iface.c).
- With Mongo C libraries detected, the optional Telegram plugin also tries to link MySQL and curl. Both builds use the upstream empty Telegram target. The build compiles the MySQL plugins for custom runs after building core eJudge so the batch setup still produces an XML userlist. [Telegram build](https://github.com/blackav/ejudge/blob/v3.14.0/plugins/telegram/Makefile.in), [batch setup](https://github.com/blackav/ejudge/blob/v3.14.0/bin/ejudge-setup.c).
- The build normalizes upstream source mtimes to avoid rebuilding checked-in autotools output, then runs the upstream make phases in order to avoid a parallel link race. The upstream `make install` does not install the sandbox helpers. The build stage runs `ejudge-suid-setup` to install them from the build tree. The runtime stage runs it again from the installed helper directory to set ownership and setuid permissions in the final image. [Build phases](https://github.com/blackav/ejudge/blob/v3.10.3/main.unix.make), [upstream Docker build](https://github.com/blackav/ejudge/blob/v3.14.0/docker/build.sh).
