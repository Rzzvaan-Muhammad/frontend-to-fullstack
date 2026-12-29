-- Runs once, the first time the container starts with an empty volume.
-- Each app gets its own database (same schema, separate data) so each one owns
-- its migrations and a race test in one app can't disturb the other.
CREATE DATABASE practice_fastapi;
CREATE DATABASE practice_nest;
