# eJudge for local E2E

The same Dockerfile builds eJudge 3.10.3 and 3.14.0. Docker Compose publishes them on loopback at ports 8080 and 8081, respectively. Contest 1 is the disposable sample installed by upstream's batch setup. Its `ejudge` / `ejudge` account is **test-only** and can submit solutions to problem A (A+B).

## Build and run

From the repository root, build and run one service at a time. The default `JOBS=3` bounds compiler parallelism.

```sh
docker compose -f docker/compose.yml build ejudge-3-10-3
docker compose -f docker/compose.yml up -d --wait ejudge-3-10-3
docker compose -f docker/compose.yml ps
```

Each service in [compose.yml](../compose.yml) supplies its upstream tag and commit SHA. A direct `docker build` requires both `--build-arg EJUDGE_TAG=…` and `--build-arg EJUDGE_SHA=…`. The build verifies that the tag resolves to the supplied commit before compiling eJudge. The image records the SHA in its OCI revision label. Both stages use `debian:trixie-slim` and Debian's current Trixie and Trixie security repositories. APT verifies archive signatures and metadata expiry with its standard settings. Package versions can change between builds.

Use `docker compose -f docker/compose.yml build --pull --no-cache <service>` to refresh the Debian base and reinstall the current system packages. To run an exact published image, pass its registry reference with `@sha256:<digest>` to `docker run`.

The healthcheck verifies the required processes, then requests the public registration page through nginx, fcgiwrap and eJudge. Its contest selection page loads even when the catalog is empty.

To check the installed sample contest separately, request its public information.

```sh
curl -fsSi "http://127.0.0.1:8080/cgi-bin/new-client?action=contest-info-json&json=1&contest_id=1"
```

The body has `ok: true`. The two releases return different media types (`text/json` and `application/json`, respectively). With `login-json`, read both `SID` and `EJSID` from the JSON body. On these versions, the login response has no `Set-Cookie: EJSID` header. Pass both values on authenticated calls. The sample exposes only GCC, G++ and Python 3 as submission languages. Read their IDs from `contest-status-json` and use the numeric IDs in `submit-run`.

Use `docker compose -f docker/compose.yml down` when done. To switch releases, repeat the build and run commands for `ejudge-3-14-0` and use port 8081. The contest and userlist are baked into the image. A restart of the same container retains submissions. A newly created container starts from the sample data. An empty bind mount over `/home/judges` hides the sample and exits at startup because `data/ejudge.xml` is missing. On both releases an empty bind mount over `/var/lib/ejudge` hides the prepared runtime directories and `ej-compile` fails before HTTP readiness. A new named volume is populated from the image by default, so it can retain those directories and start normally.

Compose project names isolate containers and networks. Both projects still use the same local image tags and fixed loopback ports (8080 and 8081). Running the same service in two projects at once requires a different host port; building it in either project updates the shared local tag.

To test an invalidated session, call the server's `logout` with that session and then retry an authenticated request with the same `SID` and `EJSID`.

## Sandbox and runtime

On a stock Linux Docker Engine, the images use Docker's default capabilities and security profiles. Here is the equivalent 3.10.3 invocation with the same resource limits as Compose. For 3.14.0 use `better-judge-ejudge:3.14.0` and port 8081.

```sh
docker run --rm --name ejudge-3-10-3 \
  --memory=1g --memory-swap=1g --cpus=2 --stop-timeout=30 \
  -p 127.0.0.1:8080:80 better-judge-ejudge:3.10.3
```

The default root entrypoint starts the eJudge daemons, fcgiwrap and nginx. The eJudge setuid helpers switch compilation to `ejcompile` and run submissions under the separate `ejexec` account. The sample enables `enable_suid_run` on its abstract problem, which both sample problems inherit. A replacement contest seed must enable this option too. The upstream `secure_run` path requires secure-exec support unavailable on the stock kernel used here. The setuid path still applies ordinary process resource limits and returns real time-limit and runtime-error verdicts. The default Docker settings here use no `--privileged`, `--cap-add` or `--security-opt` overrides. The filesystem containing the helpers must honor setuid, and Docker must allow these privilege transitions. Use this image for controlled E2E submissions.

nginx serves static assets under `/ejudge/` and forwards `/cgi-bin/` requests to fcgiwrap over a private Unix socket. fcgiwrap runs the installed CGI programs as `www-data`. eJudge compiles legacy CSP pages on first access. Access logs omit query strings and Referer. The web log filters redact session tokens from paths and diagnostics.

The entrypoint exits with an error if nginx, fcgiwrap, a web log filter or a required eJudge daemon exits unexpectedly. On shutdown it gives nginx up to 10 seconds before moving on to eJudge. If `ejudge-control stop` fails or times out, the container reports the stop status unless an earlier failure already supplied a nonzero exit code. During startup it clears the nginx PID file and FastCGI socket, which can survive an abrupt stop of the container.

## Source and build notes

- The batch setup installs an XML userlist and contest 1. The image schedules the contest in the past and sets its duration to unlimited, so the first participant request can use it without an admin action.
- eJudge 3.14.0 compiles BSON reports and ZIP problem support unconditionally. Both builds install the BSON and ZIP development libraries, and their shared libraries are available at runtime. Both releases can emit deprecation warnings for Expat line and column functions when built on Debian Trixie. [BSON code](https://github.com/blackav/ejudge/blob/v3.14.0/lib/testing_report_bson.c), [ZIP code](https://github.com/blackav/ejudge/blob/v3.14.0/lib/ejudge_problem_impl.c), [Expat wrapper](https://github.com/blackav/ejudge/blob/v3.14.0/lib/expat_iface.c).
- With Mongo C libraries detected, the optional Telegram plugin also tries to link MySQL and curl. Detecting MySQL would make batch setup select MySQL, so both versions use the upstream empty Telegram target and the XML userlist. [Telegram build](https://github.com/blackav/ejudge/blob/v3.14.0/plugins/telegram/Makefile.in), [batch setup](https://github.com/blackav/ejudge/blob/v3.14.0/bin/ejudge-setup.c).
- The build normalizes upstream source mtimes to avoid rebuilding checked-in autotools output, then runs the upstream make phases in order to avoid a parallel link race. The upstream `make install` does not install the sandbox helpers. The build stage runs `ejudge-suid-setup` to install them from the build tree. The runtime stage runs it again from the installed helper directory to set ownership and setuid permissions in the final image. [Build phases](https://github.com/blackav/ejudge/blob/v3.10.3/main.unix.make), [upstream Docker build](https://github.com/blackav/ejudge/blob/v3.14.0/docker/build.sh).
