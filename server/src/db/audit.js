/**
 * Append a row to the immutable attendance_events table using the active
 * transaction client so domain writes and audit writes commit or roll back together.
 */
export async function insertAuditEvent(
  client,
  {
    agencyId,
    entityType,
    entityId,
    eventType,
    oldState,
    newState,
    actorType,
    actorId,
    reason = '',
    requestId = null,
    metadata = null,
  }
) {
  const { rows } = await client.query(
    `INSERT INTO attendance_events (
       agency_id, entity_type, entity_id, event_type,
       old_state, new_state, actor_type, actor_id,
       reason, request_id, metadata_json
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id, entity_type, entity_id, event_type, old_state, new_state, actor_type, actor_id, reason, occurred_at`,
    [
      agencyId,
      entityType,
      entityId,
      eventType,
      oldState,
      newState,
      actorType,
      actorId,
      reason,
      requestId,
      metadata ? JSON.stringify(metadata) : null,
    ]
  );
  return rows[0];
}
