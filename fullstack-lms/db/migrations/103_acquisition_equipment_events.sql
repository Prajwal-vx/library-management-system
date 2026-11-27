-- Advanced operations: book acquisition, educational equipment lending,
-- and library events/workshops. All tables are new; no existing module is altered.

-- -----------------------------------------------------------------------------
-- 7. Book acquisition workflow
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS suppliers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(160) NOT NULL,
  contact_name VARCHAR(120) NULL,
  email VARCHAR(190) NULL,
  phone VARCHAR(30) NULL,
  address VARCHAR(500) NULL,
  payment_terms VARCHAR(120) NULL,
  notes TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_suppliers_name (name),
  KEY idx_suppliers_active (is_active, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS acquisition_budgets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  fiscal_year VARCHAR(20) NOT NULL,
  scope_name VARCHAR(120) NOT NULL DEFAULT 'general',
  allocated_amount DECIMAL(12, 2) UNSIGNED NOT NULL,
  spent_amount DECIMAL(12, 2) UNSIGNED NOT NULL DEFAULT 0.00,
  committed_amount DECIMAL(12, 2) UNSIGNED NOT NULL DEFAULT 0.00,
  notes VARCHAR(500) NULL,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_acq_budget_scope (fiscal_year, scope_name),
  KEY idx_acq_budget_year (fiscal_year),
  CONSTRAINT fk_acq_budget_creator FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS acquisition_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  -- Optional link to the existing book_requests table; suggestions are not duplicated there.
  request_id BIGINT UNSIGNED NULL,
  suggested_by_user_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NULL,
  title VARCHAR(255) NOT NULL,
  author VARCHAR(190) NULL,
  isbn VARCHAR(32) NULL,
  publisher VARCHAR(190) NULL,
  reason VARCHAR(1000) NULL,
  estimated_price DECIMAL(10, 2) UNSIGNED NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 1,
  budget_id BIGINT UNSIGNED NULL,
  status ENUM('pending', 'shortlisted', 'approved', 'rejected', 'ordered', 'received', 'cancelled')
    NOT NULL DEFAULT 'pending',
  review_notes VARCHAR(500) NULL,
  reviewed_by_user_id BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  approved_by_user_id BIGINT UNSIGNED NULL,
  approved_at DATETIME NULL,
  catalog_book_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_acq_request_source (request_id),
  KEY idx_acq_request_status (status, created_at),
  KEY idx_acq_request_suggester (suggested_by_user_id),
  KEY idx_acq_request_isbn (isbn),
  CONSTRAINT chk_acq_request_quantity CHECK (quantity >= 1),
  CONSTRAINT fk_acq_request_source FOREIGN KEY (request_id) REFERENCES book_requests (id) ON DELETE SET NULL,
  CONSTRAINT fk_acq_request_suggester FOREIGN KEY (suggested_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_acq_request_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE SET NULL,
  CONSTRAINT fk_acq_request_budget FOREIGN KEY (budget_id) REFERENCES acquisition_budgets (id) ON DELETE SET NULL,
  CONSTRAINT fk_acq_request_reviewer FOREIGN KEY (reviewed_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_acq_request_approver FOREIGN KEY (approved_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_acq_request_catalog FOREIGN KEY (catalog_book_id) REFERENCES books (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS purchase_orders (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  po_number VARCHAR(40) NOT NULL,
  supplier_id BIGINT UNSIGNED NOT NULL,
  budget_id BIGINT UNSIGNED NULL,
  acquisition_request_id BIGINT UNSIGNED NULL,
  status ENUM('draft', 'sent', 'partially_received', 'received', 'cancelled') NOT NULL DEFAULT 'draft',
  ordered_at DATETIME NULL,
  expected_at DATE NULL,
  total_amount DECIMAL(12, 2) UNSIGNED NOT NULL DEFAULT 0.00,
  notes VARCHAR(500) NULL,
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_po_number (po_number),
  KEY idx_po_status (status, created_at),
  KEY idx_po_supplier (supplier_id),
  KEY idx_po_budget (budget_id),
  KEY idx_po_request (acquisition_request_id),
  CONSTRAINT fk_po_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (id) ON DELETE RESTRICT,
  CONSTRAINT fk_po_budget FOREIGN KEY (budget_id) REFERENCES acquisition_budgets (id) ON DELETE SET NULL,
  CONSTRAINT fk_po_request FOREIGN KEY (acquisition_request_id) REFERENCES acquisition_requests (id) ON DELETE SET NULL,
  CONSTRAINT fk_po_creator FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS purchase_order_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  purchase_order_id BIGINT UNSIGNED NOT NULL,
  acquisition_request_id BIGINT UNSIGNED NULL,
  title VARCHAR(255) NOT NULL,
  author VARCHAR(190) NULL,
  isbn VARCHAR(32) NULL,
  quantity INT UNSIGNED NOT NULL,
  unit_price DECIMAL(10, 2) UNSIGNED NULL,
  received_quantity INT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_po_item_order (purchase_order_id),
  KEY idx_po_item_isbn (isbn),
  CONSTRAINT chk_po_item_quantity CHECK (quantity >= 1),
  CONSTRAINT chk_po_item_received CHECK (received_quantity <= quantity),
  CONSTRAINT fk_po_item_order FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders (id) ON DELETE CASCADE,
  CONSTRAINT fk_po_item_request FOREIGN KEY (acquisition_request_id) REFERENCES acquisition_requests (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS receiving_records (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  purchase_order_id BIGINT UNSIGNED NOT NULL,
  purchase_order_item_id BIGINT UNSIGNED NULL,
  received_by_user_id BIGINT UNSIGNED NOT NULL,
  received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  quantity INT UNSIGNED NOT NULL,
  condition_grade ENUM('new', 'good', 'worn', 'damaged') NOT NULL DEFAULT 'new',
  barcodes TEXT NULL,
  notes VARCHAR(500) NULL,
  catalog_book_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_receiving_order (purchase_order_id),
  KEY idx_receiving_item (purchase_order_item_id),
  KEY idx_receiving_catalog (catalog_book_id),
  CONSTRAINT chk_receiving_quantity CHECK (quantity >= 1),
  CONSTRAINT fk_receiving_order FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders (id) ON DELETE RESTRICT,
  CONSTRAINT fk_receiving_item FOREIGN KEY (purchase_order_item_id) REFERENCES purchase_order_items (id) ON DELETE SET NULL,
  CONSTRAINT fk_receiving_receiver FOREIGN KEY (received_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_receiving_catalog FOREIGN KEY (catalog_book_id) REFERENCES books (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 8. Educational equipment lending
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS equipment_categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(500) NULL,
  icon VARCHAR(60) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_equipment_category_name (name),
  KEY idx_equipment_category_active (is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS equipment_assets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  asset_tag VARCHAR(80) NOT NULL,
  category_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(160) NOT NULL,
  model VARCHAR(120) NULL,
  serial_number VARCHAR(120) NULL,
  condition_grade ENUM('new', 'good', 'worn', 'damaged') NOT NULL DEFAULT 'good',
  status ENUM('available', 'issued', 'maintenance', 'retired', 'lost') NOT NULL DEFAULT 'available',
  location VARCHAR(160) NULL,
  notes VARCHAR(500) NULL,
  acquired_at DATE NULL,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_equipment_asset_tag (asset_tag),
  KEY idx_equipment_asset_category (category_id, status),
  KEY idx_equipment_asset_status (status),
  CONSTRAINT fk_equipment_asset_category FOREIGN KEY (category_id) REFERENCES equipment_categories (id) ON DELETE RESTRICT,
  CONSTRAINT fk_equipment_asset_creator FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS equipment_loans (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  asset_id BIGINT UNSIGNED NOT NULL,
  borrower_user_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NULL,
  issued_by_user_id BIGINT UNSIGNED NOT NULL,
  issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  due_at DATETIME NOT NULL,
  returned_at DATETIME NULL,
  status ENUM('active', 'returned', 'overdue', 'lost', 'cancelled') NOT NULL DEFAULT 'active',
  issue_condition ENUM('new', 'good', 'worn', 'damaged') NULL,
  return_condition ENUM('new', 'good', 'worn', 'damaged') NULL,
  days_late INT UNSIGNED NOT NULL DEFAULT 0,
  estimated_fee DECIMAL(10, 2) UNSIGNED NOT NULL DEFAULT 0.00,
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_equipment_loan_asset (asset_id, status),
  KEY idx_equipment_loan_borrower (borrower_user_id, status),
  KEY idx_equipment_loan_due (due_at, status),
  KEY idx_equipment_loan_member (member_id),
  CONSTRAINT chk_equipment_loan_dates CHECK (returned_at IS NULL OR returned_at >= issued_at),
  CONSTRAINT fk_equipment_loan_asset FOREIGN KEY (asset_id) REFERENCES equipment_assets (id) ON DELETE RESTRICT,
  CONSTRAINT fk_equipment_loan_borrower FOREIGN KEY (borrower_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_equipment_loan_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE SET NULL,
  CONSTRAINT fk_equipment_loan_issuer FOREIGN KEY (issued_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 9. Events and workshops
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(180) NOT NULL,
  description TEXT NULL,
  type ENUM('library_event', 'academic_workshop') NOT NULL DEFAULT 'library_event',
  location VARCHAR(180) NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  registration_deadline DATETIME NULL,
  capacity INT UNSIGNED NOT NULL DEFAULT 0,
  waitlist_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  status ENUM('draft', 'published', 'cancelled', 'completed') NOT NULL DEFAULT 'published',
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_events_status_start (status, starts_at),
  KEY idx_events_type (type, starts_at),
  KEY idx_events_creator (created_by_user_id),
  CONSTRAINT chk_events_dates CHECK (ends_at >= starts_at),
  CONSTRAINT chk_events_capacity CHECK (capacity >= 0),
  CONSTRAINT fk_events_creator FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_registrations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  event_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NULL,
  status ENUM('registered', 'waitlisted', 'attended', 'cancelled', 'no_show') NOT NULL DEFAULT 'registered',
  registered_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  attended_at DATETIME NULL,
  notes VARCHAR(300) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_event_registration (event_id, user_id),
  KEY idx_event_reg_status (event_id, status),
  KEY idx_event_reg_user (user_id, status),
  KEY idx_event_reg_member (member_id),
  CONSTRAINT fk_event_reg_event FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE CASCADE,
  CONSTRAINT fk_event_reg_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_event_reg_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_announcements (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  event_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(180) NOT NULL,
  body TEXT NOT NULL,
  published_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_event_announcement_event (event_id, published_at),
  CONSTRAINT fk_event_announcement_event FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE CASCADE,
  CONSTRAINT fk_event_announcement_creator FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Module defaults; existing settings are left untouched.
INSERT INTO settings (setting_key, setting_value, description) VALUES
  ('acquisition_budget_required', '0', 'Require an approved budget before acquisition approval'),
  ('equipment_due_soon_hours', '24', 'Hours before a due date that an equipment loan is due soon'),
  ('equipment_loan_period_days', '7', 'Default loan period for educational equipment'),
  ('equipment_grace_hours', '2', 'Grace period after an equipment due date before it is overdue'),
  ('event_waitlist_enabled', '1', 'Allow waitlisting when an event reaches capacity')
ON DUPLICATE KEY UPDATE
  description = VALUES(description);
