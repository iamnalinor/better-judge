#!/bin/sh
# These two upstream plugins use MariaDB even when the regular userlist and run logs use files.
set -eu

install -d -m 0755 -o mysql -g mysql /run/bj-seed-db
exec mariadbd --user=mysql --skip-networking --socket=/run/bj-seed-db/mysql.sock \
    --pid-file=/run/bj-seed-db/mysql.pid --innodb-buffer-pool-size=32M --max-connections=10
