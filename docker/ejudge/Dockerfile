# eJudge (https://github.com/blackav/ejudge) as a disposable stand for live E2E.
# One Dockerfile serves every pinned upstream tag; the version is a build argument.

ARG DEBIAN_BASE=debian:trixie-slim
ARG DEBIAN_DIGEST=sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0
# Upstream tags are movable references; the SHA is the actual pin. The pair is verified after the clone.
ARG EJUDGE_TAG=v3.10.3
ARG EJUDGE_SHA=5857f1569f569f4b7ea28ef0885b148384825df2
# `make` parallelism. The default keeps the build inside a modest RAM budget on a laptop;
# CI runners may raise it with --build-arg JOBS=<n>.
ARG JOBS=3

# Both stages start here, so the apt pin is written once.
FROM ${DEBIAN_BASE}@${DEBIAN_DIGEST} AS base
COPY --chmod=755 apt-snapshot.sh /usr/local/sbin/apt-snapshot
COPY --chmod=755 apt-install.sh /usr/local/sbin/apt-install
RUN apt-snapshot

# -----------------------------------------------------------------------------------------------
FROM base AS build
ARG EJUDGE_TAG
ARG EJUDGE_SHA
ARG JOBS

# gettext: without xgettext/msgfmt configure disables NLS, and both tags call gettext() directly
#         (lib/new_server_html.c) and fail to compile.
# sharutils: make always regenerates contest-1/contest-1.c through uuencode (contest-1/make-c.sh) and silently
#         writes an empty file when the tool is missing, which breaks the sample contest installation.
# gawk, bzip2: configure refuses to start without them (configure.ac).
# libmongoc-dev: v3.14.0 compiles lib/testing_report_bson.c unconditionally and takes the include path for
#         bson/bson.h from `pkg-config --cflags libmongoc-1.0` (configure.ac).
# libzip-dev: v3.14.0 includes zip.h unconditionally (lib/ejudge_problem_impl.c).
# ca-certificates: the -slim image has none, and the clone goes over https.
RUN apt-install \
        build-essential bison flex gawk bzip2 pkg-config gettext sharutils \
        libexpat1-dev zlib1g-dev uuid-dev libelf-dev libncurses-dev libmongoc-dev libzip-dev \
        git ca-certificates

WORKDIR /src
RUN git clone --quiet --no-checkout --depth 1 --branch "${EJUDGE_TAG}" https://github.com/blackav/ejudge.git ejudge
WORKDIR /src/ejudge
RUN resolved="$(git rev-parse "refs/tags/${EJUDGE_TAG}^{commit}")" \
 && { [ "${resolved}" = "${EJUDGE_SHA}" ] \
      || { echo "EJUDGE_TAG=${EJUDGE_TAG} resolves to ${resolved}, pinned is ${EJUDGE_SHA}" >&2; exit 1; }; } \
 && git checkout --quiet --detach "${EJUDGE_SHA}"

# Both tags hard-code the XML userlist session lifetime. Patch the server-side expiry used by the participant API.
COPY session-ttl.patch /tmp/session-ttl.patch
RUN git apply /tmp/session-ttl.patch

# Why: a fresh checkout carries mtimes in write order, so make tries to refresh the checked-in autotools
# outputs and asks for the exact automake release upstream used (libdwarf/missing runs aclocal-1.16).
# One fixed mtime for every tracked file makes make treat them as up to date.
RUN find . -path ./.git -prune -o -type f -exec touch -d '2000-01-01T00:00:00Z' {} +

# Same flags as upstream's own container (docker/build.sh), except for the cgi-bin directory: the web server
# alias points at ejudge's own directory instead of a second one with symlinks.
RUN ./configure \
        --prefix=/opt/ejudge \
        --enable-charset=utf-8 \
        --with-httpd-cgi-bin-dir=/opt/ejudge/libexec/ejudge/cgi-bin \
        --with-httpd-htdocs-dir=/var/www/html \
        --enable-ajax \
        --enable-local-dir=/var/lib/ejudge \
        --enable-hidden-server-bins \
        --with-primary-user=ejudge \
        --with-exec-user=ejexec \
        --with-compile-user=ejcompile \
        --enable-compile-spool-dir \
        --enable-run-spool-dir \
        --enable-contests-status-dir

