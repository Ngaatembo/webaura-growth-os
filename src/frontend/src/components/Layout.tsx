import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useState } from 'react';
import {
  LayoutDashboard,
  Link2,
  Target,
  FileText,
  Bot,
  Settings,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Menu,
  X,
  Building2,
} from 'lucide-react';

const navigation = [
  { name: 'Dashboard', href: '/', icon: LayoutDashboard },
  { name: 'Business', href: '/tenant', icon: Building2 },
  { name: 'Integrations', href: '/integrations', icon: Link2 },
  { name: 'Prospects', href: '/prospects', icon: Target },
  { name: 'Content', href: '/content', icon: FileText },
  { name: 'AI Agents', href: '/agents', icon: Bot },
  { name: 'Settings', href: '/settings', icon: Settings },
];

export function Layout() {
  const { user, logout, switchTenant } = useAuth();
  const navigate = useNavigate();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
  };

  const handleSwitchTenant = async (tenantId: string) => {
    await switchTenant(tenantId);
    navigate('/');
  };

  return (
    <div className="layout">
      {/* Mobile sidebar overlay */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`sidebar transition-all duration-300 ${sidebarCollapsed ? 'collapsed' : ''} ${mobileSidebarOpen ? 'w-64' : ''} lg:w-64 lg:collapsed:${sidebarCollapsed}`}
      >
        <div className="flex flex-col h-full">
          {/* Logo */}
          <div className={`flex items-center justify-between h-16 px-4 border-b border-gray-200 ${sidebarCollapsed ? 'justify-center' : ''}`}>
            <NavLink to="/" className="flex items-center gap-2" style={{ display: sidebarCollapsed ? 'none' : 'flex' }}>
              <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center">
                <Building2 className="w-5 h-5 text-white" />
              </div>
              <span className="font-bold text-lg text-gray-900">WebAura</span>
            </NavLink>
            <button
              className="p-2 rounded-lg hover:bg-gray-100 lg:hidden"
              onClick={() => setMobileSidebarOpen(false)}
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navigation */}
          <nav className="flex-1 px-2 py-4 space-y-1 overflow-y-auto">
            {navigation.map((item) => (
              <NavLink
                key={item.name}
                to={item.href}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-primary/10 text-primary'
                      : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                  } ${sidebarCollapsed ? 'justify-center' : ''}`
                }
                onClick={() => setMobileSidebarOpen(false)}
                title={sidebarCollapsed ? item.name : undefined}
              >
                <item.icon className="w-5 h-5 flex-shrink-0" />
                {!sidebarCollapsed && <span>{item.name}</span>}
              </NavLink>
            ))}
          </nav>

          {/* Tenant switcher */}
          {user && user.memberships.length > 1 && (
            <div className={`p-4 border-t border-gray-200 ${sidebarCollapsed ? 'hidden' : ''}`}>
              <label className="block text-xs font-medium text-gray-500 mb-2">Current Workspace</label>
              <select
                className="w-full select"
                value={user.tenantId || ''}
                onChange={(e) => handleSwitchTenant(e.target.value)}
              >
                {user.memberships.map((m) => (
                  <option key={m.tenantId} value={m.tenantId}>
                    {m.tenantName} ({m.role})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* User menu */}
          <div className={`p-4 border-t border-gray-200 ${sidebarCollapsed ? 'hidden' : ''}`}>
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-primary/10 rounded-full flex items-center justify-center">
                <span className="text-sm font-medium text-primary">
                  {user?.firstName?.[0]}{user?.lastName?.[0]}
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900 truncate">
                  {user?.firstName} {user?.lastName}
                </p>
                <p className="text-xs text-gray-500 truncate">{user?.email}</p>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button
                className="btn btn-ghost btn-sm flex-1"
                onClick={() => navigate('/settings')}
              >
                Settings
              </button>
              <button
                className="btn btn-danger btn-sm"
                onClick={handleLogout}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <main className={`main-content transition-all duration-300 ${sidebarCollapsed ? 'expanded' : ''}`}>
        {/* Topbar */}
        <header className="topbar">
          <div className="flex items-center gap-4">
            <button
              className="p-2 rounded-lg hover:bg-gray-100 lg:hidden"
              onClick={() => setMobileSidebarOpen(true)}
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              className="p-2 rounded-lg hover:bg-gray-100 hidden lg:flex"
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            >
              {sidebarCollapsed ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />}
            </button>
          </div>

          <div className="flex items-center gap-4">
            {/* Search */}
            <div className="hidden md:block relative">
              <input
                type="text"
                placeholder="Search..."
                className="input w-64 pl-10 pr-4"
              />
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>

            {/* Notifications */}
            <button className="p-2 rounded-lg hover:bg-gray-100 relative">
              <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0018 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
              <span className="absolute top-1 right-1 w-2 h-2 bg-danger rounded-full" />
            </button>

            {/* User avatar dropdown (desktop) */}
            <div className="relative hidden lg:block">
              <button
                className="flex items-center gap-2 p-1 rounded-lg hover:bg-gray-100"
                onClick={() => setUserMenuOpen(!userMenuOpen)}
              >
                <div className="w-8 h-8 bg-primary/10 rounded-full flex items-center justify-center">
                  <span className="text-sm font-medium text-primary">
                    {user?.firstName?.[0]}{user?.lastName?.[0]}
                  </span>
                </div>
              </button>

              {userMenuOpen && (
                <div className="dropdown animate-fade-in">
                  <div className="px-4 py-2 border-b border-gray-100">
                    <p className="text-sm font-medium text-gray-900">{user?.firstName} {user?.lastName}</p>
                    <p className="text-xs text-gray-500">{user?.email}</p>
                  </div>
                  <div className="py-1">
                    {user && user.memberships.length > 1 && (
                      <>
                        <p className="px-4 py-2 text-xs font-medium text-gray-500 uppercase">Workspaces</p>
                        {user.memberships.map((m) => (
                          <button
                            key={m.tenantId}
                            className={`dropdown-item w-full text-left ${user.tenantId === m.tenantId ? 'bg-primary/10 text-primary' : ''}`}
                            onClick={() => handleSwitchTenant(m.tenantId)}
                          >
                            {m.tenantName} <span className="text-gray-400">({m.role})</span>
                          </button>
                        ))}
                        <div className="dropdown-divider" />
                      </>
                    )}
                    <button className="dropdown-item" onClick={() => navigate('/settings')}>
                      <Settings className="w-4 h-4 inline mr-2" /> Settings
                    </button>
                    <div className="dropdown-divider" />
                    <button className="dropdown-item text-danger" onClick={handleLogout}>
                      <LogOut className="w-4 h-4 inline mr-2" /> Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page content */}
        <div className="p-6">
          <Outlet />
          <footer className="mt-10 border-t border-gray-200 pt-5 text-xs text-gray-500">
            <p>WebAura Solutions is a trading name of NAVYSKY INNOVATIONS (PRIVATE) LIMITED, a company registered in Zimbabwe.</p>
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              <a className="hover:text-primary" href="/privacy-policy.html">Privacy Policy</a>
              <a className="hover:text-primary" href="/terms.html">Terms of Service</a>
              <a className="hover:text-primary" href="/contact.html">Contact</a>
              <a className="hover:text-primary" href="https://webaura.co.zw/">WebAura website</a>
            </p>
          </footer>
        </div>
      </main>
    </div>
  );
}