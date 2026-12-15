-- Roommate Finder (issue #101).
--
-- A boarder's roommate profile holds their matching preferences in the same row:
-- they are always read together, so a separate preferences table adds a join and
-- nothing else. Gender and birth date are self-declared and live only here.
CREATE TABLE IF NOT EXISTS roommate_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  birth_date TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('male', 'female', 'other')),
  occupation_type TEXT NOT NULL CHECK (occupation_type IN ('student', 'working', 'other')),
  school_or_workplace TEXT NOT NULL DEFAULT '',
  show_photo INTEGER NOT NULL DEFAULT 1,
  preferred_city TEXT NOT NULL,
  budget_min INTEGER NOT NULL CHECK (budget_min >= 0),
  budget_max INTEGER NOT NULL CHECK (budget_max >= budget_min),
  preferred_roommate_gender TEXT NOT NULL DEFAULT 'any'
    CHECK (preferred_roommate_gender IN ('male', 'female', 'any')),
  move_in_date TEXT NOT NULL,
  preferred_room_type TEXT NOT NULL DEFAULT 'any'
    CHECK (preferred_room_type IN ('private', 'shared', 'dorm', 'any')),
  max_roommates INTEGER NOT NULL DEFAULT 1 CHECK (max_roommates BETWEEN 1 AND 10),
  sleep_schedule TEXT NOT NULL DEFAULT 'flexible'
    CHECK (sleep_schedule IN ('early', 'night', 'flexible')),
  cleanliness TEXT NOT NULL DEFAULT 'flexible'
    CHECK (cleanliness IN ('very', 'moderate', 'flexible')),
  smoking TEXT NOT NULL DEFAULT 'non_smoker' CHECK (smoking IN ('smoker', 'non_smoker')),
  -- 1 = only match people with the same smoking status (an eligibility rule).
  smoking_strict INTEGER NOT NULL DEFAULT 0,
  environment TEXT NOT NULL DEFAULT 'flexible'
    CHECK (environment IN ('quiet', 'moderate', 'flexible')),
  social TEXT NOT NULL DEFAULT 'balanced'
    CHECK (social IN ('introverted', 'balanced', 'outgoing')),
  other_habits TEXT NOT NULL DEFAULT '',
  about_me TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  is_discoverable INTEGER NOT NULL DEFAULT 1,
  -- Set by an admin acting on a report; the owner cannot clear it.
  hidden_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_roommate_profiles_discover
  ON roommate_profiles(is_active, is_discoverable, hidden_at);

-- A request is also the connection: once accepted it stays 'accepted' and ending
-- the connection stamps ended_at. One table keeps "one active link per pair"
-- enforceable by a single index.
CREATE TABLE IF NOT EXISTS roommate_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id INTEGER NOT NULL,
  receiver_id INTEGER NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled')),
  responded_at TEXT,
  ended_at TEXT,
  ended_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (sender_id <> receiver_id),
  FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (ended_by) REFERENCES users(id) ON DELETE SET NULL
);

-- At most one pending request or live connection per unordered pair.
CREATE UNIQUE INDEX IF NOT EXISTS idx_roommate_requests_active_pair
  ON roommate_requests(min(sender_id, receiver_id), max(sender_id, receiver_id))
  WHERE status = 'pending' OR (status = 'accepted' AND ended_at IS NULL);

CREATE INDEX IF NOT EXISTS idx_roommate_requests_receiver
  ON roommate_requests(receiver_id, status);

CREATE INDEX IF NOT EXISTS idx_roommate_requests_sender
  ON roommate_requests(sender_id, status);

CREATE TABLE IF NOT EXISTS roommate_blocks (
  blocker_id INTEGER NOT NULL,
  blocked_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id),
  FOREIGN KEY (blocker_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_roommate_blocks_blocked ON roommate_blocks(blocked_id);

CREATE TABLE IF NOT EXISTS roommate_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL,
  reported_id INTEGER NOT NULL,
  reason TEXT NOT NULL
    CHECK (reason IN ('fake_profile', 'harassment', 'inappropriate', 'scam', 'other')),
  details TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'actioned')),
  resolved_by INTEGER,
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (reporter_id <> reported_id),
  FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (reported_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL
);

-- One open report per reporter and reported user.
CREATE UNIQUE INDEX IF NOT EXISTS idx_roommate_reports_open
  ON roommate_reports(reporter_id, reported_id) WHERE status = 'open';

CREATE INDEX IF NOT EXISTS idx_roommate_reports_status ON roommate_reports(status, created_at);

-- Find a Room Together: one roommate proposes a room, the other accepts, and
-- only then one linked application per boarder is created.
CREATE TABLE IF NOT EXISTS roommate_room_proposals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  connection_id INTEGER NOT NULL,
  room_id INTEGER NOT NULL,
  proposed_by INTEGER NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  responded_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (connection_id) REFERENCES roommate_requests(id) ON DELETE CASCADE,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (proposed_by) REFERENCES users(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_roommate_proposals_pending
  ON roommate_room_proposals(connection_id, room_id) WHERE status = 'pending';

-- Linked (joint) applications share the proposal that created them.
ALTER TABLE applications ADD COLUMN roommate_proposal_id INTEGER
  REFERENCES roommate_room_proposals(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_applications_roommate_proposal
  ON applications(roommate_proposal_id) WHERE roommate_proposal_id IS NOT NULL;

-- Roommate threads reuse message_threads: the lower user id sits in landlord_id
-- and the higher in boarder_id, so the existing (landlord_id, boarder_id) unique
-- index still means "one thread per pair". Boarders and landlords are disjoint
-- accounts, so a roommate pair never collides with a landlord pair.
ALTER TABLE message_threads ADD COLUMN kind TEXT NOT NULL DEFAULT 'landlord'
  CHECK (kind IN ('landlord', 'roommate'));
