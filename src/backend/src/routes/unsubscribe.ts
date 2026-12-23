import { Hono, type Context } from 'hono';
import type { AppEnv } from '../lib/types';
import { unsubscribe } from '../services/outreach';

// Public: whoever holds the link received the email.
export const unsubscribeRoutes = new Hono<AppEnv>();

const page = (c: Context<AppEnv>, status: 200 | 404, title: string, body: string) =>
  c.html(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${title}</title>` +
      `<body style="font:16px/1.5 system-ui;max-width:28rem;margin:15vh auto;padding:0 1rem"><h1 style="font-size:1.4rem">${title}</h1>${body}</body></html>`,
    status,
  );

// Opening the link changes nothing: mail scanners open every link they see.
unsubscribeRoutes.get('/:id', (c) =>
  page(c, 200, 'Stop these messages?', '<p>We will not contact you again.</p><form method="post"><button style="font:inherit;padding:.5rem 1rem">Unsubscribe</button></form>'),
);

// Also the target of the mail app's own one-click unsubscribe button.
unsubscribeRoutes.post('/:id', async (c) =>
  (await unsubscribe(c.env, c.req.param('id')))
    ? page(c, 200, 'You are unsubscribed', '<p>We will not contact you again.</p>')
    : page(c, 404, 'This link does not work', '<p>Reply to the email instead and ask us to stop.</p>'),
);
