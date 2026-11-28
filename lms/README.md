# Learnwell LMS

A separate, server-rendered learning management system. The existing Library Management System remains in the parent project.

## Included workflow

- Separate student, teacher, and administrator views with role checks on every protected route.
- Courses, teacher assignment, and student enrollment.
- Assignment drafts and publication, deadlines, marks, and private reference files.
- Student file submissions, submission status, teacher grading, and feedback.
- In-app notifications persisted with the related action.
- Secure password hashing, signed HTTP-only sessions, upload limits, and private file download routes.

This is a local MVP. Live push notifications, managed cloud storage, email delivery, and PostgreSQL production operations need external services and deployment configuration. Notifications are persisted and shown on page refresh.

## Setup (Windows PowerShell)

From the workspace root, install the root project dependencies if needed, then:

```powershell
 $env:PYTHONPATH = (Get-Location).Path
 .\.venv\Scripts\python.exe -m lms.setup_admin
 .\.venv\Scripts\uvicorn.exe lms.app.main:app --reload
```

The first command prompts for an administrator name, email, and password. Open <http://127.0.0.1:8000>.

The LMS uses its own `lms/lms.db` database and `lms/private_uploads/` folder. Production startup requires an explicit `LMS_SECRET_KEY` of at least 32 characters and sets the session cookie Secure flag when `NODE_ENV=production`. The app currently creates SQLite tables at import and has no versioned migration or hosting/backup configuration; treat it as a local MVP and do not expose it directly to the internet.
