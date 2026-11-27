-- ---------------------------------------------------------------------------
-- Modules 13-15: occupancy intelligence, donations/exchange, data governance
-- ---------------------------------------------------------------------------
-- Existing catalogue and community data are reused. The source columns below
-- tag donated/exchanged stock without creating another generic book listing.

SET @sql = (
  SELECT IF(
    EXISTS(
      SELECT 1 FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'books' AND COLUMN_NAME = 'source'
    ),
    'SELECT 1',
    'ALTER TABLE books ADD COLUMN source ENUM(''regular'',''donation'',''exchange'') NOT NULL DEFAULT ''regular'' AFTER is_active'
  )
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    EXISTS(
      SELECT 1 FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'book_copies' AND COLUMN_NAME = 'source'
    ),
    'SELECT 1',
    'ALTER TABLE book_copies ADD COLUMN source ENUM(''regular'',''donation'',''exchange'') NOT NULL DEFAULT ''regular'' AFTER condition_grade'
  )
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    EXISTS(
      SELECT 1 FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'community_books' AND COLUMN_NAME = 'source'
    ),
    'SELECT 1',
    'ALTER TABLE community_books ADD COLUMN source ENUM(''community'',''donation'',''exchange'') NOT NULL DEFAULT ''community'' AFTER listing_type'
  )
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ---------------------------------------------------------------------------
-- 13. Occupancy intelligence (aggregate-only reads)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS occupancy_snapshots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  room_id BIGINT UNSIGNED NOT NULL,
  source ENUM('checkin', 'sensor') NOT NULL,
  occupied INT UNSIGNED NOT NULL DEFAULT 0,
  capacity INT UNSIGNED NOT NULL DEFAULT 0,
  available INT UNSIGNED NOT NULL DEFAULT 0,
  occupancy_rate TINYINT UNSIGNED NOT NULL DEFAULT 0,
  estimate BOOLEAN NOT NULL DEFAULT TRUE,
  checkin_count INT UNSIGNED NOT NULL DEFAULT 0,
  sensor_count INT UNSIGNED NOT NULL DEFAULT 0,
  captured_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_occ_snapshots_room_time (room_id, captured_at),
  KEY idx_occ_snapshots_source_time (source, captured_at),
  CONSTRAINT chk_occ_snapshot_capacity CHECK (occupied <= capacity),
  CONSTRAINT fk_occ_snapshots_room FOREIGN KEY (room_id) REFERENCES study_rooms (id) ON DELETE CASCADE,
  CONSTRAINT fk_occ_snapshots_user FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS occupancy_sensor_readings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  room_id BIGINT UNSIGNED NOT NULL,
  sensor_ref VARCHAR(80) NOT NULL,
  occupant_count INT UNSIGNED NOT NULL,
  is_estimate BOOLEAN NOT NULL DEFAULT TRUE,
  recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  recorded_by_user_id BIGINT UNSIGNED NULL,
  notes VARCHAR(300) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_occ_sensors_room_time (room_id, recorded_at),
  KEY idx_occ_sensors_ref (sensor_ref),
  CONSTRAINT chk_occ_sensor_count CHECK (occupant_count <= 10000),
  CONSTRAINT fk_occ_sensors_room FOREIGN KEY (room_id) REFERENCES study_rooms (id) ON DELETE CASCADE,
  CONSTRAINT fk_occ_sensors_user FOREIGN KEY (recorded_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 14. Donation and book exchange (extends community_books)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS donation_offers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NOT NULL,
  community_book_id BIGINT UNSIGNED NULL,
  offer_type ENUM('donation', 'exchange') NOT NULL DEFAULT 'donation',
  title VARCHAR(200) NOT NULL,
  author VARCHAR(190) NOT NULL,
  isbn VARCHAR(32) NULL,
  condition_grade ENUM('new', 'good', 'worn', 'damaged') NOT NULL DEFAULT 'good',
  description VARCHAR(1000) NULL,
  status ENUM('submitted', 'inspected', 'accepted', 'rejected', 'needs_repair', 'converted', 'exchanged') NOT NULL DEFAULT 'submitted',
  decision_notes VARCHAR(500) NULL,
  decided_by_user_id BIGINT UNSIGNED NULL,
  decided_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_donation_offers_status (status, created_at),
  KEY idx_donation_offers_member (member_id, status),
  KEY idx_donation_offers_community (community_book_id),
  CONSTRAINT fk_donation_offers_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE,
  CONSTRAINT fk_donation_offers_community FOREIGN KEY (community_book_id) REFERENCES community_books (id) ON DELETE SET NULL,
  CONSTRAINT fk_donation_offers_decider FOREIGN KEY (decided_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS donation_inspections (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  offer_id BIGINT UNSIGNED NOT NULL,
  inspected_by_user_id BIGINT UNSIGNED NOT NULL,
  condition_grade ENUM('new', 'good', 'worn', 'damaged') NOT NULL DEFAULT 'good',
  recommendation ENUM('accepted', 'rejected', 'needs_repair') NOT NULL,
  condition_notes VARCHAR(500) NULL,
  inspected_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_donation_inspections_offer_time (offer_id, inspected_at),
  CONSTRAINT fk_donation_inspections_offer FOREIGN KEY (offer_id) REFERENCES donation_offers (id) ON DELETE CASCADE,
  CONSTRAINT fk_donation_inspections_user FOREIGN KEY (inspected_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS exchange_transactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  offer_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  status ENUM('pending', 'completed', 'cancelled') NOT NULL DEFAULT 'pending',
  notes VARCHAR(500) NULL,
  completed_by_user_id BIGINT UNSIGNED NULL,
  completed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_exchange_transactions_offer (offer_id, status),
  KEY idx_exchange_transactions_member (member_id, status),
  CONSTRAINT fk_exchange_transactions_offer FOREIGN KEY (offer_id) REFERENCES donation_offers (id) ON DELETE CASCADE,
  CONSTRAINT fk_exchange_transactions_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE RESTRICT,
  CONSTRAINT fk_exchange_transactions_user FOREIGN KEY (completed_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS donated_inventory (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  offer_id BIGINT UNSIGNED NULL,
  exchange_transaction_id BIGINT UNSIGNED NULL,
  book_id BIGINT UNSIGNED NOT NULL,
  book_copy_id BIGINT UNSIGNED NOT NULL,
  barcode VARCHAR(80) NOT NULL,
  source ENUM('donation', 'exchange') NOT NULL,
  condition_grade ENUM('new', 'good', 'worn', 'damaged') NOT NULL DEFAULT 'good',
  status ENUM('pending', 'available', 'issued', 'withdrawn') NOT NULL DEFAULT 'available',
  notes VARCHAR(500) NULL,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_donated_inventory_barcode (barcode),
  KEY idx_donated_inventory_source_status (source, status),
  KEY idx_donated_inventory_offer (offer_id),
  KEY idx_donated_inventory_copy (book_copy_id),
  CONSTRAINT fk_donated_inventory_offer FOREIGN KEY (offer_id) REFERENCES donation_offers (id) ON DELETE SET NULL,
  CONSTRAINT fk_donated_inventory_exchange FOREIGN KEY (exchange_transaction_id) REFERENCES exchange_transactions (id) ON DELETE SET NULL,
  CONSTRAINT fk_donated_inventory_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE RESTRICT,
  CONSTRAINT fk_donated_inventory_copy FOREIGN KEY (book_copy_id) REFERENCES book_copies (id) ON DELETE RESTRICT,
  CONSTRAINT fk_donated_inventory_user FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 15. Privacy and data governance
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reading_history_visibility (
  member_id BIGINT UNSIGNED NOT NULL,
  visibility ENUM('private', 'faculty', 'staff', 'everyone') NOT NULL DEFAULT 'private',
  notes VARCHAR(300) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (member_id),
  CONSTRAINT fk_reading_history_visibility_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS data_retention_policies (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  record_type VARCHAR(80) NOT NULL,
  retention_days INT UNSIGNED NOT NULL DEFAULT 365,
  action ENUM('keep', 'anonymize', 'delete') NOT NULL DEFAULT 'keep',
  description VARCHAR(500) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_retention_policy_type (record_type),
  KEY idx_retention_policies_active (is_active, record_type),
  CONSTRAINT fk_retention_policies_user FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS data_deletion_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NOT NULL,
  requested_by_user_id BIGINT UNSIGNED NOT NULL,
  scope ENUM('reading_history', 'loans', 'reviews', 'all_personal') NOT NULL,
  status ENUM('pending', 'approved', 'rejected', 'completed') NOT NULL DEFAULT 'pending',
  reason VARCHAR(500) NULL,
  decision_notes VARCHAR(500) NULL,
  decided_by_user_id BIGINT UNSIGNED NULL,
  decided_at DATETIME NULL,
  scheduled_for DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_deletion_requests_status (status, created_at),
  KEY idx_deletion_requests_member (member_id, status),
  CONSTRAINT fk_deletion_requests_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE,
  CONSTRAINT fk_deletion_requests_requester FOREIGN KEY (requested_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_deletion_requests_decider FOREIGN KEY (decided_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sensitive_access_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_user_id BIGINT UNSIGNED NOT NULL,
  subject_member_id BIGINT UNSIGNED NOT NULL,
  record_type ENUM('loans', 'fines', 'reviews', 'reading_history') NOT NULL,
  access_type ENUM('read', 'export') NOT NULL DEFAULT 'read',
  endpoint VARCHAR(190) NULL,
  reason VARCHAR(300) NOT NULL,
  record_count INT UNSIGNED NOT NULL DEFAULT 0,
  ip VARCHAR(45) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sensitive_access_subject_time (subject_member_id, created_at),
  KEY idx_sensitive_access_actor_time (actor_user_id, created_at),
  KEY idx_sensitive_access_type (record_type, created_at),
  CONSTRAINT fk_sensitive_access_actor FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_sensitive_access_subject FOREIGN KEY (subject_member_id) REFERENCES members (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Default policies are advisory only. An external scheduled job must enforce
-- them; this migration and the API never purge records automatically.
INSERT IGNORE INTO data_retention_policies
  (record_type, retention_days, action, description, is_active)
VALUES
  ('loans', 1825, 'anonymize', 'Loan history is anonymized after five years.', 1),
  ('fines', 1825, 'anonymize', 'Fine history is anonymized after five years.', 1),
  ('reviews', 1095, 'keep', 'Published reviews are retained for three years.', 1),
  ('reading_history', 730, 'anonymize', 'Reading history is anonymized after two years.', 1),
  ('occupancy_snapshots', 365, 'delete', 'Aggregate occupancy snapshots are deleted after one year.', 1);
