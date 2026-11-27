-- =============================================================
-- Shelfwise / WCBT Library Management System
-- MySQL 8.0+ schema
-- =============================================================

CREATE DATABASE IF NOT EXISTS lms_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE lms_db;

-- -------------------------------------------------------------
-- Users, authentication and sessions
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL,
  student_id VARCHAR(50) NULL,
  phone VARCHAR(30) NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'librarian', 'member') NOT NULL DEFAULT 'member',
  status ENUM('active', 'deactivated') NOT NULL DEFAULT 'active',
  token_version INT UNSIGNED NOT NULL DEFAULT 0,
  last_login_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_student_id (student_id),
  KEY idx_users_role_status (role, status),
  CONSTRAINT chk_users_token_version_nonnegative CHECK (token_version >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  jti CHAR(36) NOT NULL,
  token_version INT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sessions_jti (jti),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reset_token_hash (token_hash),
  KEY idx_reset_user (user_id),
  KEY idx_reset_expires (expires_at),
  CONSTRAINT fk_reset_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Library reference data
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_categories_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS publishers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(160) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_publishers_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS shelves (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  code VARCHAR(30) NOT NULL,
  floor VARCHAR(30) NULL,
  zone VARCHAR(30) NULL,
  aisle VARCHAR(30) NULL,
  map_row TINYINT UNSIGNED NULL,
  map_col TINYINT UNSIGNED NULL,
  description VARCHAR(300) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_shelves_name (name),
  UNIQUE KEY uq_shelves_code (code),
  KEY idx_shelves_location (floor, zone, aisle),
  CONSTRAINT chk_shelves_map_row CHECK (map_row IS NULL OR map_row BETWEEN 1 AND 8),
  CONSTRAINT chk_shelves_map_col CHECK (map_col IS NULL OR map_col BETWEEN 1 AND 8)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS settings (
  setting_key VARCHAR(80) NOT NULL,
  setting_value VARCHAR(255) NOT NULL,
  description VARCHAR(255) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (setting_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO settings (setting_key, setting_value, description) VALUES
  ('late_fee_per_day', '0.50', 'Late fee charged per overdue day'),
  ('loan_period_days', '14', 'Default loan period when no due date is supplied'),
  ('max_loans_per_member', '5', 'Maximum simultaneous active loans per member'),
  ('max_renewals', '2', 'Maximum renewals per loan'),
  ('renewal_days', '7', 'Days added by each renewal'),
  ('damage_fine_amount', '10.00', 'Flat fine when a copy is returned damaged'),
  ('loss_fine_amount', '50.00', 'Flat fine when a copy is reported lost'),
  ('reservation_ttl_hours', '48', 'Hours a ready reservation stays active before expiry'),
  ('trust_limit_new', '2', 'Borrowing allowance for new members'),
  ('trust_limit_trusted', '3', 'Borrowing allowance for trusted members'),
  ('trust_limit_gold', '5', 'Borrowing allowance for gold members'),
  ('trust_limit_platinum', '8', 'Borrowing allowance for platinum members'),
  ('trust_threshold_trusted', '3', 'Trust points needed for trusted tier'),
  ('trust_threshold_gold', '8', 'Trust points needed for gold tier'),
  ('trust_threshold_platinum', '15', 'Trust points needed for platinum tier'),
  ('trust_points_on_time', '1', 'Points earned for an on-time return'),
  ('trust_points_late', '-2', 'Points deducted for a late return'),
  ('trust_points_lost', '-3', 'Points deducted when a copy is lost'),
  ('dropbox_grace_hours', '0', 'Hours of grace after an after-hours drop-off before fines resume'),
  ('waiver_credit_early_amount', '2.00', 'Waiver credit earned for an early return'),
  ('waiver_credit_donation_amount', '5.00', 'Waiver credit earned when a donated book is approved'),
  ('study_checkin_grace_minutes', '15', 'Minutes allowed for a study seat check-in'),
  ('streak_badge_bookworm_weeks', '4', 'Consecutive active weeks for the Bookworm badge'),
  ('streak_badge_ontime_returns', '5', 'On-time returns for the Always On Time badge'),
  ('streak_badge_genres', '3', 'Distinct genres for the Genre Explorer badge')
ON DUPLICATE KEY UPDATE
  setting_value = VALUES(setting_value),
  description = VALUES(description);

-- -------------------------------------------------------------
-- Books and individual copies
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS books (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(255) NOT NULL,
  author VARCHAR(190) NOT NULL,
  isbn VARCHAR(32) NOT NULL,
  category_id BIGINT UNSIGNED NULL,
  publisher_id BIGINT UNSIGNED NULL,
  shelf_id BIGINT UNSIGNED NULL,
  shelf_location VARCHAR(100) NULL,
  shelf_row VARCHAR(20) NULL,
  shelf_level VARCHAR(20) NULL,
  cover_image_url VARCHAR(500) NULL,
  pages INT UNSIGNED NULL,
  price DECIMAL(10, 2) UNSIGNED NULL,
  tags VARCHAR(500) NULL,
  description TEXT NULL,
  reading_level VARCHAR(40) NULL,
  language VARCHAR(40) NULL DEFAULT 'English',
  total_copies INT UNSIGNED NOT NULL DEFAULT 1,
  available_copies INT UNSIGNED NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_books_isbn (isbn),
  KEY idx_books_title (title),
  KEY idx_books_author (author),
  KEY idx_books_category (category_id),
  KEY idx_books_availability (is_active, available_copies),
  FULLTEXT KEY ft_books_search (title, author),
  FULLTEXT KEY ft_books_discovery (tags, description),
  KEY idx_books_pages (pages),
  CONSTRAINT fk_books_category FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE SET NULL,
  CONSTRAINT fk_books_publisher FOREIGN KEY (publisher_id) REFERENCES publishers (id) ON DELETE SET NULL,
  CONSTRAINT fk_books_shelf FOREIGN KEY (shelf_id) REFERENCES shelves (id) ON DELETE SET NULL,
  CONSTRAINT chk_books_copies CHECK (available_copies <= total_copies)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS book_copies (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  book_id BIGINT UNSIGNED NOT NULL,
  barcode VARCHAR(80) NOT NULL,
  status ENUM('available', 'issued', 'reserved', 'lost', 'damaged') NOT NULL DEFAULT 'available',
  shelf_row VARCHAR(20) NULL,
  shelf_level VARCHAR(20) NULL,
  condition_grade ENUM('new', 'good', 'worn', 'damaged') NOT NULL DEFAULT 'good',
  condition_notes VARCHAR(500) NULL,
  needs_repair BOOLEAN NOT NULL DEFAULT FALSE,
  needs_replacement BOOLEAN NOT NULL DEFAULT FALSE,
  condition_updated_at DATETIME NULL,
  acquired_at DATE NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_copies_barcode (barcode),
  KEY idx_copies_book_status (book_id, status),
  CONSTRAINT fk_copies_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Stock is derived from book_copies.status. These triggers keep
-- books.available_copies correct even if a copy is changed outside the API.
DELIMITER //

DROP TRIGGER IF EXISTS trg_book_copies_after_insert//
CREATE TRIGGER trg_book_copies_after_insert
AFTER INSERT ON book_copies
FOR EACH ROW
BEGIN
  IF NEW.status = 'available' THEN
    UPDATE books
       SET available_copies = LEAST(available_copies + 1, total_copies)
     WHERE id = NEW.book_id;
  END IF;
END//

DROP TRIGGER IF EXISTS trg_book_copies_after_update//
CREATE TRIGGER trg_book_copies_after_update
AFTER UPDATE ON book_copies
FOR EACH ROW
BEGIN
  IF OLD.status = 'available' AND NEW.status <> 'available' THEN
    UPDATE books
       SET available_copies = GREATEST(available_copies - 1, 0)
     WHERE id = NEW.book_id;
  ELSEIF OLD.status <> 'available' AND NEW.status = 'available' THEN
    UPDATE books
       SET available_copies = LEAST(available_copies + 1, total_copies)
     WHERE id = NEW.book_id;
  END IF;
END//

DROP TRIGGER IF EXISTS trg_book_copies_after_delete//
CREATE TRIGGER trg_book_copies_after_delete
AFTER DELETE ON book_copies
FOR EACH ROW
BEGIN
  IF OLD.status = 'available' THEN
    UPDATE books
       SET available_copies = GREATEST(available_copies - 1, 0)
     WHERE id = OLD.book_id;
  END IF;
END//

DROP TRIGGER IF EXISTS trg_books_before_update//
CREATE TRIGGER trg_books_before_update
BEFORE UPDATE ON books
FOR EACH ROW
BEGIN
  IF NEW.total_copies < NEW.available_copies THEN
    SET NEW.available_copies = NEW.total_copies;
  END IF;
END//

DELIMITER ;

-- -------------------------------------------------------------
-- Members
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS members (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  membership_no VARCHAR(50) NOT NULL,
  joined_at DATE NOT NULL DEFAULT (CURRENT_DATE),
  membership_expires_at DATE NULL,
  status ENUM('active', 'deactivated') NOT NULL DEFAULT 'active',
  trust_points INT NOT NULL DEFAULT 0,
  trust_tier ENUM('new', 'trusted', 'gold', 'platinum') NOT NULL DEFAULT 'new',
  max_loans_override INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_members_user (user_id),
  UNIQUE KEY uq_members_membership_no (membership_no),
  CONSTRAINT fk_members_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Circulation
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS loans (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NOT NULL,
  book_id BIGINT UNSIGNED NOT NULL,
  copy_id BIGINT UNSIGNED NOT NULL,
  issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  due_at DATETIME NOT NULL,
  returned_at DATETIME NULL,
  status ENUM('active', 'returned', 'lost') NOT NULL DEFAULT 'active',
  renewals_count INT UNSIGNED NOT NULL DEFAULT 0,
  issued_by_user_id BIGINT UNSIGNED NOT NULL,
  return_condition ENUM('good', 'damaged', 'lost') NULL,
  issue_condition ENUM('new', 'good', 'worn', 'damaged') NULL,
  return_condition_grade ENUM('new', 'good', 'worn', 'damaged') NULL,
  notes VARCHAR(500) NULL,
  group_request_id BIGINT UNSIGNED NULL,
  dropbox_status ENUM('none', 'dropped', 'verified', 'cancelled') NOT NULL DEFAULT 'none',
  dropbox_at DATETIME NULL,
  dropbox_notes VARCHAR(300) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_loans_member_status (member_id, status),
  KEY idx_loans_due_status (due_at, status),
  KEY idx_loans_book_issued (book_id, issued_at),
  KEY idx_loans_copy (copy_id, returned_at),
  KEY idx_loans_dropbox (dropbox_status, dropbox_at),
  KEY idx_loans_group_request (group_request_id),
  CONSTRAINT fk_loans_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE RESTRICT,
  CONSTRAINT fk_loans_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE RESTRICT,
  CONSTRAINT fk_loans_copy FOREIGN KEY (copy_id) REFERENCES book_copies (id) ON DELETE RESTRICT,
  CONSTRAINT fk_loans_issued_by FOREIGN KEY (issued_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT chk_loans_dates CHECK (returned_at IS NULL OR returned_at >= issued_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reservations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  book_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  position INT UNSIGNED NOT NULL DEFAULT 1,
  status ENUM('pending', 'ready', 'fulfilled', 'cancelled', 'expired') NOT NULL DEFAULT 'pending',
  reserved_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  notified_at DATETIME NULL,
  expires_at DATETIME NULL,
  reserved_copy_id BIGINT UNSIGNED NULL,
  fulfilled_loan_id BIGINT UNSIGNED NULL,
  cancelled_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reservation_active (book_id, member_id, status),
  KEY idx_reservations_queue (book_id, status, position),
  KEY idx_reservations_member (member_id, status),
  CONSTRAINT fk_reservations_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE RESTRICT,
  CONSTRAINT fk_reservations_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE RESTRICT,
  CONSTRAINT fk_reservations_copy FOREIGN KEY (reserved_copy_id) REFERENCES book_copies (id) ON DELETE SET NULL,
  CONSTRAINT fk_reservations_loan FOREIGN KEY (fulfilled_loan_id) REFERENCES loans (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Fines
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NOT NULL,
  loan_id BIGINT UNSIGNED NULL,
  reason ENUM('late', 'damage', 'loss', 'other') NOT NULL,
  amount DECIMAL(10, 2) UNSIGNED NOT NULL,
  days_late INT UNSIGNED NULL,
  rate_per_day DECIMAL(10, 2) UNSIGNED NULL,
  status ENUM('unpaid', 'paid', 'waived') NOT NULL DEFAULT 'unpaid',
  issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at DATETIME NULL,
  payment_reference VARCHAR(120) NULL,
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_fine_loan_reason (loan_id, reason),
  KEY idx_fines_member_status (member_id, status),
  KEY idx_fines_status_issued (status, issued_at),
  CONSTRAINT fk_fines_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE RESTRICT,
  CONSTRAINT fk_fines_loan FOREIGN KEY (loan_id) REFERENCES loans (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Audit / recent activity
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NULL,
  action VARCHAR(120) NOT NULL,
  entity_type VARCHAR(80) NULL,
  entity_id BIGINT UNSIGNED NULL,
  details JSON NULL,
  ip VARCHAR(45) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_created (created_at),
  KEY idx_audit_entity (entity_type, entity_id),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Discovery: rule-based mood profiles
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mood_profiles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mood_key VARCHAR(60) NOT NULL,
  label VARCHAR(120) NOT NULL,
  description VARCHAR(300) NULL,
  icon VARCHAR(60) NULL,
  rules_json JSON NOT NULL,
  sort_order INT UNSIGNED NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_mood_key (mood_key),
  KEY idx_mood_active_sort (is_active, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO mood_profiles (mood_key, label, description, icon, rules_json, sort_order) VALUES
  ('motivation', 'I need motivation', 'Uplifting non-fiction, biographies, and practical guides.', 'Sparkles',
    JSON_OBJECT('tags', JSON_ARRAY('motivation', 'self-help', 'biography', 'success'), 'categories', JSON_ARRAY('Self-Help', 'Biography', 'Psychology'), 'max_pages', 500, 'min_pages', 80), 1),
  ('exam_stress', 'Exam stress', 'Calm, focused reads that are short enough for a study break.', 'Brain',
    JSON_OBJECT('tags', JSON_ARRAY('calm', 'focus', 'study', 'mindfulness'), 'categories', JSON_ARRAY('Psychology', 'Self-Help', 'Education'), 'max_pages', 300, 'min_pages', 0), 2),
  ('short_read', 'Short read under 150 pages', 'Quick wins for a lunch break or commute.', 'BookOpen',
    JSON_OBJECT('tags', JSON_ARRAY('short', 'quick', 'fiction'), 'categories', JSON_ARRAY(), 'max_pages', 150, 'min_pages', 0), 3),
  ('adventure', 'Adventure escape', 'Stories that take you somewhere else.', 'Compass',
    JSON_OBJECT('tags', JSON_ARRAY('adventure', 'fantasy', 'travel', 'mystery'), 'categories', JSON_ARRAY('Fiction', 'Adventure', 'Fantasy'), 'max_pages', 800, 'min_pages', 120), 4),
  ('learn_something', 'Learn something new', 'Curiosity-driven titles across science, history, and ideas.', 'Lightbulb',
    JSON_OBJECT('tags', JSON_ARRAY('science', 'history', 'ideas', 'learning'), 'categories', JSON_ARRAY('Science', 'History', 'Education'), 'max_pages', 700, 'min_pages', 100), 5)
ON DUPLICATE KEY UPDATE
  label = VALUES(label),
  description = VALUES(description),
  icon = VALUES(icon),
  rules_json = VALUES(rules_json),
  sort_order = VALUES(sort_order);

-- -------------------------------------------------------------
-- Group borrowing and study circles
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS borrow_groups (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(500) NULL,
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  status ENUM('active', 'dissolved') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_groups_status (status),
  CONSTRAINT fk_groups_creator FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS borrow_group_members (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  group_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  role ENUM('leader', 'member') NOT NULL DEFAULT 'member',
  joined_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_group_member (group_id, user_id),
  KEY idx_group_members_user (user_id),
  CONSTRAINT fk_group_members_group FOREIGN KEY (group_id) REFERENCES borrow_groups (id) ON DELETE CASCADE,
  CONSTRAINT fk_group_members_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS group_borrow_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  group_id BIGINT UNSIGNED NOT NULL,
  book_id BIGINT UNSIGNED NOT NULL,
  requested_by_user_id BIGINT UNSIGNED NOT NULL,
  borrower_member_id BIGINT UNSIGNED NULL,
  loan_id BIGINT UNSIGNED NULL,
  due_at DATETIME NULL,
  status ENUM('pending', 'approved', 'fulfilled', 'declined', 'cancelled') NOT NULL DEFAULT 'pending',
  notes VARCHAR(500) NULL,
  decided_by_user_id BIGINT UNSIGNED NULL,
  decided_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_group_requests_status (status, created_at),
  KEY idx_group_requests_group (group_id),
  CONSTRAINT fk_group_requests_group FOREIGN KEY (group_id) REFERENCES borrow_groups (id) ON DELETE CASCADE,
  CONSTRAINT fk_group_requests_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE RESTRICT,
  CONSTRAINT fk_group_requests_requester FOREIGN KEY (requested_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_group_requests_borrower FOREIGN KEY (borrower_member_id) REFERENCES members (id) ON DELETE SET NULL,
  CONSTRAINT fk_group_requests_loan FOREIGN KEY (loan_id) REFERENCES loans (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(160) NOT NULL,
  body VARCHAR(500) NULL,
  type VARCHAR(60) NOT NULL DEFAULT 'general',
  related_entity_type VARCHAR(60) NULL,
  related_entity_id BIGINT UNSIGNED NULL,
  read_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_notifications_user_read (user_id, read_at, created_at),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Lost / damaged book reports and replacement workflow
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lost_book_reports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  loan_id BIGINT UNSIGNED NULL,
  copy_id BIGINT UNSIGNED NOT NULL,
  book_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  reported_by_user_id BIGINT UNSIGNED NOT NULL,
  reason ENUM('lost', 'damaged') NOT NULL,
  details VARCHAR(1000) NULL,
  status ENUM('reported', 'awaiting_replacement', 'awaiting_payment', 'resolved', 'waived') NOT NULL DEFAULT 'reported',
  resolution ENUM('replace', 'pay_price', 'waive') NULL,
  replacement_cost DECIMAL(10, 2) UNSIGNED NULL,
  fine_id BIGINT UNSIGNED NULL,
  resolved_by_user_id BIGINT UNSIGNED NULL,
  resolved_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_lost_reports_status (status, created_at),
  KEY idx_lost_reports_member (member_id),
  KEY idx_lost_reports_copy (copy_id),
  CONSTRAINT fk_lost_reports_loan FOREIGN KEY (loan_id) REFERENCES loans (id) ON DELETE SET NULL,
  CONSTRAINT fk_lost_reports_copy FOREIGN KEY (copy_id) REFERENCES book_copies (id) ON DELETE RESTRICT,
  CONSTRAINT fk_lost_reports_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE RESTRICT,
  CONSTRAINT fk_lost_reports_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE RESTRICT,
  CONSTRAINT fk_lost_reports_reporter FOREIGN KEY (reported_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_lost_reports_fine FOREIGN KEY (fine_id) REFERENCES fines (id) ON DELETE SET NULL,
  CONSTRAINT fk_lost_reports_resolver FOREIGN KEY (resolved_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Digital library cards
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS digital_cards (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NOT NULL,
  card_uuid CHAR(36) NOT NULL,
  issued_at DATE NOT NULL DEFAULT (CURRENT_DATE),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_card_uuid (card_uuid),
  UNIQUE KEY uq_card_member (member_id),
  CONSTRAINT fk_cards_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Offline sync audit
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sync_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  client_id VARCHAR(120) NOT NULL,
  method VARCHAR(10) NOT NULL,
  path VARCHAR(300) NOT NULL,
  payload JSON NULL,
  occurred_at DATETIME NULL,
  received_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sync_client (user_id, client_id),
  KEY idx_sync_user_received (user_id, received_at),
  CONSTRAINT fk_sync_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Book request box and member upvotes
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS book_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(200) NOT NULL,
  author VARCHAR(190) NULL,
  isbn VARCHAR(32) NULL,
  reason VARCHAR(1000) NULL,
  status ENUM('pending', 'shortlisted', 'approved', 'declined', 'purchased') NOT NULL DEFAULT 'pending',
  decision_notes VARCHAR(500) NULL,
  decided_by_user_id BIGINT UNSIGNED NULL,
  decided_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_requests_status_created (status, created_at),
  KEY idx_requests_member (member_id),
  CONSTRAINT fk_requests_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE RESTRICT,
  CONSTRAINT fk_requests_decider FOREIGN KEY (decided_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS book_request_votes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_request_vote (request_id, member_id),
  KEY idx_votes_member (member_id),
  CONSTRAINT fk_votes_request FOREIGN KEY (request_id) REFERENCES book_requests (id) ON DELETE CASCADE,
  CONSTRAINT fk_votes_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Reading challenges
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reading_challenges (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(160) NOT NULL,
  description VARCHAR(1000) NULL,
  goal_books INT UNSIGNED NOT NULL,
  duration_days INT UNSIGNED NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reward VARCHAR(200) NULL,
  status ENUM('active', 'closed') NOT NULL DEFAULT 'active',
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_challenges_status (status, start_date, end_date),
  CONSTRAINT fk_challenges_creator FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT chk_challenge_dates CHECK (end_date >= start_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS challenge_enrollments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  challenge_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  enrolled_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  progress_books INT UNSIGNED NOT NULL DEFAULT 0,
  last_recalculated_at DATETIME NULL,
  completed_at DATETIME NULL,
  certificate_issued_at DATETIME NULL,
  status ENUM('enrolled', 'completed') NOT NULL DEFAULT 'enrolled',
  PRIMARY KEY (id),
  UNIQUE KEY uq_challenge_enrollment (challenge_id, member_id),
  KEY idx_enrollments_member (member_id, status),
  CONSTRAINT fk_enrollments_challenge FOREIGN KEY (challenge_id) REFERENCES reading_challenges (id) ON DELETE CASCADE,
  CONSTRAINT fk_enrollments_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Notice board, events and RSVPs
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(180) NOT NULL,
  body TEXT NOT NULL,
  type ENUM('announcement', 'new_arrival', 'book_club', 'author_talk', 'other') NOT NULL DEFAULT 'announcement',
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  status ENUM('published', 'archived') NOT NULL DEFAULT 'published',
  published_at DATETIME NULL,
  expires_at DATETIME NULL,
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_notices_status_type (status, type, published_at),
  CONSTRAINT fk_notices_creator FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_rsvps (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  notice_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  status ENUM('going', 'maybe', 'declined') NOT NULL DEFAULT 'going',
  responded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_notice_rsvp (notice_id, member_id),
  KEY idx_rsvps_member (member_id),
  CONSTRAINT fk_rsvps_notice FOREIGN KEY (notice_id) REFERENCES notices (id) ON DELETE CASCADE,
  CONSTRAINT fk_rsvps_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Reading passport summary views
-- -------------------------------------------------------------
CREATE OR REPLACE VIEW v_copy_passport AS
SELECT
  bc.id AS copy_id,
  bc.barcode,
  b.id AS book_id,
  b.title,
  b.author,
  COUNT(DISTINCT l.member_id) AS readers,
  COUNT(l.id) AS total_loans,
  COALESCE(SUM(TIMESTAMPDIFF(DAY, l.issued_at, COALESCE(l.returned_at, NOW()))), 0) AS total_days,
  COALESCE(ROUND(AVG(TIMESTAMPDIFF(DAY, l.issued_at, COALESCE(l.returned_at, NOW()))), 1), 0) AS average_days,
  MAX(l.returned_at) AS last_returned_at
FROM book_copies bc
JOIN books b ON b.id = bc.book_id
LEFT JOIN loans l ON l.copy_id = bc.id AND l.returned_at IS NOT NULL
GROUP BY bc.id, bc.barcode, b.id, b.title, b.author;

CREATE OR REPLACE VIEW v_book_passport AS
SELECT
  b.id AS book_id,
  b.title,
  b.author,
  COUNT(DISTINCT l.member_id) AS readers,
  COUNT(l.id) AS total_loans,
  COALESCE(SUM(TIMESTAMPDIFF(DAY, l.issued_at, COALESCE(l.returned_at, NOW()))), 0) AS total_days,
  COALESCE(ROUND(AVG(TIMESTAMPDIFF(DAY, l.issued_at, COALESCE(l.returned_at, NOW()))), 1), 0) AS average_days
FROM books b
LEFT JOIN loans l ON l.book_id = b.id AND l.returned_at IS NOT NULL
GROUP BY b.id, b.title, b.author;

-- -------------------------------------------------------------
-- Theme and language preferences
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_preferences (
  user_id BIGINT UNSIGNED NOT NULL,
  theme ENUM('light', 'dark') NOT NULL DEFAULT 'light',
  language ENUM('en', 'es') NOT NULL DEFAULT 'en',
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Reading streaks and badges
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reading_streaks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NOT NULL,
  current_weeks INT UNSIGNED NOT NULL DEFAULT 0,
  longest_weeks INT UNSIGNED NOT NULL DEFAULT 0,
  total_active_weeks INT UNSIGNED NOT NULL DEFAULT 0,
  last_active_week DATE NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_streak_member (member_id),
  CONSTRAINT fk_streak_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS badges (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  badge_key VARCHAR(80) NOT NULL,
  label VARCHAR(120) NOT NULL,
  description VARCHAR(300) NULL,
  icon VARCHAR(60) NULL,
  criteria_json JSON NOT NULL,
  sort_order INT UNSIGNED NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_badge_key (badge_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO badges (badge_key, label, description, icon, criteria_json, sort_order) VALUES
  ('first_week', 'First Chapter', 'Borrow or return a book in your first active week.', 'BookOpen', JSON_OBJECT('type', 'active_weeks', 'value', 1), 1),
  ('bookworm', 'Bookworm', 'Stay active for four consecutive weeks.', 'Library', JSON_OBJECT('type', 'streak_weeks', 'value', 4), 2),
  ('always_on_time', 'Always On Time', 'Return five books on time.', 'Clock', JSON_OBJECT('type', 'on_time_returns', 'value', 5), 3),
  ('genre_explorer', 'Genre Explorer', 'Borrow books from three different genres.', 'Compass', JSON_OBJECT('type', 'genres', 'value', 3), 4),
  ('century_club', 'Century Club', 'Read 100 books in your library history.', 'Trophy', JSON_OBJECT('type', 'books_read', 'value', 100), 5)
ON DUPLICATE KEY UPDATE
  label = VALUES(label),
  description = VALUES(description),
  icon = VALUES(icon),
  criteria_json = VALUES(criteria_json),
  sort_order = VALUES(sort_order);

CREATE TABLE IF NOT EXISTS member_badges (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NOT NULL,
  badge_id BIGINT UNSIGNED NOT NULL,
  awarded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_member_badge (member_id, badge_id),
  CONSTRAINT fk_member_badges_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE,
  CONSTRAINT fk_member_badges_badge FOREIGN KEY (badge_id) REFERENCES badges (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Wishlists and availability alerts
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS wishlists (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NOT NULL,
  book_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_wishlist_book (member_id, book_id),
  KEY idx_wishlists_book (book_id),
  CONSTRAINT fk_wishlists_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE,
  CONSTRAINT fk_wishlists_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wishlist_alerts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  wishlist_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  book_id BIGINT UNSIGNED NOT NULL,
  channel ENUM('in_app', 'email') NOT NULL DEFAULT 'in_app',
  status ENUM('sent', 'failed') NOT NULL DEFAULT 'sent',
  sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_wishlist_alerts_member_read (member_id, read_at, sent_at),
  CONSTRAINT fk_wishlist_alerts_wishlist FOREIGN KEY (wishlist_id) REFERENCES wishlists (id) ON DELETE CASCADE,
  CONSTRAINT fk_wishlist_alerts_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE,
  CONSTRAINT fk_wishlist_alerts_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- QR scan audit
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS qr_scans (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  payload VARCHAR(500) NOT NULL,
  resolved_type VARCHAR(40) NULL,
  resolved_id BIGINT UNSIGNED NULL,
  action VARCHAR(40) NULL,
  result ENUM('success', 'invalid', 'failed') NOT NULL DEFAULT 'success',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_qr_scans_user_created (user_id, created_at),
  CONSTRAINT fk_qr_scans_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Book condition log
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS book_conditions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  loan_id BIGINT UNSIGNED NULL,
  copy_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NULL,
  stage ENUM('issue', 'return', 'inspection') NOT NULL,
  condition_grade ENUM('new', 'good', 'worn', 'damaged') NOT NULL,
  notes VARCHAR(500) NULL,
  recorded_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_conditions_copy_created (copy_id, created_at),
  KEY idx_conditions_stage (stage, created_at),
  CONSTRAINT fk_conditions_loan FOREIGN KEY (loan_id) REFERENCES loans (id) ON DELETE SET NULL,
  CONSTRAINT fk_conditions_copy FOREIGN KEY (copy_id) REFERENCES book_copies (id) ON DELETE CASCADE,
  CONSTRAINT fk_conditions_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE SET NULL,
  CONSTRAINT fk_conditions_user FOREIGN KEY (recorded_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Fine forgiveness credits and waiver requests
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fine_waiver_credits (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NOT NULL,
  source ENUM('early_return', 'donation', 'manual') NOT NULL,
  amount DECIMAL(10, 2) UNSIGNED NOT NULL,
  reason VARCHAR(300) NULL,
  related_id BIGINT UNSIGNED NULL,
  created_by_user_id BIGINT UNSIGNED NULL,
  used_at DATETIME NULL,
  used_by_request_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_waiver_credits_member (member_id, created_at),
  CONSTRAINT fk_waiver_credits_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE,
  CONSTRAINT fk_waiver_credits_user FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS fine_waiver_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NOT NULL,
  fine_id BIGINT UNSIGNED NULL,
  credit_id BIGINT UNSIGNED NULL,
  amount DECIMAL(10, 2) UNSIGNED NOT NULL,
  reason VARCHAR(500) NOT NULL,
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  decision_notes VARCHAR(500) NULL,
  decided_by_user_id BIGINT UNSIGNED NULL,
  decided_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_waiver_requests_status (status, created_at),
  KEY idx_waiver_requests_member (member_id),
  CONSTRAINT fk_waiver_requests_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE,
  CONSTRAINT fk_waiver_requests_fine FOREIGN KEY (fine_id) REFERENCES fines (id) ON DELETE SET NULL,
  CONSTRAINT fk_waiver_requests_credit FOREIGN KEY (credit_id) REFERENCES fine_waiver_credits (id) ON DELETE SET NULL,
  CONSTRAINT fk_waiver_requests_decider FOREIGN KEY (decided_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Community reviews, ratings, swaps and donations
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS book_reviews (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  book_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  loan_id BIGINT UNSIGNED NULL,
  rating TINYINT UNSIGNED NOT NULL,
  title VARCHAR(160) NULL,
  body VARCHAR(2000) NOT NULL,
  status ENUM('published', 'hidden') NOT NULL DEFAULT 'published',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_book_review (book_id, member_id),
  KEY idx_reviews_book_status (book_id, status, rating),
  CONSTRAINT chk_review_rating CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT fk_reviews_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE CASCADE,
  CONSTRAINT fk_reviews_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE,
  CONSTRAINT fk_reviews_loan FOREIGN KEY (loan_id) REFERENCES loans (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS community_books (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(200) NOT NULL,
  author VARCHAR(190) NOT NULL,
  isbn VARCHAR(32) NULL,
  condition_grade ENUM('new', 'good', 'worn', 'damaged') NOT NULL DEFAULT 'good',
  listing_type ENUM('donation', 'swap') NOT NULL,
  description VARCHAR(1000) NULL,
  status ENUM('pending', 'approved', 'declined', 'added_to_catalog') NOT NULL DEFAULT 'pending',
  catalog_book_id BIGINT UNSIGNED NULL,
  decision_notes VARCHAR(500) NULL,
  decided_by_user_id BIGINT UNSIGNED NULL,
  decided_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_community_books_status (status, created_at),
  KEY idx_community_books_member (member_id),
  CONSTRAINT fk_community_books_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE,
  CONSTRAINT fk_community_books_book FOREIGN KEY (catalog_book_id) REFERENCES books (id) ON DELETE SET NULL,
  CONSTRAINT fk_community_books_user FOREIGN KEY (decided_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Reading lists and course packs
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reading_lists (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(180) NOT NULL,
  description VARCHAR(1000) NULL,
  list_type ENUM('reading_list', 'course_pack') NOT NULL DEFAULT 'reading_list',
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_reading_lists_status (status, created_at),
  CONSTRAINT fk_reading_lists_user FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reading_list_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  list_id BIGINT UNSIGNED NOT NULL,
  book_id BIGINT UNSIGNED NOT NULL,
  sort_order INT UNSIGNED NOT NULL DEFAULT 0,
  is_required BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reading_list_item (list_id, book_id),
  KEY idx_reading_list_items_order (list_id, sort_order),
  CONSTRAINT fk_reading_list_items_list FOREIGN KEY (list_id) REFERENCES reading_lists (id) ON DELETE CASCADE,
  CONSTRAINT fk_reading_list_items_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reading_list_reservations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  list_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  status ENUM('active', 'cancelled') NOT NULL DEFAULT 'active',
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reading_list_reservation (list_id, member_id),
  CONSTRAINT fk_reading_list_reservations_list FOREIGN KEY (list_id) REFERENCES reading_lists (id) ON DELETE CASCADE,
  CONSTRAINT fk_reading_list_reservations_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Smart due-date reminders
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS due_reminders (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  loan_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  offset_days TINYINT UNSIGNED NOT NULL,
  scheduled_for DATETIME NOT NULL,
  sent_at DATETIME NULL,
  status ENUM('pending', 'sent', 'skipped') NOT NULL DEFAULT 'pending',
  channel ENUM('in_app', 'email') NOT NULL DEFAULT 'in_app',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_due_reminder (loan_id, offset_days),
  KEY idx_due_reminders_status_scheduled (status, scheduled_for),
  CONSTRAINT fk_due_reminders_loan FOREIGN KEY (loan_id) REFERENCES loans (id) ON DELETE CASCADE,
  CONSTRAINT fk_due_reminders_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Reading report export log
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reading_report_exports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NOT NULL,
  report_year SMALLINT UNSIGNED NOT NULL,
  format ENUM('pdf', 'print') NOT NULL DEFAULT 'pdf',
  generated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_report_exports_member_year (member_id, report_year),
  CONSTRAINT fk_report_exports_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Silent study room booking
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS study_rooms (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(500) NULL,
  opening_time TIME NULL,
  closing_time TIME NULL,
  status ENUM('active', 'closed') NOT NULL DEFAULT 'active',
  PRIMARY KEY (id),
  UNIQUE KEY uq_study_rooms_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS study_seats (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  room_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(30) NOT NULL,
  status ENUM('available', 'maintenance') NOT NULL DEFAULT 'available',
  PRIMARY KEY (id),
  UNIQUE KEY uq_study_seat_code (room_id, code),
  CONSTRAINT fk_study_seats_room FOREIGN KEY (room_id) REFERENCES study_rooms (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS study_bookings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  seat_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  start_at DATETIME NOT NULL,
  end_at DATETIME NOT NULL,
  status ENUM('booked', 'checked_in', 'released', 'expired', 'cancelled') NOT NULL DEFAULT 'booked',
  checked_in_at DATETIME NULL,
  released_at DATETIME NULL,
  notes VARCHAR(300) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_study_bookings_seat_time (seat_id, start_at, end_at, status),
  KEY idx_study_bookings_member (member_id, status),
  CONSTRAINT chk_study_booking_times CHECK (end_at > start_at),
  CONSTRAINT fk_study_bookings_seat FOREIGN KEY (seat_id) REFERENCES study_seats (id) ON DELETE RESTRICT,
  CONSTRAINT fk_study_bookings_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- Popularity heatmap snapshots
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS heatmap_snapshots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  snapshot_key VARCHAR(80) NOT NULL,
  category_id BIGINT UNSIGNED NULL,
  book_id BIGINT UNSIGNED NULL,
  loans_30d INT UNSIGNED NOT NULL DEFAULT 0,
  reservations_active INT UNSIGNED NOT NULL DEFAULT 0,
  wishlists INT UNSIGNED NOT NULL DEFAULT 0,
  demand_score INT UNSIGNED NOT NULL DEFAULT 0,
  suggested_extra_copies TINYINT UNSIGNED NOT NULL DEFAULT 0,
  captured_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_heatmap_snapshot (snapshot_key, category_id, book_id),
  KEY idx_heatmap_captured (captured_at),
  CONSTRAINT fk_heatmap_category FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE CASCADE,
  CONSTRAINT fk_heatmap_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO study_rooms (name, description, opening_time, closing_time) VALUES
  ('Silent Room A', 'Individual silent study desks.', '08:00:00', '21:00:00'),
  ('Silent Room B', 'Quiet room for focused work.', '08:00:00', '21:00:00')
ON DUPLICATE KEY UPDATE
  description = VALUES(description),
  opening_time = VALUES(opening_time),
  closing_time = VALUES(closing_time);

INSERT INTO study_seats (room_id, code)
SELECT r.id, CONCAT('A', LPAD(n, 2, '0'))
FROM study_rooms r
CROSS JOIN (SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6) nums
WHERE r.name = 'Silent Room A'
  AND NOT EXISTS (SELECT 1 FROM study_seats s WHERE s.room_id = r.id AND s.code = CONCAT('A', LPAD(n, 2, '0')));

INSERT INTO study_seats (room_id, code)
SELECT r.id, CONCAT('B', LPAD(n, 2, '0'))
FROM study_rooms r
CROSS JOIN (SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6) nums
WHERE r.name = 'Silent Room B'
  AND NOT EXISTS (SELECT 1 FROM study_seats s WHERE s.room_id = r.id AND s.code = CONCAT('B', LPAD(n, 2, '0')));
