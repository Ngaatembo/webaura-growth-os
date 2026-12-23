import { canonicalJson } from '../lib/crypto';
import type { Row, TenantStore } from '../lib/d1';
import { emailSender, validEmail } from './email';
import type { Operation } from './operations';
import { E164, insideServiceWindow, whatsappTemplate, type Template } from './whatsapp';

// Deterministic checks on an outgoing message. No model is involved, and
// no person can overrule a failure. They run at verification and again right
// before sending, because consent, addresses and other sends can change.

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

export const WHATSAPP_MESSAGE = 'whatsapp.send_message';
export const EMAIL_MESSAGE = 'email.send_message';

const MAX_LENGTH = { [WHATSAPP_MESSAGE]: 900, [EMAIL_MESSAGE]: 3000 };
const MAX_SUBJECT_LENGTH = 120;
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

// The same person can exist twice as a contact, and be reached in two ways. Saying
// stop once covers every contact that shares the number or the address.
export async function hasOptedOut(store: TenantStore, contact: Row): Promise<boolean> {
  if (contact.do_not_contact_at) return true;
  for (const key of ['phone', 'email']) {
    if (contact[key] && (await store.count('contacts', { [key]: contact[key], do_not_contact_at: { op: 'not null' } }))) return true;
  }
  return false;
}

export async function runChecks(store: TenantStore, operation: Operation, stage: 'verify' | 'execute'): Promise<CheckResult> {
  const checks: Check[] = [];
  const check = (name: string, passed: boolean, detail?: string) => checks.push(passed ? { name, passed } : { name, passed, detail });

  const { to, first_name: firstName, subject, text } = operation.payload;
  const isEmail = operation.type === EMAIL_MESSAGE;
  const isText = typeof text === 'string' && text.trim().length > 0;
  check('required_fields', isText && typeof to === 'string' && typeof firstName === 'string' && firstName.length > 0, 'Recipient, first name and message are required');
  const message = isText ? (text as string) : '';
  const limit = MAX_LENGTH[isEmail ? EMAIL_MESSAGE : WHATSAPP_MESSAGE];
  if (isEmail) {
    const valid = typeof subject === 'string' && subject.trim().length > 0 && subject.length <= MAX_SUBJECT_LENGTH && !/\p{Cc}/u.test(subject);
    check('subject', valid, `The email needs a one-line subject of at most ${MAX_SUBJECT_LENGTH} characters`);
  }
  const written = isEmail ? `${subject}\n${message}` : message;
  check('length', message.length <= limit, `Message is ${message.length} characters; the limit is ${limit}`);
  check('no_placeholders', !PLACEHOLDER.test(written), 'The message contains a placeholder');
  const unknown = ungrounded(written, operation.facts);
  check('facts_supported', unknown.length === 0, `Not found in the supplied facts: ${unknown.join(', ')}`);

  const contact = operation.contact_id ? await store.get('contacts', operation.contact_id) : null;
  check('contact_exists', contact !== null, 'The contact no longer exists');
  if (isEmail) {
    check('email_valid', validEmail(to) && contact?.email === to, "The recipient is not the contact's current email address");
    check('consent', Boolean(contact?.email_opt_in_at), 'The contact has not agreed to email');
    // The person approved a message from this sender, not from whoever is set up now.
    const sender = await emailSender(store);
    check('sender_configured', sender !== null && canonicalJson(sender) === canonicalJson(operation.payload.sender), 'The sender details are missing or have changed. Check them under Integrations, then check again');
  } else {
    check('phone_valid', typeof to === 'string' && E164.test(to) && contact?.phone === to, "The recipient is not the contact's current phone number in international format");
    check('consent', Boolean(contact?.whatsapp_opt_in_at), 'The contact has not opted in to WhatsApp');
  }
  check('not_opted_out', contact !== null && !(await hasOptedOut(store, contact)), 'This person asked not to be contacted');

  let template: Template | null = null;
  if (contact) {
    // Both channels count: two messages are two messages, however they arrive.
    const others = { contact_id: contact.id, id: { op: '!=' as const, value: operation.id } };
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

    if (!open && !isEmail) {
      template = await whatsappTemplate(store);
      check('template_configured', template !== null, 'Outside the 24-hour window WhatsApp requires an approved template, and none is configured');
      check('template_format', !/[\n\t]| {4,}/.test(message), 'Template messages cannot contain line breaks, tabs or long runs of spaces');
    }
  }
  return { passed: checks.every((item) => item.passed), checks, contact, template };
}
