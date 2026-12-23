import type { JWTPayload } from 'hono/utils/jwt/types';

// Worker bindings and environment variables shared by every route and service.
export interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  JWT_SECRET: string;
  APP_URL?: string;
  WEBAURA_DB?: D1Database;

  // Model provider keys
  OPENAI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  GOOGLE_AI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  GROQ_API_KEY?: string;

  // OAuth client configuration
  FACEBOOK_CLIENT_ID?: string;
  FACEBOOK_CLIENT_SECRET?: string;
  FACEBOOK_REDIRECT_URI?: string;
  INSTAGRAM_CLIENT_ID?: string;
  INSTAGRAM_CLIENT_SECRET?: string;
  INSTAGRAM_REDIRECT_URI?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  LINKEDIN_CLIENT_ID?: string;
  LINKEDIN_CLIENT_SECRET?: string;
  LINKEDIN_REDIRECT_URI?: string;
  TIKTOK_CLIENT_ID?: string;
  TIKTOK_CLIENT_SECRET?: string;
  TIKTOK_REDIRECT_URI?: string;
  TWITTER_CLIENT_ID?: string;
  TWITTER_CLIENT_SECRET?: string;
  TWITTER_REDIRECT_URI?: string;
  SHOPIFY_CLIENT_ID?: string;
  SHOPIFY_CLIENT_SECRET?: string;
  SHOPIFY_REDIRECT_URI?: string;
  WORDPRESS_CLIENT_ID?: string;
  WORDPRESS_CLIENT_SECRET?: string;
  WORDPRESS_REDIRECT_URI?: string;

  ENVIRONMENT?: string;
  ALLOWED_ORIGINS?: string;
  TOKEN_ENCRYPTION_KEY?: string;
}

// Claims the authenticated JWT carries once the middleware has verified it.
export interface AppJwtPayload extends JWTPayload {
  sub: string;
  tenant_id: string;
  role: string;
  email?: string;
}

export interface AppVariables {
  jwtPayload: AppJwtPayload;
}

export type AppEnv = {
  Bindings: Env;
  Variables: AppVariables;
};
