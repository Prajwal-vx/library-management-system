// Allow-lists for participant data returned to non-staff callers. New columns
// added to the underlying queries are deliberately not exposed by default.

export function redactEventRegistration(row) {
  if (!row) return row;
  const { id, event_id, user_id, status, registered_at, attended_at, created_at, updated_at } = row;
  return { id, event_id, user_id, status, registered_at, attended_at, created_at, updated_at };
}

export function redactGroupMember(row) {
  if (!row) return row;
  const { id, group_id, user_id, role, joined_at, name } = row;
  return { id, group_id, user_id, role, joined_at, name };
}

export function redactGroupRequest(row) {
  if (!row) return row;
  const {
    id, group_id, book_id, due_at, status, requested_by_user_id,
    group_name, book_title, book_author, requester_name, created_at, updated_at
  } = row;
  return {
    id, group_id, book_id, due_at, status, requested_by_user_id,
    group_name, book_title, book_author, requester_name, created_at, updated_at
  };
}
