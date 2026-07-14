/*
# Enable REPLICA IDENTITY FULL on realtime tables

## Why this is required

Supabase's realtime postgres_changes subscription delivers UPDATE and DELETE
events via PostgreSQL logical replication. By default, a table uses
REPLICA IDENTITY DEFAULT which only includes the primary key in the WAL
(Write-Ahead Log) record. This means:

- UPDATE events sent to the client have an empty `old` record and may be
  missing non-PK fields in some Supabase versions.
- DELETE events sent to the client have an empty `old` record, so the client
  cannot identify *which* row was deleted.

Setting REPLICA IDENTITY FULL causes PostgreSQL to write the entire row into
the WAL for every UPDATE and DELETE, so Supabase Realtime can forward the
complete `old` and `new` payloads to subscribers.

This is necessary for:
1. The `useActiveUsers` DELETE handler to receive `payload.old.id` and remove
   the correct pin from the map.
2. UPDATE events to deliver the full row (lat, lng, last_seen) so coordinate
   changes re-render pins instantly without a full page reload.

## Tables affected
- prox_users
- prox_messages
*/

ALTER TABLE prox_users REPLICA IDENTITY FULL;
ALTER TABLE prox_messages REPLICA IDENTITY FULL;
