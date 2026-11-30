import type { Firestore, Transaction } from "firebase-admin/firestore";

export interface AdminActor {
  uid: string;
  email: string;
}

export async function recordAdminAudit(input: {
  db: Firestore;
  actor: AdminActor;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  metadata?: Record<string, unknown>;
  now: Date;
  transaction?: Transaction;
}): Promise<string> {
  const ref = input.db.collection("adminAudit").doc();
  const entry = {
    id: ref.id,
    actorUid: input.actor.uid,
    actorEmail: input.actor.email,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    summary: input.summary,
    ...(input.metadata ? { metadata: input.metadata } : {}),
    createdAt: input.now.toISOString()
  };
  if (input.transaction) input.transaction.create(ref, entry);
  else await ref.create(entry);
  return ref.id;
}