# Why: plugins/telegram/Makefile.in builds the plugin as soon as a mongo client library is detected, although
# its main.make hard-codes a MySQL client and curl as well. Detecting a MySQL client is not an option: compiled
# with it, ejudge-setup switches batch mode to MySQL databases with no way to turn that off
# (initialize_mysql_vars in bin/ejudge-setup.c), which is why upstream's compose file runs MariaDB. The stand
# has no Telegram notifications, so the plugin becomes upstream's own empty target.
RUN cp plugins/telegram/empty.make plugins/telegram/Makefile

# Why three invocations: `all` lists prereq_all, local_all and subdirs_all as independent prerequisites,
# so a parallel make may link ej-page-gen before libdwarf from prereq_all exists (main.unix.make).
# Each phase is parallel inside, the phases are sequential.
ENV MAKEFLAGS="-j${JOBS}"
RUN make RELEASE=1 prereq_all \
 && make RELEASE=1 local_all \
 && make RELEASE=1 all \
 && make RELEASE=1 install

# make install never installs the sandbox helpers; ejudge-suid-setup copies them from the build tree and is
# the only step that gives them their setuid mode.
RUN /opt/ejudge/bin/ejudge-suid-setup

# -----------------------------------------------------------------------------------------------
FROM base AS runtime
ARG EJUDGE_TAG
ARG EJUDGE_SHA
ARG DEBIAN_BASE
ARG DEBIAN_DIGEST
# Contest languages of the image. See the template pruning below.
ARG EJ_LANGUAGES="gcc g++ python3"

# Ordered after the build stage on purpose, so that package installation never overlaps with compilation.
COPY --from=build /opt/ejudge /opt/ejudge

# gawk: the compiler probes (`*-version` scripts) are shell scripts that need it, both for ejudge-setup below
#       and for ejudge-configure-compilers afterwards.
# libmongoc-1.0-0, libzip5: runtime libraries of v3.14.0's bson and zip code; harmless for v3.10.3.
# net-tools: the daemons list network interfaces by running /sbin/ifconfig, with no fallback (unix/ej_process.c).
RUN apt-install \
        apache2 net-tools \
        gcc g++ python3 gawk \
        libexpat1 zlib1g libuuid1 libelf1 libncurses6 libmongoc-1.0-0 libzip5

# Upstream's user model (docker/build.sh): ejudge owns the installation and runs the daemons, ejexec runs
# submitted solutions, ejcompile compiles them. Fixed ids keep the layers independent of the build host.
RUN groupadd --gid 1000 ejudge \
 && useradd --uid 1000 --gid ejudge --create-home --home-dir /home/ejudge --shell /bin/bash \
            --comment 'ejudge user' ejudge \
 && groupadd --gid 1001 ejexec \
 && useradd --uid 1001 --gid ejexec --home-dir / --no-create-home --shell /usr/sbin/nologin \
            --comment 'ejudge executor' ejexec \
 && groupadd --gid 1002 ejcompile \
 && useradd --uid 1002 --gid ejcompile --home-dir /home/judges/compile --no-create-home \
            --shell /usr/sbin/nologin --comment 'ejudge compiler' ejcompile

# Re-run on the copied tree so the setuid mode does not depend on how COPY --from treats it.
RUN cd /opt/ejudge/libexec/ejudge/bin && /opt/ejudge/bin/ejudge-suid-setup

# ejudge-setup enables every language whose `*-version` probe finds a tool on PATH (reconfigure_all_languages
# in lib/lang_config_vis.c), so perl or bash would become contest languages of this image. The probes are
# copied from this template directory: keeping only the wanted templates is how the languages are chosen.
# TODO: remove together with the upstream sample contest once the real seed is baked into the image.
RUN <<'SH'
set -eu
cd /opt/ejudge/libexec/ejudge/lang/in
keep=" $(for lang in ${EJ_LANGUAGES}; do printf '%s.in %s-version.in ' "${lang}" "${lang}"; done)"
for template in *.in; do
  case " ${keep} " in *" ${template} "*) ;; *) rm -- "${template}" ;; esac
done
echo "kept language templates:${keep}"
SH

# Non-interactive installation: `ejudge-setup -b` skips its ncurses UI and `-B` makes the generated script run
# without the "are you sure" prompt. The tool switches to the ejudge user, so it writes its script into that
# user's home directory; the script itself insists on root.
# TODO: the contest installed here is the upstream sample; remove this step once the real seed is baked into
# the image.
RUN cd /home/ejudge \
 && /opt/ejudge/bin/ejudge-setup -u ejudge -g ejudge -b -B \
 && sh /home/ejudge/ejudge-install.sh

