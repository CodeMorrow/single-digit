// Numbered migrations, forward only. migrations[0] is version 1. Never edit one that has shipped; add a new one.
// Golfer tables carry UUID id, created_at/updated_at (UTC ISO) and deleted_at (soft delete).
// Cache tables (course, course_geo, elevation) are refetchable and wiped with a hard DELETE, so they keep only saved_at.
export const migrations: string[][] = [
  [
    `CREATE TABLE course_ref (
      id TEXT PRIMARY KEY NOT NULL,
      osm_type TEXT NOT NULL CHECK (osm_type IN ('way', 'relation')),
      osm_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      lat REAL NOT NULL,
      lon REAL NOT NULL,
      starred INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )`,
    `CREATE UNIQUE INDEX course_ref_osm ON course_ref (osm_type, osm_id) WHERE deleted_at IS NULL`,
    `CREATE TABLE course (
      course_ref_id TEXT PRIMARY KEY NOT NULL REFERENCES course_ref (id),
      tags TEXT NOT NULL,
      outline TEXT,
      bbox TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      saved_at TEXT NOT NULL
    )`,
    `CREATE TABLE course_geo (
      course_ref_id TEXT PRIMARY KEY NOT NULL REFERENCES course_ref (id),
      features TEXT NOT NULL,
      saved_at TEXT NOT NULL
    )`,
    `CREATE TABLE round (
      id TEXT PRIMARY KEY NOT NULL,
      course_ref_id TEXT NOT NULL REFERENCES course_ref (id),
      status TEXT NOT NULL CHECK (status IN ('playing', 'done')),
      started_at TEXT NOT NULL,
      ended_at TEXT,
      current_hole INTEGER NOT NULL DEFAULT 1,
      pins TEXT NOT NULL DEFAULT '{}',
      tee_set_name TEXT,
      rating REAL,
      slope INTEGER,
      pars TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )`,
    // One playing round at a time: a double tap or a crash during Tee off can't make two.
    `CREATE UNIQUE INDEX round_one_playing ON round (status) WHERE status = 'playing' AND deleted_at IS NULL`,
    `CREATE INDEX round_course ON round (course_ref_id)`,
    `CREATE TABLE setting (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  ],
  [
    // The golfer's tap on the middle of a green OSM doesn't map. Their own data: kept when the cached map is wiped.
    `CREATE TABLE green_tap (
      id TEXT PRIMARY KEY NOT NULL,
      course_ref_id TEXT NOT NULL REFERENCES course_ref (id),
      hole_index INTEGER NOT NULL,
      lon REAL NOT NULL,
      lat REAL NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )`,
    `CREATE UNIQUE INDEX green_tap_hole ON green_tap (course_ref_id, hole_index) WHERE deleted_at IS NULL`,
  ],
  [
    // Cache: ground heights per hole (a HeightGrid as JSON), keyed by the OSM hole id so a renumbered refresh still finds it.
    `CREATE TABLE elevation (
      course_ref_id TEXT NOT NULL REFERENCES course_ref (id),
      hole_id TEXT NOT NULL,
      grid TEXT NOT NULL,
      saved_at TEXT NOT NULL,
      PRIMARY KEY (course_ref_id, hole_id)
    )`,
  ],
  [
    // One row per scored hole; hole_index is the play order, like round.current_hole. Totals are counted on read.
    `CREATE TABLE hole_score (
      id TEXT PRIMARY KEY NOT NULL,
      round_id TEXT NOT NULL REFERENCES round (id),
      hole_index INTEGER NOT NULL,
      score INTEGER NOT NULL,
      putts INTEGER,
      penalties INTEGER,
      fairway TEXT CHECK (fairway IN ('hit', 'left', 'right')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )`,
    `CREATE UNIQUE INDEX hole_score_hole ON hole_score (round_id, hole_index) WHERE deleted_at IS NULL`,
  ],
  [
    // The golfer's own tee sets. pars and stroke_indexes are JSON arrays in hole order, null where not typed.
    `CREATE TABLE tee_set (
      id TEXT PRIMARY KEY NOT NULL,
      course_ref_id TEXT NOT NULL REFERENCES course_ref (id),
      name TEXT NOT NULL,
      colour TEXT,
      rating REAL,
      slope INTEGER,
      yards INTEGER NOT NULL,
      pars TEXT NOT NULL,
      stroke_indexes TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )`,
    `CREATE INDEX tee_set_course ON tee_set (course_ref_id)`,
    // Tee-off snapshot, beside tee_set_name, rating, slope and pars. Rounds already saved keep NULL: no tee.
    `ALTER TABLE round ADD COLUMN stroke_indexes TEXT`,
    `ALTER TABLE round ADD COLUMN handicap_index REAL`,
  ],
  [
    // The golfer's bag. carry_set_at: only shots since then count toward the club's measured number.
    `CREATE TABLE club (
      id TEXT PRIMARY KEY NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('wood', 'hybrid', 'iron', 'wedge', 'putter')),
      name TEXT NOT NULL,
      carry_yd INTEGER NOT NULL,
      carry_set_at TEXT NOT NULL,
      chest_yd INTEGER,
      waist_yd INTEGER,
      knee_yd INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )`,
    // Where the ball lay before a shot. Distances are worked out on read, never stored.
    `CREATE TABLE shot (
      id TEXT PRIMARY KEY NOT NULL,
      round_id TEXT NOT NULL REFERENCES round (id),
      hole_index INTEGER NOT NULL,
      club_id TEXT REFERENCES club (id),
      swing TEXT NOT NULL CHECK (swing IN ('full', 'chest', 'waist', 'knee')),
      lat REAL NOT NULL,
      lon REAL NOT NULL,
      lie TEXT NOT NULL CHECK (lie IN ('green', 'fairway', 'bunker', 'rough', 'recovery')),
      marked_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )`,
    `CREATE INDEX shot_round ON shot (round_id)`,
  ],
];
