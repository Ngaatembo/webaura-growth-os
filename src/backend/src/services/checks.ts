import type { Row, TenantStore } from '../lib/d1';
import type { Operation } from './operations';
import { E164, insideServiceWindow, whatsappTemplate, type Template } from './whatsapp';

// Deterministic checks on an outgoing WhatsApp message. No model is involved, and
// no person can overrule a failure. They run at verification and again right
// before sending, because consent, phone numbers and other sends can change.

export interface Check {
  name: string;
  passed: boolean;
  detail?: string;
}

export interface CheckResult {
  passed: boolean;
  checks: Check[];
  contact: Row | null;
  template: Template | null;
}

export const MAX_MESSAGE_LENGTH = 900;
const COOL_DOWN_MS = 3 * 24 * 60 * 60_000;
const PLACEHOLDER = /\[[^\]]*\]|\{[^}]*\}|<[^>]*>|\b(?:TBD|TODO|XXX+|lorem ipsum)\b/i;
const LINK = /(?:https?:\/\/|www\.)[^\s]+|\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b(?:\/[^\s]*)?/gi;
const NUMBER = /\d(?:[\d.,]*\d)?/g;

const numbersIn = (text: string) => (text.match(NUMBER) ?? []).map((value) => value.replace(/,/g, '').replace(/\.0+$/, ''));
const linksIn = (text: string) => (text.match(LINK) ?? []).map((value) => value.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[.,;:!?)/]+$/, ''));

// Every number and link in the message must come from the supplied facts.
export function ungrounded(text: string, facts: Row): string[] {
  const source = collectText(facts).join('\n');
  const numbers = new Set(numbersIn(source));
  const links = new Set(linksIn(source));
  const textWithoutLinks = text.replace(LINK, ' ');
  return [...linksIn(text).filter((link) => !links.has(link)), ...numbersIn(textWithoutLinks).filter((value) => !numbers.has(value))];
}

function collectText(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (typeof value === 'object') return Object.values(value).flatMap(collectText);
  return [String(value)];
}

export async function runChecks(store: TenantStore, operation: Operation, stage: 'verify' | 'execute'): Promise<CheckResult> {
  const checks: Check[] = [];
  const check = (name: string, passed: boolean, detail?: string) => checks.push(passed ? { name, passed } : { name, passed, detail });

  const { to, first_name: firstName, text } = operation.payload;
  const isText = typeof text === 'string' && text.trim().length > 0;
  check('required_fields', isText && typeof to === 'string' && typeof firstName === 'string' && firstName.length > 0, 'Recipient, first name and message are required');
  const message = isText ? (text as string) : '';
  check('length', message.length <= MAX_MESSAGE_LENGTH, `Message is ${message.length} characters; the limit is ${MAX_MESSAGE_LENGTH}`);
  check('no_placeholders', !PLACEHOLDER.test(message), 'The message contains a placeholder');
  const unknown = ungrounded(message, operation.facts);
  check('facts_supported', unknown.length === 0, `Not found in the supplied facts: ${unknown.join(', ')}`);

  const contact = operation.contact_id ? await store.get('contacts', operation.contact_id) : null;
  check('contact_exists', contact !== null, 'The contact no longer exists');
  check('phone_valid', typeof to === 'string' && E164.test(to) && contact?.phone === to, "The recipient is not the contact's current phone number in international format");
  check('consent', Boolean(contact?.whatsapp_opt_in_at), 'The contact has not opted in to WhatsApp');
  // The same person can exist twice as a contact; an opt-out applies to the number.
  const optedOut = typeof to === 'string' ? await store.count('contacts', { phone: to, do_not_contact_at: { op: 'not null' } }) : 0;
  check('not_opted_out', optedOut === 0, 'This number asked not to be contacted');

  let template: Template | null = null;
  if (contact) {
    const others = { contact_id: contact.id, type: operation.type, id: { op: '!=' as const, value: operation.id } };
    const pending = await store.count('operations', { ...others, status: { op: 'in', value: stage === 'verify' ? ['VERIFIED', 'APPROVED'] : ['APPROVED'] } });
    check('no_duplicate_pending', pending === 0, 'Another message to this contact is already waiting');

    const open = await insideServiceWindow(store, contact.id);
    const recent = await store.count('operations', {
      ...others,
      provider_ref: { op: 'not null' },
      status: { op: 'in', value: ['EXECUTED', 'CONFIRMED', 'NEEDS_REVIEW'] },
      updated_at: { op: '>=', value: new Date(Date.now() - COOL_DOWN_MS).toISOString() },
    });
    check('not_messaged_recently', open || recent === 0, 'This contact was messaged in the last 3 days and has not replied');

    if (!open) {
      template = await whatsappTemplate(store);
      check('template_configured', template !== null, 'Outside the 24-hour window WhatsApp requires an approved template, and none is configured');
      check('template_format', !/[\n\t]| {4,}/.test(message), 'Template messages cannot contain line breaks, tabs or long runs of spaces');
    }
  }
  return { passed: checks.every((item) => item.passed), checks, contact, template };
}
