-- =============================================================
-- Advanced modules: self-service kiosk, smart inventory audit,
-- and digital resource library.
--
-- This migration only adds new tables. Existing circulation and
-- catalogue tables are left untouched.
-- =============================================================

-- -------------------------------------------------------------
-- 4. Self-service borrowing kiosk
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kiosk_terminals (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  terminal_code VARCHAR(80) NOT NULL,
  label VARCHAR(120) NOT NULL,
  location VARCHAR(160) NULL,
  status ENUM('active', 'maintenance', 'disabled') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_kiosk_terminal_code (terminal_code),
  KEY idx_kiosk_terminal_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS kiosk_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  terminal_id BIGINT UNSIGNED NOT NULL,
  operator_user_id BIGINT UNSIGNED NOT NULL,
  status ENUM('open', 'closed') NOT NULL DEFAULT 'open',
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ended_at DATETIME NULL,
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_kiosk_session_terminal (terminal_id, status),
  KEY idx_kiosk_session_operator (operator_user_id, started_at),
  CONSTRAINT fk_kiosk_session_terminal FOREIGN KEY (terminal_id) REFERENCES kiosk_terminals (id) ON DELETE RESTRICT,
  CONSTRAINT fk_kiosk_session_operator FOREIGN KEY (operator_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS kiosk_transactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  terminal_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NULL,
  transaction_type ENUM('issue', 'return') NOT NULL,
  member_id BIGINT UNSIGNED NULL,
  copy_id BIGINT UNSIGNED NULL,
  loan_id BIGINT UNSIGNED NULL,
  performed_by_user_id BIGINT UNSIGNED NOT NULL,
  status ENUM('success', 'failure') NOT NULL,
  reason VARCHAR(500) NULL,
  payload JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_kiosk_tx_created (created_at),
  KEY idx_kiosk_tx_session (session_id),
  KEY idx_kiosk_tx_member (member_id, created_at),
  KEY idx_kiosk_tx_terminal_status (terminal_id, status),
  CONSTRAINT fk_kiosk_tx_terminal FOREIGN KEY (terminal_id) REFERENCES kiosk_terminals (id) ON DELETE RESTRICT,
  CONSTRAINT fk_kiosk_tx_session FOREIGN KEY (session_id) REFERENCES kiosk_sessions (id) ON DELETE SET NULL,
  CONSTRAINT fk_kiosk_tx_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE SET NULL,
  CONSTRAINT fk_kiosk_tx_copy FOREIGN KEY (copy_id) REFERENCES book_copies (id) ON DELETE SET NULL,
  CONSTRAINT fk_kiosk_tx_loan FOREIGN KEY (loan_id) REFERENCES loans (id) ON DELETE SET NULL,
  CONSTRAINT fk_kiosk_tx_actor FOREIGN KEY (performed_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS kiosk_errors (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  transaction_id BIGINT UNSIGNED NULL,
  terminal_id BIGINT UNSIGNED NULL,
  session_id BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NULL,
  error_code VARCHAR(80) NOT NULL,
  message VARCHAR(500) NOT NULL,
  payload JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_kiosk_error_created (created_at),
  KEY idx_kiosk_error_code (error_code),
  KEY idx_kiosk_error_tx (transaction_id),
  CONSTRAINT fk_kiosk_error_tx FOREIGN KEY (transaction_id) REFERENCES kiosk_transactions (id) ON DELETE CASCADE,
  CONSTRAINT fk_kiosk_error_terminal FOREIGN KEY (terminal_id) REFERENCES kiosk_terminals (id) ON DELETE SET NULL,
  CONSTRAINT fk_kiosk_error_session FOREIGN KEY (session_id) REFERENCES kiosk_sessions (id) ON DELETE SET NULL,
  CONSTRAINT fk_kiosk_error_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- 5. Smart inventory audit
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inventory_audits (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(180) NOT NULL,
  shelf_id BIGINT UNSIGNED NULL,
  status ENUM('draft', 'in_progress', 'analyzed', 'verified', 'closed') NOT NULL DEFAULT 'draft',
  notes VARCHAR(1000) NULL,
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  started_at DATETIME NULL,
  analyzed_at DATETIME NULL,
  verified_by_user_id BIGINT UNSIGNED NULL,
  verified_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_inv_audit_status (status, created_at),
  KEY idx_inv_audit_shelf (shelf_id),
  CONSTRAINT fk_inv_audit_shelf FOREIGN KEY (shelf_id) REFERENCES shelves (id) ON DELETE SET NULL,
  CONSTRAINT fk_inv_audit_creator FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_inv_audit_verifier FOREIGN KEY (verified_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_scan_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  audit_id BIGINT UNSIGNED NOT NULL,
  barcode VARCHAR(80) NOT NULL,
  shelf_id BIGINT UNSIGNED NULL,
  category_id BIGINT UNSIGNED NULL,
  rfid_tag VARCHAR(120) NULL,
  raw_payload VARCHAR(500) NULL,
  scanned_by_user_id BIGINT UNSIGNED NULL,
  scanned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_inv_scan_audit_barcode (audit_id, barcode),
  KEY idx_inv_scan_scanned_at (scanned_at),
  CONSTRAINT fk_inv_scan_audit FOREIGN KEY (audit_id) REFERENCES inventory_audits (id) ON DELETE CASCADE,
  CONSTRAINT fk_inv_scan_shelf FOREIGN KEY (shelf_id) REFERENCES shelves (id) ON DELETE SET NULL,
  CONSTRAINT fk_inv_scan_category FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE SET NULL,
  CONSTRAINT fk_inv_scan_user FOREIGN KEY (scanned_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_findings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  audit_id BIGINT UNSIGNED NOT NULL,
  scan_line_id BIGINT UNSIGNED NULL,
  copy_id BIGINT UNSIGNED NULL,
  finding_key VARCHAR(255) NOT NULL,
  finding_type ENUM('missing', 'misplaced', 'duplicate', 'wrong_category', 'unrecognized') NOT NULL,
  severity ENUM('info', 'warning', 'critical') NOT NULL DEFAULT 'warning',
  expected JSON NULL,
  observed JSON NULL,
  details VARCHAR(500) NULL,
  status ENUM('open', 'confirmed', 'dismissed', 'resolved') NOT NULL DEFAULT 'open',
  verified_by_user_id BIGINT UNSIGNED NULL,
  verified_at DATETIME NULL,
  verification_notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_inv_finding_key (audit_id, finding_key),
  KEY idx_inv_finding_type (finding_type, status),
  KEY idx_inv_finding_copy (copy_id),
  CONSTRAINT fk_inv_finding_audit FOREIGN KEY (audit_id) REFERENCES inventory_audits (id) ON DELETE CASCADE,
  CONSTRAINT fk_inv_finding_scan FOREIGN KEY (scan_line_id) REFERENCES inventory_scan_lines (id) ON DELETE SET NULL,
  CONSTRAINT fk_inv_finding_copy FOREIGN KEY (copy_id) REFERENCES book_copies (id) ON DELETE SET NULL,
  CONSTRAINT fk_inv_finding_verifier FOREIGN KEY (verified_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- 6. Digital resource library
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS digital_resources (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(255) NOT NULL,
  resource_type ENUM('ebook', 'journal', 'research_paper', 'document') NOT NULL DEFAULT 'document',
  author VARCHAR(190) NULL,
  description TEXT NULL,
  language VARCHAR(40) NULL DEFAULT 'English',
  identifier VARCHAR(190) NULL,
  category_id BIGINT UNSIGNED NULL,
  publisher VARCHAR(190) NULL,
  published_year SMALLINT UNSIGNED NULL,
  cover_image_url VARCHAR(500) NULL,
  -- Vendor/catalogue reference only. This table deliberately has no file path
  -- or binary payload column: licensed content lives in an external store.
  external_reference VARCHAR(255) NULL,
  metadata JSON NULL,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_dr_resource_type_status (resource_type, status),
  KEY idx_dr_resource_title (title),
  KEY idx_dr_resource_identifier (identifier),
  CONSTRAINT fk_dr_resource_category FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE SET NULL,
  CONSTRAINT fk_dr_resource_creator FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS digital_licenses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  resource_id BIGINT UNSIGNED NOT NULL,
  license_type ENUM('subscription', 'perpetual', 'institutional') NOT NULL DEFAULT 'subscription',
  starts_at DATE NULL,
  expires_at DATE NULL,
  allowed_tiers JSON NULL,
  max_concurrent INT UNSIGNED NOT NULL DEFAULT 1,
  requires_viewer BOOLEAN NOT NULL DEFAULT TRUE,
  terms_url VARCHAR(500) NULL,
  notes VARCHAR(500) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dr_license_resource (resource_id),
  KEY idx_dr_license_expiry (expires_at),
  CONSTRAINT fk_dr_license_resource FOREIGN KEY (resource_id) REFERENCES digital_resources (id) ON DELETE CASCADE,
  CONSTRAINT fk_dr_license_user FOREIGN KEY (updated_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS digital_access_grants (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  resource_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NULL,
  target_role VARCHAR(40) NULL,
  status ENUM('active', 'revoked') NOT NULL DEFAULT 'active',
  expires_at DATETIME NULL,
  granted_by_user_id BIGINT UNSIGNED NOT NULL,
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_dr_grant_resource_status (resource_id, status),
  KEY idx_dr_grant_member (member_id, status),
  KEY idx_dr_grant_user (user_id, status),
  CONSTRAINT fk_dr_grant_resource FOREIGN KEY (resource_id) REFERENCES digital_resources (id) ON DELETE CASCADE,
  CONSTRAINT fk_dr_grant_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE,
  CONSTRAINT fk_dr_grant_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_dr_grant_granter FOREIGN KEY (granted_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS digital_viewer_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  resource_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  grant_id BIGINT UNSIGNED NULL,
  session_token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  closed_at DATETIME NULL,
  ip VARCHAR(45) NULL,
  user_agent VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dr_viewer_token (session_token_hash),
  KEY idx_dr_viewer_resource_active (resource_id, closed_at, expires_at),
  KEY idx_dr_viewer_user (user_id, created_at),
  CONSTRAINT fk_dr_viewer_resource FOREIGN KEY (resource_id) REFERENCES digital_resources (id) ON DELETE CASCADE,
  CONSTRAINT fk_dr_viewer_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_dr_viewer_grant FOREIGN KEY (grant_id) REFERENCES digital_access_grants (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
