import type { Actor } from '../lib/audit';
import { canonicalJson, sha256Hex } from '../lib/crypto';
import { dbErrorIncludes, now, type Row, type TenantStore, type Where } from '../lib/d1';
import { AppError } from '../lib/http';

// One external action, from draft to provider confirmation. The database enforces
// the state machine; this module makes the legal moves convenient.

export type OperationStatus =
  | 'DRAFT' | 'CHECKING' | 'VERIFIED' | 'APPROVED' | 'EXECUTED' | 'CONFIRMED'
  | 'REJECTED' | 'NEEDS_REVIEW' | 'FAILED';

export interface Operation extends Row {
  id: string;
  type: string;
  status: OperationStatus;
  payload: Row;
  payload_hash: string;
  facts: Row;
}

export interface NewOperation {
  type: string;
  payload: Row;
  facts: Row;
  prospect_id: string | null;
  contact_id: string | null;
  run_id: string | null;
  requested_by: string | null;
  creator_family: string | null;
  idempotency_key: string;
}

export const hashPayload = (payload: Row) => sha256Hex(canonicalJson(payload));

export async function newOperationStatement(store: TenantStore, id: string, data: NewOperation, actor: Actor): Promise<D1PreparedStatement> {
  return store.insertStatement(
    'operations',
    { ...data, status: 'DRAFT', payload_hash: await hashPayload(data.payload), last_actor_type: actor.type, last_actor_id: actor.id, last_reason: 'Created' },
    id,
  );
}

const actorFields = (actor: Actor, reason: string | null) => ({ last_actor_type: actor.type, last_actor_id: actor.id, last_reason: reason });

export function transitionStatement(store: TenantStore, operation: Operation, to: OperationStatus, actor: Actor, reason: string | null, patch: Row = {}, expect: Where = {}): D1PreparedStatement {
  return store.updateStatement(
    'operations',
    operation.id,
    { ...patch, status: to, ...actorFields(actor, reason) },
    // Compare-and-swap: lose cleanly if anything moved or was edited meanwhile.
    { status: operation.status, payload_hash: operation.payload_hash, ...expect },
  );
}

export async function transition(...args: Parameters<typeof transitionStatement>): Promise<boolean> {
  return (await transitionStatement(...args).run()).meta.changes > 0;
}

export async function getOperation(store: TenantStore, id: string): Promise<Operation> {
  const operation = await store.get<Operation>('operations', id);
  if (!operation) throw new AppError(404, 'Operation not found');
  return operation;
}

async function move(...args: Parameters<typeof transitionStatement>): Promise<Operation> {
  const [store, operation] = args;
  try {
    if (!(await transition(...args))) throw new AppError(409, 'The operation changed. Reload and try again.', 'CONFLICT');
  } catch (error) {
    if (dbErrorIncludes(error, 'ILLEGAL_TRANSITION')) {
      throw new AppError(409, `Not possible while the operation is ${operation.status}`, 'ILLEGAL_TRANSITION');
    }
    throw error;
  }
  return getOperation(store, operation.id);
}

export interface Approver {
  id: string;
  // Owners and admins may approve their own requests; others need a second person.
  mayApproveOwn: boolean;
}

// `payloadHash` is the version the person was looking at when they pressed approve.
export async function approve(store: TenantStore, id: string, approver: Approver, payloadHash: string): Promise<Operation> {
  const operation = await getOperation(store, id);
  if (operation.payload_hash !== payloadHash) throw new AppError(409, 'The content changed since you opened it. Review it again.', 'CONFLICT');
  if (operation.requested_by === approver.id && !approver.mayApproveOwn) {
    throw new AppError(403, 'Someone else must approve an action you requested', 'SELF_APPROVAL');
  }
  return move(store, operation, 'APPROVED', { type: 'user', id: approver.id }, null, {
    approved_by: approver.id,
    approved_at: now(),
    approved_payload_hash: operation.payload_hash,
    claimed_at: null,
    error: null,
  });
}

export async function reject(store: TenantStore, id: string, userId: string, reason: string | null): Promise<Operation> {
  const operation = await getOperation(store, id);
  // Once claimed the message may already be on its way; rejecting would hide that.
  if (operation.status === 'APPROVED' && operation.claimed_at) throw new AppError(409, 'Already being sent', 'CONFLICT');
  return move(store, operation, 'REJECTED', { type: 'user', id: userId }, reason, {}, operation.status === 'APPROVED' ? { claimed_at: null } : {});
}

// Any edit, or a request to check again, restarts verification from scratch.
export async function backToDraft(store: TenantStore, id: string, userId: string, payload: Row | null, reason: string): Promise<Operation> {
  const operation = await getOperation(store, id);
  assertNotSent(operation);
  const next = payload ?? operation.payload;
  const hash = await hashPayload(next);
  return move(store, operation, 'DRAFT', { type: 'user', id: userId }, reason, {
    // Whoever changes the text or the recipient is now its author, for the second-person rule.
    ...(hash !== operation.payload_hash ? { requested_by: userId } : {}),
    payload: next,
    payload_hash: hash,
    verification: null,
    checks_passed: 0,
    approved_by: null,
    approved_at: null,
    approved_payload_hash: null,
    claimed_at: null,
    error: null,
  });
}

// A person may overrule the model reviewer, never the deterministic checks.
export async function resolveReview(store: TenantStore, id: string, userId: string, note: string): Promise<Operation> {
  const operation = await getOperation(store, id);
  assertNotSent(operation);
  if (operation.status !== 'NEEDS_REVIEW') throw new AppError(409, `Not possible while the operation is ${operation.status}`, 'ILLEGAL_TRANSITION');
  if (!operation.checks_passed) throw new AppError(409, 'Required checks failed. Fix the content or the contact, then check again.', 'CHECKS_FAILED');
  return move(store, operation, 'VERIFIED', { type: 'user', id: userId }, note);
}

function assertNotSent(operation: Operation): void {
  if (operation.provider_ref) throw new AppError(409, 'The provider already accepted this action. Create a new one instead.', 'ALREADY_SENT');
}
