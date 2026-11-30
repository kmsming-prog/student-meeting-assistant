CREATE TABLE IF NOT EXISTS booking_topics (
  booking_id TEXT PRIMARY KEY REFERENCES bookings(id),
  topic TEXT CHECK (topic IS NULL OR length(topic) BETWEEN 1 AND 60),
  updated_at INTEGER NOT NULL
);
