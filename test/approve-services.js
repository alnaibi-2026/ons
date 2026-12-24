// Tests that are not about reviewing services approve what a provider saves straight away,
// as an administrator would, so they can go on to book it.
export function approveWaitingServices(app) {
  const waiting = app.db.prepare(`SELECT id FROM provider_services s WHERE review_status='pending'
    OR EXISTS (SELECT 1 FROM provider_service_edits e WHERE e.service_id=s.id)`).all();
  for (const { id } of waiting) app.serviceReview.decide({ serviceId: id, approve: true, actorId: null });
}
