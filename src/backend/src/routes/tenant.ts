import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { getSupabaseClient } from '../lib/supabase';

const tenantRoutes = new Hono<{ Bindings: { SUPABASE_URL: string; SUPABASE_ANON_KEY: string; SUPABASE_SERVICE_ROLE_KEY: string; JWT_SECRET: string } }>();

// Validation schemas
const createTenantSchema = z.object({
  name: z.string().min(1).max(255),
  slug: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),
  businessType: z.string().optional(),
  industry: z.string().optional(),
  website: z.string().url().optional().or(z.literal('')),
});

const updateTenantSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  businessType: z.string().optional(),
  industry: z.string().optional(),
  website: z.string().url().optional().or(z.literal('')),
  logoUrl: z.string().url().optional().or(z.literal('')),
});

const inviteMemberSchema = z.object({
  email: z.string().email(),
  role: z.enum(['admin', 'manager', 'employee', 'approver']),
});

const updateMemberSchema = z.object({
  role: z.enum(['admin', 'manager', 'employee', 'approver']).optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

const businessProfileSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().optional(),
  industry: z.string().optional(),
  website: z.string().url().optional().or(z.literal('')),
  phone: z.string().optional(),
  address: z.string().optional(),
  brandVoice: z.string().optional(),
  targetCustomers: z.array(z.string()).optional(),
  marketingGoals: z.array(z.string()).optional(),
});

// Get current tenant
tenantRoutes.get('/', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const supabase = getSupabaseClient(c.env);

  const { data: tenant, error } = await supabase
    .from('tenants')
    .select('*')
    .eq('id', tenantId)
    .single();

  if (error) {
    return c.json({ error: error.message }, 404);
  }

  // Get business profile
  const { data: businessProfile } = await supabase
    .from('business_profiles')
    .select('*')
    .eq('tenant_id', tenantId)
    .single();

  // Get memberships
  const { data: memberships } = await supabase
    .from('memberships')
    .select('*, users(id, email, first_name, last_name, avatar_url)')
    .eq('tenant_id', tenantId)
    .eq('status', 'active');

  return c.json({
    tenant,
    businessProfile,
    members: memberships?.map(m => ({
      id: m.id,
      role: m.role,
      status: m.status,
      user: m.users,
    })),
  });
});

// Create new tenant (platform admin only)
tenantRoutes.post('/', zValidator('json', createTenantSchema), async (c) => {
  const payload = c.get('jwtPayload');
  if (payload?.role !== 'platform_admin') {
    return c.json({ error: 'Unauthorized' }, 403);
  }

  const { name, slug, businessType, industry, website } = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  // Check slug availability
  const { data: existing } = await supabase
    .from('tenants')
    .select('id')
    .eq('slug', slug)
    .single();

  if (existing) {
    return c.json({ error: 'Slug already taken' }, 400);
  }

  const { data: tenant, error } = await supabase
    .from('tenants')
    .insert({
      name,
      slug,
      business_type: businessType,
      industry,
      website,
    })
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ tenant }, 201);
});

// Update tenant
tenantRoutes.patch('/', zValidator('json', updateTenantSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const updates = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  const { data: tenant, error } = await supabase
    .from('tenants')
    .update(updates)
    .eq('id', tenantId)
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ tenant });
});

// Invite member
tenantRoutes.post('/members', zValidator('json', inviteMemberSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  const userId = c.get('jwtPayload')?.sub;
  const userRole = c.get('jwtPayload')?.role;

  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  // Check permissions - only owner/admin can invite
  if (!['owner', 'admin'].includes(userRole)) {
    return c.json({ error: 'Insufficient permissions' }, 403);
  }

  const { email, role } = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  // Find user by email
  const { data: users } = await supabase.auth.admin.listUsers();
  const user = users.users.find(u => u.email === email);

  if (!user) {
    return c.json({ error: 'User not found' }, 404);
  }

  // Check if already a member
  const { data: existing } = await supabase
    .from('memberships')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('user_id', user.id)
    .single();

  if (existing) {
    return c.json({ error: 'User is already a member' }, 400);
  }

  const { data: membership, error } = await supabase
    .from('memberships')
    .insert({
      tenant_id: tenantId,
      user_id: user.id,
      role,
      status: 'pending',
    })
    .select('*, users(id, email, first_name, last_name, avatar_url)')
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ membership }, 201);
});

// List members
tenantRoutes.get('/members', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const supabase = getSupabaseClient(c.env);

  const { data: memberships } = await supabase
    .from('memberships')
    .select('*, users(id, email, first_name, last_name, avatar_url)')
    .eq('tenant_id', tenantId);

  return c.json({
    members: memberships?.map(m => ({
      id: m.id,
      role: m.role,
      status: m.status,
      user: m.users,
    })),
  });
});

// Update member
tenantRoutes.patch('/members/:memberId', zValidator('json', updateMemberSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  const userId = c.get('jwtPayload')?.sub;
  const userRole = c.get('jwtPayload')?.role;

  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  if (!['owner', 'admin'].includes(userRole)) {
    return c.json({ error: 'Insufficient permissions' }, 403);
  }

  const memberId = c.req.param('memberId');
  const updates = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  const { data: membership, error } = await supabase
    .from('memberships')
    .update(updates)
    .eq('id', memberId)
    .eq('tenant_id', tenantId)
    .select('*, users(id, email, first_name, last_name, avatar_url)')
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ membership });
});

// Remove member
tenantRoutes.delete('/members/:memberId', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  const userId = c.get('jwtPayload')?.sub;
  const userRole = c.get('jwtPayload')?.role;

  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  if (!['owner', 'admin'].includes(userRole)) {
    return c.json({ error: 'Insufficient permissions' }, 403);
  }

  const memberId = c.req.param('memberId');
  const supabase = getSupabaseClient(c.env);

  // Prevent removing self if owner
  const { data: membership } = await supabase
    .from('memberships')
    .select('user_id, role')
    .eq('id', memberId)
    .eq('tenant_id', tenantId)
    .single();

  if (membership?.user_id === userId && membership?.role === 'owner') {
    return c.json({ error: 'Cannot remove yourself as owner' }, 400);
  }

  const { error } = await supabase
    .from('memberships')
    .delete()
    .eq('id', memberId)
    .eq('tenant_id', tenantId);

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ success: true });
});

// Business profile
tenantRoutes.get('/business-profile', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const supabase = getSupabaseClient(c.env);

  const { data: profile } = await supabase
    .from('business_profiles')
    .select('*')
    .eq('tenant_id', tenantId)
    .single();

  return c.json({ profile });
});

tenantRoutes.post('/business-profile', zValidator('json', businessProfileSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const profileData = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  const { data: existing } = await supabase
    .from('business_profiles')
    .select('id')
    .eq('tenant_id', tenantId)
    .single();

  let profile;
  if (existing) {
    const { data, error } = await supabase
      .from('business_profiles')
      .update(profileData)
      .eq('tenant_id', tenantId)
      .select()
      .single();
    if (error) return c.json({ error: error.message }, 400);
    profile = data;
  } else {
    const { data, error } = await supabase
      .from('business_profiles')
      .insert({ ...profileData, tenant_id: tenantId })
      .select()
      .single();
    if (error) return c.json({ error: error.message }, 400);
    profile = data;
  }

  return c.json({ profile });
});

export { tenantRoutes };