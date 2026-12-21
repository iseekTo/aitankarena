-- One total per public page per UTC day. No event or visitor records.
CREATE TABLE IF NOT EXISTS daily_page_requests (
  day TEXT NOT NULL,
  page TEXT NOT NULL,
  requests INTEGER NOT NULL,
  PRIMARY KEY (day, page)
) WITHOUT ROWID;