# Checks and fix-ups on the fresh installation.
RUN <<'SH'
set -eu
serve_cfg=/home/judges/000001/conf/serve.cfg

# A probe answers "no" silently when a tool it needs is missing from the image, so the result is verified.
actual=" $(awk '/^\[language\]/{in_language=1; next} /^\[/{in_language=0} in_language && /^short_name = /{sub(/^short_name = "/, ""); sub(/"$/, ""); print}' "${serve_cfg}" | sort | tr '\n' ' ')"
expected=" $(printf '%s\n' ${EJ_LANGUAGES} | sort | tr '\n' ' ')"
if [ "${actual}" != "${expected}" ]; then
  echo "serve.cfg lists languages:${actual}, expected:${expected}" >&2
  exit 1
fi

# TODO: the three edits below make the upstream sample contest usable until the real seed is baked into the
# image.
# The sample contest lasts 5 hours (`contest_time = 300` minutes, generate_serve_cfg in bin/ejudge-setup.c).
# Removing the line would not help: eJudge then falls back to its default of 5 hours (lib/prepare.c), so the
# directive is set to 0, which means no end.
sed -i 's/^contest_time = 300$/contest_time = 0/' "${serve_cfg}"
grep -qx 'contest_time = 0' "${serve_cfg}"
# The sandbox of a stock kernel is the setuid helper ej-suid-exec: solutions and checkers run as the ejexec
# user. It is switched on per problem or language with `enable_suid_run`, which only applies while `secure_run`
# is off (lib/serve_2.c). ejudge-setup emits `secure_run` and `detect_violations` instead, but just for a patched
# kernel or libcap (CONF_HAS_SECURE_EXEC, configure.ac): with them a stock kernel fails every check
# (`run: task_EnableSecureExec() failed`, lib/run_common.c). Both sample problems inherit the abstract one.
sed -i '/^short_name = Generic$/,/^abstract$/ { /^abstract$/a\
enable_suid_run
}' "${serve_cfg}"
[ "$(grep -c -x enable_suid_run "${serve_cfg}")" -eq 1 ]

# eJudge starts a contest by itself only when its description carries a scheduled time in the past
# ("it's time to start!" in lib/new_server_html.c); otherwise an administrator has to start it by hand.
sed -i 's|^  <root_dir>|  <sched_time>2000-01-01 00:00:00</sched_time>\n  <root_dir>|' \
  /home/judges/data/contests/000001.xml
grep -q '^  <sched_time>2000-01-01 00:00:00</sched_time>$' /home/judges/data/contests/000001.xml

# ejudge-setup writes the machine's host name into ejudge.xml (server_name, server_main_url, register_*),
# and the compile server's spool directory is named after the host as well (os_NodeName() in
# bin/ej-compile-control.c). Neither name from the build means anything in the running container.
sed -i "s/$(hostname)/localhost/g" /home/judges/data/ejudge.xml
rm -rf /home/ej-compile-spool/*

# Group write for ejcompile, as in upstream's docker/entrypoint.sh; the run spool is not created by the
# installation and /home belongs to root.
chown ejudge:ejcompile /home/ej-compile-spool
chmod 775 /home/ej-compile-spool
install -d -m 0755 -o ejudge -g ejudge /home/ej-run-spool
install -m 660 -o ejudge -g ejcompile /dev/null /home/judges/var/ej-compile.log
SH

# Why: Debian's default site and serve-cgi-bin.conf both claim /cgi-bin/, and cgid is the CGI module
# for the threaded MPM Debian enables (mpm_event).
COPY apache-ejudge.conf /etc/apache2/sites-available/ejudge.conf
RUN a2enmod -q cgid && a2dissite -q 000-default && a2disconf -q serve-cgi-bin && a2ensite -q ejudge

COPY --chmod=755 entrypoint.sh /usr/local/sbin/ejudge-entrypoint
COPY --chmod=755 healthcheck.py /usr/local/sbin/ejudge-healthcheck

ENV PATH=/opt/ejudge/bin:${PATH}
EXPOSE 80

HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=3 CMD ["ejudge-healthcheck"]

LABEL org.opencontainers.image.version="${EJUDGE_TAG}" \
      org.opencontainers.image.revision="${EJUDGE_SHA}" \
      org.opencontainers.image.licenses="GPL-2.0-or-later" \
      org.opencontainers.image.base.name="${DEBIAN_BASE}" \
      org.opencontainers.image.base.digest="${DEBIAN_DIGEST}"

ENTRYPOINT ["ejudge-entrypoint"]
