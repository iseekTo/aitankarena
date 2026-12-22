-- Each UTC daily board has its own anonymous participants.
CREATE TABLE IF NOT EXISTS one_shot_results (
  board TEXT NOT NULL,
  participant TEXT NOT NULL,
  shots INTEGER NOT NULL CHECK(shots BETWEEN 0 AND 5),
  PRIMARY KEY (board, participant)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS one_shot_distribution ON one_shot_results(board, shots);
