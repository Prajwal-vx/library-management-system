-- Shared prerequisite for advanced academic modules.
-- Adds the faculty role without changing existing member circulation rules.
ALTER TABLE users
  MODIFY role ENUM('admin', 'librarian', 'faculty', 'member') NOT NULL DEFAULT 'member';
