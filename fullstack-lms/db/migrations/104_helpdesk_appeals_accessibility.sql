-- Helpdesk, formal renewal/fine appeals, and accessible reading environment.
-- Advanced expansion module 104. All new tables use BIGINT UNSIGNED ids to match
-- the base schema and keep an auditable history of decisions and assignments.

CREATE TABLE IF NOT EXISTS helpdesk_tickets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  category VARCHAR(40) NOT NULL DEFAULT 'other',
  subject VARCHAR(180) NOT NULL,
  body TEXT NOT NULL,
  priority ENUM('low', 'normal', 'high', 'urgent') NOT NULL DEFAULT 'normal',
  status ENUM('open', 'assigned', 'resolved', 'closed') NOT NULL DEFAULT 'open',
  assigned_to_user_id BIGINT UNSIGNED NULL,
  first_response_at DATETIME NULL,
  resolved_at DATETIME NULL,
  closed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_helpdesk_ticket_status_created (status, created_at),
  KEY idx_helpdesk_ticket_user_created (user_id, created_at),
  KEY idx_helpdesk_ticket_assignee (assigned_to_user_id, status),
  KEY idx_helpdesk_ticket_category_priority (category, priority),
  CONSTRAINT fk_helpdesk_ticket_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE SET NULL,
  CONSTRAINT fk_helpdesk_ticket_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_helpdesk_ticket_assignee FOREIGN KEY (assigned_to_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS helpdesk_comments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ticket_id BIGINT UNSIGNED NOT NULL,
  author_user_id BIGINT UNSIGNED NOT NULL,
  body TEXT NOT NULL,
  is_staff BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_helpdesk_comment_ticket (ticket_id, created_at),
  KEY idx_helpdesk_comment_author (author_user_id, created_at),
  CONSTRAINT fk_helpdesk_comment_ticket FOREIGN KEY (ticket_id) REFERENCES helpdesk_tickets (id) ON DELETE CASCADE,
  CONSTRAINT fk_helpdesk_comment_author FOREIGN KEY (author_user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS helpdesk_assignments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ticket_id BIGINT UNSIGNED NOT NULL,
  assigned_to_user_id BIGINT UNSIGNED NOT NULL,
  assigned_by_user_id BIGINT UNSIGNED NOT NULL,
  note VARCHAR(300) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_helpdesk_assignment_ticket (ticket_id, created_at),
  KEY idx_helpdesk_assignment_assignee (assigned_to_user_id, created_at),
  CONSTRAINT fk_helpdesk_assignment_ticket FOREIGN KEY (ticket_id) REFERENCES helpdesk_tickets (id) ON DELETE CASCADE,
  CONSTRAINT fk_helpdesk_assignment_assignee FOREIGN KEY (assigned_to_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_helpdesk_assignment_assigner FOREIGN KEY (assigned_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS renewal_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NOT NULL,
  loan_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(500) NULL,
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  policy_outcome VARCHAR(60) NOT NULL,
  policy_details JSON NULL,
  decision_notes VARCHAR(500) NULL,
  decided_by_user_id BIGINT UNSIGNED NULL,
  decided_at DATETIME NULL,
  executed_at DATETIME NULL,
  execution_notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_renewal_request_member_created (member_id, created_at),
  KEY idx_renewal_request_status (status, created_at),
  KEY idx_renewal_request_loan (loan_id, created_at),
  CONSTRAINT fk_renewal_request_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE,
  CONSTRAINT fk_renewal_request_loan FOREIGN KEY (loan_id) REFERENCES loans (id) ON DELETE CASCADE,
  CONSTRAINT fk_renewal_request_decider FOREIGN KEY (decided_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS fine_appeals (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_id BIGINT UNSIGNED NOT NULL,
  fine_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(500) NOT NULL,
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  policy_outcome VARCHAR(60) NOT NULL,
  policy_details JSON NULL,
  decision_notes VARCHAR(500) NULL,
  relief ENUM('uphold', 'reduce', 'dismiss') NULL,
  adjusted_amount DECIMAL(10, 2) UNSIGNED NULL,
  decided_by_user_id BIGINT UNSIGNED NULL,
  decided_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_fine_appeal_member_created (member_id, created_at),
  KEY idx_fine_appeal_status (status, created_at),
  KEY idx_fine_appeal_fine (fine_id, created_at),
  CONSTRAINT fk_fine_appeal_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE,
  CONSTRAINT fk_fine_appeal_fine FOREIGN KEY (fine_id) REFERENCES fines (id) ON DELETE CASCADE,
  CONSTRAINT fk_fine_appeal_decider FOREIGN KEY (decided_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS accessibility_preferences (
  user_id BIGINT UNSIGNED NOT NULL,
  font_scale SMALLINT UNSIGNED NOT NULL DEFAULT 100,
  contrast ENUM('normal', 'high') NOT NULL DEFAULT 'normal',
  reading_mode ENUM('standard', 'dyslexia_friendly', 'sepia') NOT NULL DEFAULT 'standard',
  tts_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  tts_rate DECIMAL(3, 2) UNSIGNED NOT NULL DEFAULT 1.00,
  keyboard_shortcuts BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_accessibility_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS accessible_formats (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  book_id BIGINT UNSIGNED NULL,
  title VARCHAR(200) NOT NULL,
  format ENUM('html', 'epub', 'pdf_tagged', 'large_print', 'braille', 'audio', 'docx') NOT NULL,
  support_status ENUM('available', 'in_progress', 'not_supported') NOT NULL DEFAULT 'available',
  language VARCHAR(40) NOT NULL DEFAULT 'en',
  source_url VARCHAR(500) NULL,
  legal_basis VARCHAR(190) NULL,
  notes VARCHAR(500) NULL,
  metadata JSON NULL,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_accessible_format_book (book_id, support_status),
  KEY idx_accessible_format_status_format (support_status, format),
  CONSTRAINT fk_accessible_format_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE CASCADE,
  CONSTRAINT fk_accessible_format_creator FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO settings (setting_key, setting_value, description) VALUES
  ('renewal_overdue_limit_days', '0', 'Maximum overdue days still eligible for a renewal appeal'),
  ('fine_appeal_max_per_member', '2', 'Maximum decided fine disputes allowed per member'),
  ('fine_appeal_first_time_cap_pct', '50', 'Maximum percentage reduction for a first-time dispute'),
  ('fine_appeal_calculation_tolerance', '0.01', 'Allowed rounding difference when checking a late fine')
ON DUPLICATE KEY UPDATE
  setting_value = VALUES(setting_value),
  description = VALUES(description);
