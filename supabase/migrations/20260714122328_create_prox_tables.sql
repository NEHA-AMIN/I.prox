/*
# i.prox — Create proximity users and messages tables

## Purpose
i.prox is a real-time, multi-user proximity map app. Users open the app on their
phone, enter an identity ("I want to go as..."), flip a "Go Public" toggle, and
their live GPS location is continuously pushed to the database. All other public
users appear as moving pins on a shared map. Users can tap a pin for details or
long-press to open a direct real-time chat.

This is a single-tenant, no-auth app — there is no sign-in screen. Every client
uses the anon key, so all policies must allow `anon, authenticated`.

## New Tables

### prox_users
- `id` (text, primary key) — a client-generated session ID stored in localStorage.
- `name` (text, not null) — the "I want to go as..." identity string.
- `role` (text, default 'public') — whether the user is broadcasting location.
- `lat` (double precision) — current latitude (nullable until first fix).
- `lng` (double precision) — current longitude (nullable until first fix).
- `last_seen` (timestamptz, default now()) — heartbeat timestamp; stale rows
  (>2 min old) are filtered out client-side and periodically cleaned up.

### prox_messages
- `id` (uuid, primary key, default gen_random_uuid()).
- `sender_id` (text, not null) — FK to prox_users.id, cascade delete.
- `recipient_id` (text, not null) — FK to prox_users.id, cascade delete.
- `content` (text, not null) — message body.
- `created_at` (timestamptz, default now()).

## Security
- RLS enabled on both tables.
- All CRUD policies scoped to `anon, authenticated` because the app has no
  sign-in flow and intentionally shares data across all users in a room.

## Important Notes
1. No `user_id` / `auth.uid()` — this is a no-auth app by design.
2. `USING (true)` / `WITH CHECK (true)` is intentional: the data is public and
   shared among all users in the same proximity session.
3. Stale rows are cleaned both client-side (last_seen > 2 min filter) and via
   a lightweight periodic delete of rows older than 5 minutes to keep the table
   from growing unbounded during testing.
*/

CREATE TABLE IF NOT EXISTS prox_users (
  id text PRIMARY KEY,
  name text NOT NULL,
  role text NOT NULL DEFAULT 'public',
  lat double precision,
  lng double precision,
  last_seen timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE prox_users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_prox_users" ON prox_users;
CREATE POLICY "anon_select_prox_users" ON prox_users FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_prox_users" ON prox_users;
CREATE POLICY "anon_insert_prox_users" ON prox_users FOR INSERT
  TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_prox_users" ON prox_users;
CREATE POLICY "anon_update_prox_users" ON prox_users FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_prox_users" ON prox_users;
CREATE POLICY "anon_delete_prox_users" ON prox_users FOR DELETE
  TO anon, authenticated USING (true);


CREATE TABLE IF NOT EXISTS prox_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id text NOT NULL REFERENCES prox_users(id) ON DELETE CASCADE,
  recipient_id text NOT NULL REFERENCES prox_users(id) ON DELETE CASCADE,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE prox_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_prox_messages" ON prox_messages;
CREATE POLICY "anon_select_prox_messages" ON prox_messages FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_prox_messages" ON prox_messages;
CREATE POLICY "anon_insert_prox_messages" ON prox_messages FOR INSERT
  TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_prox_messages" ON prox_messages;
CREATE POLICY "anon_update_prox_messages" ON prox_messages FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_prox_messages" ON prox_messages;
CREATE POLICY "anon_delete_prox_messages" ON prox_messages FOR DELETE
  TO anon, authenticated USING (true);

-- Index for efficiently fetching messages between two users
CREATE INDEX IF NOT EXISTS idx_prox_messages_parties
  ON prox_messages (sender_id, recipient_id, created_at);

-- Index for stale-row cleanup queries
CREATE INDEX IF NOT EXISTS idx_prox_users_last_seen
  ON prox_users (last_seen);
