import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { getSupabaseClient } from '../lib/supabase';
import { sign, verify } from 'hono/jwt';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import type { AppEnv } from '../lib/types';

const authRoutes = new Hono<AppEnv>();

// Supabase infers a to-one relation such as `tenants(name, slug)` as an array.
// Normalise it so callers can read a single tenant's fields safely.
type TenantInfo = { name: string; slug: string };
function tenantInfo(value: unknown): TenantInfo | null {
  if (Array.isArray(value)) return (value[0] as TenantInfo) ?? null;
  return (value as TenantInfo) ?? null;
}

// Validation schemas
const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  tenantName: z.string().min(1).optional(),
  tenantSlug: z.string().min(1).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

// Register endpoint
authRoutes.post('/register', zValidator('json', registerSchema), async (c) => {
  const { email, password, firstName, lastName, tenantName, tenantSlug } = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  try {
    // Create user in Supabase Auth
    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        first_name: firstName,
        last_name: lastName,
      },
    });

    if (authError) {
      return c.json({ error: authError.message }, 400);
    }

    const userId = authData.user.id;

    // Create tenant if provided
    let tenantId: string | null = null;
    if (tenantName && tenantSlug) {
      const { data: tenant, error: tenantError } = await supabase
        .from('tenants')
        .insert({
          name: tenantName,
          slug: tenantSlug,
          business_type: 'other',
        })
        .select()
        .single();

      if (tenantError) {
        // Clean up auth user if tenant creation fails
        await supabase.auth.admin.deleteUser(userId);
        return c.json({ error: tenantError.message }, 400);
      }
      tenantId = tenant.id;

      // Create owner membership
      const { error: membershipError } = await supabase
        .from('memberships')
        .insert({
          tenant_id: tenantId,
          user_id: userId,
          role: 'owner',
          status: 'active',
        });

      if (membershipError) {
        // Clean up
        await supabase.from('tenants').delete().eq('id', tenantId);
        await supabase.auth.admin.deleteUser(userId);
        return c.json({ error: membershipError.message }, 400);
      }
    }

    // Generate JWT token
    const token = await sign(
      {
        sub: userId,
        email,
        tenant_id: tenantId,
        role: tenantId ? 'owner' : 'user',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7, // 7 days
      },
      c.env.JWT_SECRET
    );

    return c.json({
      token,
      user: {
        id: userId,
        email,
        firstName,
        lastName,
        tenantId,
      },
    });
  } catch (error) {
    console.error('Registration error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

// Login endpoint
authRoutes.post('/login', zValidator('json', loginSchema), async (c) => {
  const { email, password } = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  try {
    // Sign in with Supabase
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (authError) {
      return c.json({ error: 'Invalid credentials' }, 401);
    }

    const userId = authData.user.id;

    // Get user's active memberships
    const { data: memberships, error: membershipError } = await supabase
      .from('memberships')
      .select('tenant_id, role, tenants(name, slug)')
      .eq('user_id', userId)
      .eq('status', 'active');

    if (membershipError) {
      return c.json({ error: membershipError.message }, 500);
    }

    // Default to first membership or null
    const activeMembership = memberships?.[0];
    const tenantId = activeMembership?.tenant_id || null;
    const role = activeMembership?.role || 'user';

    // Generate JWT token
    const token = await sign(
      {
        sub: userId,
        email,
        tenant_id: tenantId,
        role,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7, // 7 days
      },
      c.env.JWT_SECRET
    );

    return c.json({
      token,
      user: {
        id: userId,
        email,
        firstName: authData.user.user_metadata?.first_name,
        lastName: authData.user.user_metadata?.last_name,
        tenantId,
        role,
        memberships: memberships?.map(m => {
          const tenant = tenantInfo(m.tenants);
          return {
            tenantId: m.tenant_id,
            role: m.role,
            tenantName: tenant?.name,
            tenantSlug: tenant?.slug,
          };
        }),
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

// Refresh token endpoint
authRoutes.post('/refresh', async (c) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return c.json({ error: 'Missing token' }, 401);
  }

  const token = authHeader.slice(7);
  const supabase = getSupabaseClient(c.env);

  try {
    const payload = await verify(token, c.env.JWT_SECRET, 'HS256');
    const userId = payload.sub as string;

    // Verify user still exists and is active
    const { data: user, error: userError } = await supabase.auth.admin.getUserById(userId);
    if (userError || !user) {
      return c.json({ error: 'User not found' }, 401);
    }

    // Get current memberships
    const { data: memberships } = await supabase
      .from('memberships')
      .select('tenant_id, role, tenants(name, slug)')
      .eq('user_id', userId)
      .eq('status', 'active');

    const activeMembership = memberships?.[0];
    const tenantId = activeMembership?.tenant_id || payload.tenant_id;
    const role = activeMembership?.role || payload.role;

    // Generate new token
    const newToken = await sign(
      {
        sub: userId,
        email: payload.email,
        tenant_id: tenantId,
        role,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7,
      },
      c.env.JWT_SECRET
    );

    return c.json({ token });
  } catch (error) {
    return c.json({ error: 'Invalid token' }, 401);
  }
});

// Switch tenant endpoint
authRoutes.post('/switch-tenant', zValidator('json', z.object({ tenantId: z.string().uuid() })), async (c) => {
  const { tenantId } = c.req.valid('json');
  const authHeader = c.req.header('Authorization');

  if (!authHeader?.startsWith('Bearer ')) {
    return c.json({ error: 'Missing token' }, 401);
  }

  const token = authHeader.slice(7);
  const supabase = getSupabaseClient(c.env);

  try {
    const payload = await verify(token, c.env.JWT_SECRET, 'HS256');
    const userId = payload.sub as string;

    // Verify membership
    const { data: membership } = await supabase
      .from('memberships')
      .select('role, tenants(name, slug)')
      .eq('user_id', userId)
      .eq('tenant_id', tenantId)
      .eq('status', 'active')
      .single();

    if (!membership) {
      return c.json({ error: 'Not a member of this tenant' }, 403);
    }

    // Generate new token with new tenant
    const newToken = await sign(
      {
        sub: userId,
        email: payload.email,
        tenant_id: tenantId,
        role: membership.role,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7,
      },
      c.env.JWT_SECRET
    );

    return c.json({
      token: newToken,
      tenant: (() => {
        const tenant = tenantInfo(membership.tenants);
        return {
          id: tenantId,
          name: tenant?.name,
          slug: tenant?.slug,
          role: membership.role,
        };
      })(),
    });
  } catch (error) {
    return c.json({ error: 'Failed to switch tenant' }, 500);
  }
});

// Get current user
authRoutes.get('/me', async (c) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return c.json({ error: 'Missing token' }, 401);
  }

  const token = authHeader.slice(7);
  const supabase = getSupabaseClient(c.env);

  try {
    const payload = await verify(token, c.env.JWT_SECRET, 'HS256');
    const userId = payload.sub as string;

    const { data: user } = await supabase.auth.admin.getUserById(userId);

    const { data: memberships } = await supabase
      .from('memberships')
      .select('tenant_id, role, tenants(name, slug)')
      .eq('user_id', userId)
      .eq('status', 'active');

    return c.json({
      user: {
        id: userId,
        email: payload.email,
        firstName: user?.user?.user_metadata?.first_name,
        lastName: user?.user?.user_metadata?.last_name,
        tenantId: payload.tenant_id,
        role: payload.role,
        memberships: memberships?.map(m => {
          const tenant = tenantInfo(m.tenants);
          return {
            tenantId: m.tenant_id,
            role: m.role,
            tenantName: tenant?.name,
            tenantSlug: tenant?.slug,
          };
        }),
      },
    });
  } catch (error) {
    return c.json({ error: 'Invalid token' }, 401);
  }
});

export { authRoutes };