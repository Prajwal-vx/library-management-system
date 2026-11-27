import { forbidden } from '../utils/errors.js';

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return next(forbidden());
  }
  return next();
};

export const requireStaff = requireRole('admin', 'librarian');
export const requireAdmin = requireRole('admin');
export const requireMember = requireRole('member');

// Advanced academic roles. Staff retain every permission; faculty can curate
// course/research data but cannot perform circulation or catalogue maintenance.
// Faculty capabilities are also granted to staff so admin/librarian retain full access.
export const requireAcademic = requireRole('admin', 'librarian', 'faculty');
export const requireFaculty = requireAcademic;
// Learner workspaces are also available to staff, who retain full access.
export const requireMemberOrFaculty = requireRole('admin', 'librarian', 'faculty', 'member');
export const requireStaffOrFaculty = requireRole('admin', 'librarian', 'faculty');

export const isStaffRole = (role) => ['admin', 'librarian'].includes(role);
export const isAcademicRole = (role) => ['admin', 'librarian', 'faculty'].includes(role);
