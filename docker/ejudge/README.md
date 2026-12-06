# eJudge for local E2E

The same Dockerfile builds eJudge 3.10.3 and 3.14.0. Docker Compose publishes them on loopback at ports 8080 and 8081, respectively. Contest 1 is the disposable sample installed by upstream's batch setup. Its `ejudge` / `ejudge` account is **test-only** and can submit solutions to problem A (A+B).

## Build and run

From the repository root, build one service at a time. The default `JOBS=3` bounds compiler parallelism.

```sh
docker compose -f docker/compose.yml build ejudge-3-10-3
docker compose -f docker/compose.yml build ejudge-3-14-0
docker compose -f docker/compose.yml up -d --wait
docker compose -f docker/compose.yml ps
```

Outside Compose, pass the matching `EJUDGE_TAG` and `EJUDGE_SHA` build args from [compose.yml](../compose.yml). The Dockerfile defaults to 3.10.3. It resolves the upstream tag, checks its commit, and checks out the pinned SHA. The image records the SHA in its OCI revision label. Both stages use the same Debian Trixie Slim digest and signed Debian archive snapshot (`20261123T000000Z`). The pin fixes the build inputs. Upstream's reported compile timestamp still reflects the build time.

The readiness probe calls the public contest-info endpoint through Apache, CGI and eJudge:

```sh
for port in 8080 8081; do
  curl -fsSi "http://127.0.0.1:${port}/cgi-bin/new-client?action=contest-info-json&json=1&contest_id=1"
done
```

The body has `ok: true`. The two releases return different media types (`text/json` and `application/json`, respectively). With `login-json`, read both `SID` and `EJSID` from the JSON body. On these versions, the login response has no `Set-Cookie: EJSID` header. Pass both values on authenticated calls. The sample exposes only GCC, G++ and Python 3 as submission languages. Read their IDs from `contest-status-json` and use the numeric IDs in `submit-run`.

Use `docker compose -f docker/compose.yml down` when done. The contest and userlist are baked into the image. A restart of the same container retains submissions. A newly created container starts from the sample data. An empty bind mount over `/home/judges` or `/var/lib/ejudge` hides the installed state.

## Session expiry

Set `EJUDGE_SESSION_TTL_SECONDS` to an integer from 1 to 86400 for short-lived participant sessions. For example, start fresh test containers with:

```sh
EJUDGE_SESSION_TTL_SECONDS=5 docker compose -f docker/compose.yml up -d --wait
```

Unset or empty uses upstream's 24-hour default. The setting applies to newly created participant sessions with the XML userlist. It changes the expiration stored by eJudge and reported in `result.expire` (Unix seconds), so a previously valid session is rejected when it expires. For `docker run` use `-e EJUDGE_SESSION_TTL_SECONDS=5`.

## Sandbox and runtime

On a stock Linux Docker Engine, the images use Docker's default capabilities and security profiles. Here is the equivalent 3.10.3 invocation with the same resource limits as Compose. For 3.14.0 use `better-judge-ejudge:3.14.0` and port 8081.

```sh
docker run --rm --name ejudge-3-10-3 \
  --memory=1g --memory-swap=1g --cpus=2 --stop-timeout=30 \
  -p 127.0.0.1:8080:80 better-judge-ejudge:3.10.3
```

The default root entrypoint starts the eJudge daemons and Apache. The eJudge setuid helpers switch compilation to `ejcompile` and run submissions under the separate `ejexec` account. The sample enables `enable_suid_run` on its abstract problem, which both sample problems inherit. A replacement contest seed must enable this option too. The upstream `secure_run` path requires secure-exec support unavailable on the stock kernel used here. The setuid path still applies ordinary process resource limits and returns real time-limit and runtime-error verdicts. The default Docker settings here use no `--privileged`, `--cap-add` or `--security-opt` overrides. The filesystem containing the helpers must honor setuid, and Docker must allow these privilege transitions. Use this image for controlled E2E submissions.

Apache's packaged `mod_cgid` runs the upstream CGI programs directly and serves the static files. It fits Debian's threaded MPM without a separate FastCGI wrapper. During startup the entrypoint clears Apache's transient PID and CGI socket files, which can survive an abrupt stop of the container.

## Source and build notes

- The batch setup installs an XML userlist and contest 1. The image schedules the contest in the past and sets its duration to unlimited, so the first participant request can use it without an admin action.
- eJudge 3.14.0 compiles BSON reports and ZIP problem support unconditionally. Both builds install the BSON and ZIP development libraries, and their shared libraries are available at runtime. Both releases can emit deprecation warnings for Expat line and column functions when built on Debian Trixie. [BSON code](https://github.com/blackav/ejudge/blob/v3.14.0/lib/testing_report_bson.c), [ZIP code](https://github.com/blackav/ejudge/blob/v3.14.0/lib/ejudge_problem_impl.c), [Expat wrapper](https://github.com/blackav/ejudge/blob/v3.14.0/lib/expat_iface.c).
- With Mongo C libraries detected, the optional Telegram plugin also tries to link MySQL and curl. Detecting MySQL would make batch setup select MySQL, so both versions use the upstream empty Telegram target and the XML userlist. [Telegram build](https://github.com/blackav/ejudge/blob/v3.14.0/plugins/telegram/Makefile.in), [batch setup](https://github.com/blackav/ejudge/blob/v3.14.0/bin/ejudge-setup.c).
- The build normalizes upstream source mtimes to avoid rebuilding checked-in autotools output, then runs the upstream make phases in order to avoid a parallel link race. Upstream installs the setuid helpers with `ejudge-suid-setup`. The runtime stage runs it on the copied binaries so their setuid modes are established there. [Build phases](https://github.com/blackav/ejudge/blob/v3.10.3/main.unix.make), [upstream Docker build](https://github.com/blackav/ejudge/blob/v3.14.0/docker/build.sh).
- The same small patch sets short participant-session expiry in the XML backend for both versions. [3.10.3 XML userlist](https://github.com/blackav/ejudge/blob/v3.10.3/lib/uldb_plugin_xml.c), [3.14.0 XML userlist](https://github.com/blackav/ejudge/blob/v3.14.0/lib/uldb_plugin_xml.c).
