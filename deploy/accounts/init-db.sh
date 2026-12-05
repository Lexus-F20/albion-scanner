#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username postgres --dbname postgres --set=auth_pass="$KEYCLOAK_DB_PASSWORD" <<'SQL'
CREATE ROLE albion_auth LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'auth_pass';
CREATE DATABASE keycloak OWNER albion_auth;
REVOKE ALL ON DATABASE keycloak FROM PUBLIC;
SQL
