-- Advanced expansion: course reading lists, research workspace, interlibrary sharing.
-- Extends the existing reading_lists feature instead of introducing a second list table.

CREATE TABLE IF NOT EXISTS academic_programs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(180) NOT NULL,
  degree_type ENUM('certificate', 'diploma', 'bachelor', 'master', 'doctorate', 'other') NOT NULL DEFAULT 'bachelor',
  department VARCHAR(180) NULL,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_academic_programs_code (code),
  KEY idx_academic_programs_status (status, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS courses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  program_id BIGINT UNSIGNED NULL,
  code VARCHAR(40) NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT NULL,
  semester VARCHAR(40) NOT NULL,
  credits TINYINT UNSIGNED NOT NULL DEFAULT 3,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_courses_code (code),
  KEY idx_courses_program (program_id),
  KEY idx_courses_semester (semester, status),
  KEY idx_courses_title (title),
  CONSTRAINT fk_courses_program FOREIGN KEY (program_id) REFERENCES academic_programs (id) ON DELETE SET NULL,
  CONSTRAINT fk_courses_creator FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Course context is attached to the existing reading lists / items tables.
ALTER TABLE reading_lists
  ADD COLUMN program_id BIGINT UNSIGNED NULL AFTER status,
  ADD COLUMN course_id BIGINT UNSIGNED NULL AFTER program_id,
  ADD COLUMN semester VARCHAR(40) NULL AFTER course_id,
  ADD COLUMN chapter VARCHAR(120) NULL AFTER semester,
  ADD COLUMN list_kind ENUM('required', 'recommended') NOT NULL DEFAULT 'recommended' AFTER chapter,
  ADD KEY idx_reading_lists_program (program_id),
  ADD KEY idx_reading_lists_course (course_id),
  ADD KEY idx_reading_lists_semester (semester),
  ADD KEY idx_reading_lists_kind (list_kind),
  ADD CONSTRAINT fk_reading_lists_program FOREIGN KEY (program_id) REFERENCES academic_programs (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_reading_lists_course FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS course_enrollments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NULL,
  enrollment_role ENUM('student', 'faculty', 'auditor') NOT NULL DEFAULT 'student',
  status ENUM('active', 'completed', 'dropped') NOT NULL DEFAULT 'active',
  enrolled_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_course_enrollment (course_id, user_id),
  KEY idx_course_enrollments_user (user_id, status),
  KEY idx_course_enrollments_member (member_id),
  CONSTRAINT fk_course_enrollments_course FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE CASCADE,
  CONSTRAINT fk_course_enrollments_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_course_enrollments_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS course_reading_assignments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id BIGINT UNSIGNED NOT NULL,
  list_id BIGINT UNSIGNED NOT NULL,
  assigned_by_user_id BIGINT UNSIGNED NOT NULL,
  status ENUM('active', 'removed') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_course_reading_assignment (course_id, list_id),
  KEY idx_course_reading_assignments_list (list_id),
  CONSTRAINT fk_course_reading_assignments_course FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE CASCADE,
  CONSTRAINT fk_course_reading_assignments_list FOREIGN KEY (list_id) REFERENCES reading_lists (id) ON DELETE CASCADE,
  CONSTRAINT fk_course_reading_assignments_user FOREIGN KEY (assigned_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reading_progress (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NULL,
  list_id BIGINT UNSIGNED NOT NULL,
  book_id BIGINT UNSIGNED NOT NULL,
  status ENUM('not_started', 'in_progress', 'completed') NOT NULL DEFAULT 'not_started',
  progress_note VARCHAR(500) NULL,
  completed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reading_progress (user_id, list_id, book_id),
  KEY idx_reading_progress_member (member_id, status),
  KEY idx_reading_progress_list (list_id, status),
  CONSTRAINT fk_reading_progress_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_reading_progress_member FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE SET NULL,
  CONSTRAINT fk_reading_progress_list FOREIGN KEY (list_id) REFERENCES reading_lists (id) ON DELETE CASCADE,
  CONSTRAINT fk_reading_progress_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS research_projects (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT NULL,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_research_projects_user (user_id, status),
  CONSTRAINT fk_research_projects_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS research_sources (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  owner_user_id BIGINT UNSIGNED NOT NULL,
  book_id BIGINT UNSIGNED NULL,
  source_type ENUM('book', 'article', 'web', 'other') NOT NULL DEFAULT 'book',
  title VARCHAR(255) NULL,
  authors VARCHAR(500) NULL,
  publication_year SMALLINT UNSIGNED NULL,
  publisher VARCHAR(190) NULL,
  journal VARCHAR(255) NULL,
  volume VARCHAR(40) NULL,
  issue VARCHAR(40) NULL,
  pages VARCHAR(80) NULL,
  doi VARCHAR(190) NULL,
  url VARCHAR(500) NULL,
  accessed_at DATE NULL,
  metadata_source VARCHAR(255) NULL,
  metadata_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_fields JSON NULL,
  verified_by_user_id BIGINT UNSIGNED NULL,
  verified_at DATETIME NULL,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_research_sources_project (project_id, status),
  KEY idx_research_sources_owner (owner_user_id),
  KEY idx_research_sources_verified (metadata_verified),
  KEY idx_research_sources_book (book_id),
  CONSTRAINT fk_research_sources_project FOREIGN KEY (project_id) REFERENCES research_projects (id) ON DELETE CASCADE,
  CONSTRAINT fk_research_sources_owner FOREIGN KEY (owner_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_research_sources_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE SET NULL,
  CONSTRAINT fk_research_sources_verifier FOREIGN KEY (verified_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS research_notes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  source_id BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(200) NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_research_notes_project (project_id, created_at),
  KEY idx_research_notes_source (source_id),
  KEY idx_research_notes_user (user_id),
  CONSTRAINT fk_research_notes_project FOREIGN KEY (project_id) REFERENCES research_projects (id) ON DELETE CASCADE,
  CONSTRAINT fk_research_notes_source FOREIGN KEY (source_id) REFERENCES research_sources (id) ON DELETE SET NULL,
  CONSTRAINT fk_research_notes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS research_bookmarks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  source_id BIGINT UNSIGNED NULL,
  book_id BIGINT UNSIGNED NULL,
  title VARCHAR(200) NULL,
  url VARCHAR(500) NULL,
  metadata_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_research_bookmark_source (user_id, source_id),
  UNIQUE KEY uq_research_bookmark_book (user_id, book_id),
  KEY idx_research_bookmarks_user (user_id, created_at),
  CONSTRAINT fk_research_bookmarks_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_research_bookmarks_source FOREIGN KEY (source_id) REFERENCES research_sources (id) ON DELETE CASCADE,
  CONSTRAINT fk_research_bookmarks_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS institutions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(180) NOT NULL,
  type ENUM('school', 'college', 'university', 'public', 'other') NOT NULL DEFAULT 'other',
  country VARCHAR(80) NULL,
  status ENUM('active', 'suspended') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_institutions_code (code),
  KEY idx_institutions_status (status, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS library_branches (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  institution_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(180) NOT NULL,
  address VARCHAR(300) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_library_branches_code (institution_id, code),
  KEY idx_library_branches_institution (institution_id, is_active),
  CONSTRAINT fk_library_branches_institution FOREIGN KEY (institution_id) REFERENCES institutions (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS consortium_memberships (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  institution_id BIGINT UNSIGNED NOT NULL,
  consortium_name VARCHAR(180) NOT NULL,
  membership_role ENUM('member', 'owner') NOT NULL DEFAULT 'member',
  primary_contact_user_id BIGINT UNSIGNED NULL,
  status ENUM('active', 'suspended', 'expired') NOT NULL DEFAULT 'active',
  joined_at DATE NOT NULL DEFAULT (CURRENT_DATE),
  expires_at DATE NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_consortium_membership (institution_id, consortium_name),
  KEY idx_consortium_memberships_contact (primary_contact_user_id, status),
  KEY idx_consortium_memberships_consortium (consortium_name, status),
  CONSTRAINT fk_consortium_memberships_institution FOREIGN KEY (institution_id) REFERENCES institutions (id) ON DELETE CASCADE,
  CONSTRAINT fk_consortium_memberships_contact FOREIGN KEY (primary_contact_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lending_policies (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  institution_id BIGINT UNSIGNED NOT NULL,
  consortium_name VARCHAR(180) NULL,
  allowed_institution_id BIGINT UNSIGNED NULL,
  max_loan_days INT UNSIGNED NOT NULL DEFAULT 14,
  max_items INT UNSIGNED NOT NULL DEFAULT 5,
  allows_transfers BOOLEAN NOT NULL DEFAULT TRUE,
  requires_verification BOOLEAN NOT NULL DEFAULT TRUE,
  status ENUM('active', 'disabled') NOT NULL DEFAULT 'active',
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_lending_policies_institution (institution_id, status),
  KEY idx_lending_policies_allowed (allowed_institution_id),
  KEY idx_lending_policies_consortium (consortium_name, status),
  CONSTRAINT chk_lending_policies_limits CHECK (max_loan_days > 0 AND max_items > 0),
  CONSTRAINT fk_lending_policies_institution FOREIGN KEY (institution_id) REFERENCES institutions (id) ON DELETE CASCADE,
  CONSTRAINT fk_lending_policies_allowed FOREIGN KEY (allowed_institution_id) REFERENCES institutions (id) ON DELETE CASCADE,
  CONSTRAINT fk_lending_policies_creator FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS resource_sharing_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  book_id BIGINT UNSIGNED NOT NULL,
  owning_branch_id BIGINT UNSIGNED NOT NULL,
  requesting_branch_id BIGINT UNSIGNED NOT NULL,
  requesting_institution_id BIGINT UNSIGNED NOT NULL,
  requested_by_user_id BIGINT UNSIGNED NOT NULL,
  loan_period_days INT UNSIGNED NOT NULL,
  status ENUM('pending', 'approved', 'rejected', 'in_transit', 'received', 'returned', 'cancelled') NOT NULL DEFAULT 'pending',
  due_at DATETIME NULL,
  decision_by_user_id BIGINT UNSIGNED NULL,
  decision_at DATETIME NULL,
  decision_notes VARCHAR(500) NULL,
  returned_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sharing_requests_status (status, created_at),
  KEY idx_sharing_requests_owner_branch (owning_branch_id, status),
  KEY idx_sharing_requests_requesting_branch (requesting_branch_id, status),
  KEY idx_sharing_requests_book (book_id),
  KEY idx_sharing_requests_requester (requested_by_user_id),
  CONSTRAINT fk_sharing_requests_book FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE RESTRICT,
  CONSTRAINT fk_sharing_requests_owner_branch FOREIGN KEY (owning_branch_id) REFERENCES library_branches (id) ON DELETE RESTRICT,
  CONSTRAINT fk_sharing_requests_requesting_branch FOREIGN KEY (requesting_branch_id) REFERENCES library_branches (id) ON DELETE RESTRICT,
  CONSTRAINT fk_sharing_requests_institution FOREIGN KEY (requesting_institution_id) REFERENCES institutions (id) ON DELETE RESTRICT,
  CONSTRAINT fk_sharing_requests_requester FOREIGN KEY (requested_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_sharing_requests_decider FOREIGN KEY (decision_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS resource_transfers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id BIGINT UNSIGNED NOT NULL,
  from_branch_id BIGINT UNSIGNED NOT NULL,
  to_branch_id BIGINT UNSIGNED NOT NULL,
  tracking_code VARCHAR(120) NULL,
  status ENUM('in_transit', 'received', 'returned', 'cancelled') NOT NULL DEFAULT 'in_transit',
  sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  received_at DATETIME NULL,
  returned_at DATETIME NULL,
  handled_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_resource_transfers_request (request_id),
  KEY idx_resource_transfers_status (status, sent_at),
  CONSTRAINT fk_resource_transfers_request FOREIGN KEY (request_id) REFERENCES resource_sharing_requests (id) ON DELETE CASCADE,
  CONSTRAINT fk_resource_transfers_from FOREIGN KEY (from_branch_id) REFERENCES library_branches (id) ON DELETE RESTRICT,
  CONSTRAINT fk_resource_transfers_to FOREIGN KEY (to_branch_id) REFERENCES library_branches (id) ON DELETE RESTRICT,
  CONSTRAINT fk_resource_transfers_handler FOREIGN KEY (handled_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
