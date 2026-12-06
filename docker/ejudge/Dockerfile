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
COPY --chmod=755 apt-snapshot.sh apt-install.sh /usr/local/sbin/
RUN apt-snapshot

# -----------------------------------------------------------------------------------------------
FROM base AS build
ARG EJUDGE_TAG
ARG EJUDGE_SHA
ARG JOBS

# gettext: without xgettext/msgfmt configure disables NLS, and both tags call gettext() directly
#         (lib/new_server_html.c) and fail to compile.
# libmongoc-dev: v3.14.0 compiles lib/testing_report_bson.c unconditionally and takes the include path for
#         bson/bson.h from `pkg-config --cflags libmongoc-1.0` (configure.ac).
# sharutils: make always regenerates contest-1/contest-1.c through uuencode (contest-1/make-c.sh) and silently
#         writes an empty file when the tool is missing, which breaks the sample contest installation.
# gawk, bzip2: configure refuses to start without them (configure.ac).
# ca-certificates: the -slim image has none, and the clone goes over https.
RUN apt-install \
        build-essential bison flex gawk bzip2 pkg-config gettext sharutils \
        libexpat1-dev zlib1g-dev uuid-dev libelf-dev libncurses-dev libmongoc-dev \
        git ca-certificates

WORKDIR /src
RUN git clone --quiet --depth 1 --branch "${EJUDGE_TAG}" https://github.com/blackav/ejudge.git ejudge
WORKDIR /src/ejudge
RUN [ "$(git rev-parse HEAD)" = "${EJUDGE_SHA}" ] \
    || { echo "EJUDGE_TAG=${EJUDGE_TAG} now resolves to $(git rev-parse HEAD), pinned is ${EJUDGE_SHA}" >&2; exit 1; }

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
ARG EJ_LANGUAGES=gcc g++ python3

# Ordered after the build stage on purpose, so that package installation never overlaps with compilation.
COPY --from=build /opt/ejudge /opt/ejudge

# gawk: the compiler probes (`*-version` scripts) are shell scripts that need it, both for ejudge-setup below
#       and for ejudge-configure-compilers afterwards.
# libmongoc-1.0-0: runtime library of v3.14.0's bson code; harmless for v3.10.3.
RUN apt-install \
        apache2 \
        gcc g++ python3 gawk \
        libexpat1 zlib1g libuuid1 libelf1 libncurses6 libmongoc-1.0-0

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
# TODO(S1-03): remove together with the ejudge-setup sample contest if the real seed declares [language] itself.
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
# TODO(S1-03): the contest installed here is the upstream sample; the real seed replaces it.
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

# TODO(S1-03): the two edits below make the upstream sample contest usable until the real seed lands.
# The sample contest lasts 5 minutes (`contest_time = 300`, generate_serve_cfg in bin/ejudge-setup.c);
# without the directive the contest never ends.
sed -i '/^contest_time = 300$/d' "${serve_cfg}"
# ejudge-setup emits the sandbox directives only when configure detected a patched libcap or kernel
# (CONF_HAS_SECURE_EXEC, configure.ac and bin/ejudge-setup.c). The sandbox is built regardless;
# on a stock kernel these two lines switch it on.
sed -i '/^compile_max_file_size = /a\
secure_run\
detect_violations' "${serve_cfg}"
[ "$(grep -c -x -e secure_run -e detect_violations "${serve_cfg}")" -eq 2 ]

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
