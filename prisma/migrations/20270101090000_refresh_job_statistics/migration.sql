-- Postgres knew nothing about the new group_id column and picked slow plans for the job lists.
ANALYZE "jobs";
