#!/bin/sh
set -eu

/usr/local/sbin/ejudge-seed-db &
database_pid=$!
trap 'kill -TERM "$database_pid" 2>/dev/null || true; wait "$database_pid" || true' EXIT

socket=/run/bj-seed-db/mysql.sock
# submit_mysql has a foreign key to the MySQL user ID, even with the XML userlist as the login backend.
user_values=$(python3 - <<'PYTHON'
import xml.etree.ElementTree as ET

users = ET.parse("/home/judges/data/db/userlist.xml").getroot().findall("user")
print(", ".join(f"({int(user.attrib['id'])})" for user in users))
PYTHON
)
for attempt in $(seq 1 50); do
    if mariadb-admin --socket="$socket" ping >/dev/null 2>&1; then
        mariadb --socket="$socket" <<SQL
CREATE DATABASE ejudge CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE TABLE ejudge.config (config_key VARCHAR(64) PRIMARY KEY, config_val VARCHAR(64));
CREATE TABLE ejudge.logins (user_id INT UNSIGNED PRIMARY KEY);
INSERT INTO ejudge.logins (user_id) VALUES $user_values;
CREATE USER 'ejudge'@'localhost' IDENTIFIED VIA unix_socket;
GRANT ALL ON ejudge.* TO 'ejudge'@'localhost';
SQL
        mariadb-admin --socket="$socket" shutdown
        wait "$database_pid"
        trap - EXIT
        exit 0
    fi
    kill -0 "$database_pid"
    sleep 0.2
done
echo "MariaDB seed initialization timed out" >&2
exit 1
