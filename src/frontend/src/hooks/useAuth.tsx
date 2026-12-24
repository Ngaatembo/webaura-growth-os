import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';

interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  /** Only decides what to show. The backend checks it on every request. */
  isPlatformAdmin: boolean;
  tenantId: string | null;
  role: string | null;
  memberships: Array<{
    tenantId: string;
    role: string;
    tenantName: string;
    tenantSlug: string;
  }>;
  invitations: Array<{ id: string; role: string; tenantName: string }>;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: RegisterData) => Promise<void>;
  logout: () => Promise<void>;
  switchTenant: (tenantId: string) => Promise<void>;
  acceptInvitation: (id: string) => Promise<void>;
  refreshUser: () => Promise<void>;
}

interface RegisterData {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  tenantName?: string;
  tenantSlug?: string;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const API_URL = import.meta.env.VITE_API_URL || '/api/v1';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  // Cached responses belong to one user in one workspace.
  const queryClient = useQueryClient();

  useEffect(() => {
    // Check for existing session
    const token = localStorage.getItem('auth_token');
    if (token) {
      fetchUser(token);
    } else {
      setLoading(false);
    }
  }, []);

  const fetchUser = async (token: string) => {
    try {
      const response = await fetch(`${API_URL}/auth/me`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (response.ok) {
        const data = await response.json();
        setUser(data.user);
      } else {
        localStorage.removeItem('auth_token');
      }
    } catch (error) {
      console.error('Failed to fetch user:', error);
      localStorage.removeItem('auth_token');
    } finally {
      setLoading(false);
    }
  };

  const login = async (email: string, password: string) => {
    const response = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Login failed');
    }

    queryClient.clear();
    localStorage.setItem('auth_token', data.token);
    setUser(data.user);
    navigate('/');
  };

  const register = async (registerData: RegisterData) => {
    const response = await fetch(`${API_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(registerData),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Registration failed');
    }

    queryClient.clear();
    localStorage.setItem('auth_token', data.token);
    setUser(data.user);
    navigate('/');
  };

  const logout = async () => {
    const token = localStorage.getItem('auth_token');
    if (token) {
      // Ends the session on the server too. Local sign-out must work regardless.
      await fetch(`${API_URL}/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => undefined);
    }
    queryClient.clear();
    localStorage.removeItem('auth_token');
    setUser(null);
    navigate('/login');
  };

  // Both answer with a new token for the workspace that is now open.
  const changeTenant = async (path: string, body: unknown) => {
    const token = localStorage.getItem('auth_token');
    if (!token) return;

    const response = await fetch(`${API_URL}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Failed to open the workspace');
    }

    queryClient.clear();
    localStorage.setItem('auth_token', data.token);
    setUser(data.user);
  };

  const switchTenant = (tenantId: string) => changeTenant('/auth/switch-tenant', { tenantId });
  const acceptInvitation = (id: string) => changeTenant(`/auth/invitations/${id}/accept`, {});

  const refreshUser = async () => {
    const token = localStorage.getItem('auth_token');
    if (token) {
      await fetchUser(token);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, switchTenant, acceptInvitation, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}