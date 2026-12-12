import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import {
  handleInboundVerificationEmail,
  onRequest,
  runScheduledChatCleanup,
  type InboundEmailMessage,
  type PagesEnv,
} from './functions/[[path]]';

const app = new Hono<{ Bindings: PagesEnv }>();

// Apply baseline security headers compatible with Google OAuth popups, Google Maps, and AdSense
app.use(
  '*',
  secureHeaders({
    crossOriginOpenerPolicy: 'same-origin-allow-popups',
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: 'cross-origin',
    xFrameOptions: false,
    referrerPolicy: 'strict-origin-when-cross-origin',
  })
);

// Centralized Hono error boundary (never exposes raw stack traces)
app.onError((err, c) => {
  console.error('Hono Cloudflare Worker error:', err);
  return c.json(
    { error: 'Terjadi kesalahan internal pada server.' },
    500
  );
});

// Native Hono healthcheck endpoint for Cloudflare Workers monitoring
app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    runtime: 'cloudflare-workers',
    framework: 'hono',
    timestamp: new Date().toISOString(),
  });
});

// Dynamic ads.txt served from saved SiteSettings
app.on(['GET', 'HEAD'], '/ads.txt', (c) => {
  return onRequest({ request: c.req.raw, env: c.env });
});

// OAuth callback routes
app.all('/auth/*', (c) => {
  return onRequest({ request: c.req.raw, env: c.env });
});

// REST API routes (Auth, Donors, Requests, Events, Chat, Donations, Media, Admin RBAC)
app.all('/api/*', (c) => {
  return onRequest({ request: c.req.raw, env: c.env });
});

// Static assets & React SPA HTML fallback (with dynamic AdSense/SEO injection)
app.all('*', (c) => {
  return onRequest({ request: c.req.raw, env: c.env });
});

export { app };

export default {
  fetch: app.fetch,
  async scheduled(_event: unknown, env: PagesEnv): Promise<void> {
    await runScheduledChatCleanup(env);
  },
  async email(message: InboundEmailMessage, env: PagesEnv): Promise<void> {
    await handleInboundVerificationEmail(message, env);
  },
};
