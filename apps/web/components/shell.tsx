'use client';

import {
  Activity,
  BookOpen,
  Bot,
  Boxes,
  Brain,
  ChevronsLeft,
  ChevronsRight,
  FlaskConical,
  Gauge,
  LogOut,
  Menu,
  MessagesSquare,
  Mic,
  ScrollText,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Permission } from '@lisa/domain';
import { ApiError, post } from '@/lib/api';
import { qk, useMe } from '@/lib/queries';
import { Emblem, Wordmark } from './brand';
import { Button, Select, Skeleton, cx } from './ui';

interface NavItem {
  href: string;
  label: string;
  icon: typeof Gauge;
  permission: Permission;
}

const NAV: NavItem[] = [
  { href: '/', label: 'Control Center', icon: Gauge, permission: 'workspace:read' },
  { href: '/agents', label: 'Agent Studio', icon: Bot, permission: 'agents:read' },
  {
    href: '/conversations',
    label: 'Conversaciones',
    icon: MessagesSquare,
    permission: 'conversations:read',
  },
  { href: '/models', label: 'Model Hub', icon: Boxes, permission: 'providers:read' },
  { href: '/runs', label: 'Ejecuciones', icon: Activity, permission: 'runs:read' },
  { href: '/audit', label: 'Auditoría', icon: ScrollText, permission: 'audit:read' },
];

/** Módulos planificados: se muestran como texto informativo, nunca como enlaces. */
const PLANNED = [
  { label: 'Memory', phase: 'Fase 2', icon: Brain },
  { label: 'Knowledge', phase: 'Fase 2', icon: BookOpen },
  { label: 'Tools y aprobaciones', phase: 'Fase 3', icon: Wrench },
  { label: 'Teams', phase: 'Fase 4', icon: Users },
  { label: 'Voice & Avatar', phase: 'Fase 5', icon: Mic },
  { label: 'Prompt Lab', phase: 'Fase 5', icon: FlaskConical },
];

export function AppShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMobileOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen]);
  useEffect(() => {
    setCollapsed(localStorage.getItem('lisa.sidebar') === 'collapsed');
  }, []);
  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [me.error, pathname, router]);

  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem('lisa.sidebar', c ? 'expanded' : 'collapsed');
      return !c;
    });
  };

  const logout = async () => {
    await post('/v1/auth/logout').catch(() => {});
    qc.clear();
    router.replace('/login');
  };

  if (me.isPending || (me.error instanceof ApiError && me.error.status === 401)) {
    return (
      <div className="flex min-h-dvh" role="status" aria-label="Cargando sesión">
        <div className="hidden w-60 border-r border-line bg-surface md:block" />
        <div className="flex flex-1 flex-col gap-4 p-8">
          <Skeleton className="h-9 w-72" />
          <Skeleton className="h-40 w-full" />
        </div>
      </div>
    );
  }
  if (me.error || !me.data) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <p className="text-danger">No se pudo cargar la sesión. Recarga la página.</p>
      </div>
    );
  }

  const perms = new Set(me.data.permissions);
  const items = NAV.filter((n) => perms.has(n.permission));
  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

  const nav = (compact: boolean) => (
    <nav aria-label="Principal" className="flex flex-1 flex-col gap-6 overflow-y-auto px-2 py-4">
      <ul className="flex flex-col gap-0.5">
        {items.map((n) => {
          const active = isActive(n.href);
          return (
            <li key={n.href}>
              <Link
                href={n.href}
                aria-current={active ? 'page' : undefined}
                title={compact ? n.label : undefined}
                className={cx(
                  'relative flex h-10 items-center gap-3 px-3 text-[0.875rem] transition-colors duration-150',
                  active
                    ? 'bg-raised text-ink'
                    : 'text-ink-muted hover:bg-raised/60 hover:text-ink',
                  compact && 'justify-center px-0',
                )}
              >
                {active && (
                  <span aria-hidden className="absolute inset-y-2 left-0 w-0.5 bg-brand-hover" />
                )}
                <n.icon aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
                {!compact && <span>{n.label}</span>}
                {compact && <span className="sr-only">{n.label}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
      {!compact && (
        <details className="group px-3">
          <summary className="cursor-pointer list-none text-meta text-ink-subtle hover:text-ink-muted">
            Próximas fases
          </summary>
          <ul
            className="mt-3 flex flex-col gap-2"
            aria-label="Módulos planificados, aún no disponibles"
          >
            {PLANNED.map((p) => (
              <li key={p.label} className="flex items-center gap-3 text-label text-ink-subtle">
                <p.icon aria-hidden className="size-3.5" strokeWidth={1.5} />
                <span className="flex-1">{p.label}</span>
                <span className="text-meta">{p.phase}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </nav>
  );

  const workspaceSwitcher = me.data.workspaces.length > 1 && (
    <Select
      aria-label="Workspace activo"
      className="h-8 w-44 text-label"
      value={me.data.workspace?.id}
      onChange={async (e) => {
        await post('/v1/auth/workspace', { workspaceId: e.target.value });
        qc.clear();
        router.replace('/');
      }}
    >
      {me.data.workspaces.map((w) => (
        <option key={w.id} value={w.id}>
          {w.name}
        </option>
      ))}
    </Select>
  );

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-brand focus:px-3 focus:py-2"
      >
        Saltar al contenido
      </a>

      {/* Sidebar escritorio */}
      <aside
        className={cx(
          'sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-surface transition-[width] duration-200 md:flex',
          collapsed ? 'w-16' : 'w-60',
        )}
      >
        <div
          className={cx(
            'flex h-16 items-center gap-3 border-b border-line bg-void',
            collapsed ? 'justify-center' : 'px-4',
          )}
        >
          <Emblem size={collapsed ? 30 : 34} />
          {!collapsed && <Wordmark width={112} />}
        </div>
        {nav(collapsed)}
        <div className="border-t border-line p-2">
          <button
            onClick={toggle}
            className="flex h-9 w-full items-center justify-center gap-2 text-label text-ink-subtle hover:bg-raised hover:text-ink"
            aria-label={collapsed ? 'Expandir navegación' : 'Contraer navegación'}
          >
            {collapsed ? (
              <ChevronsRight className="size-4" aria-hidden />
            ) : (
              <ChevronsLeft className="size-4" aria-hidden />
            )}
            {!collapsed && 'Contraer'}
          </button>
        </div>
      </aside>

      {/* Drawer móvil */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div
            className="absolute inset-0 bg-void/70"
            onClick={() => setMobileOpen(false)}
            aria-hidden
          />
          <aside
            className="absolute inset-y-0 left-0 flex w-72 flex-col border-r border-line bg-surface"
            aria-label="Navegación"
          >
            <div className="flex h-16 items-center justify-between border-b border-line bg-void px-4">
              <div className="flex items-center gap-3">
                <Emblem size={32} />
                <Wordmark width={104} />
              </div>
              <button
                onClick={() => setMobileOpen(false)}
                aria-label="Cerrar navegación"
                className="p-2 text-ink-muted"
              >
                <X className="size-5" aria-hidden />
              </button>
            </div>
            {nav(false)}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-canvas/95 px-4 backdrop-blur-sm md:px-8">
          <button
            className="p-2 text-ink-muted md:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Abrir navegación"
          >
            <Menu className="size-5" aria-hidden />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {workspaceSwitcher || (
              <span className="truncate text-label text-ink-muted">
                Workspace{' '}
                <span className="text-ink">{me.data.workspace?.name ?? 'sin asignar'}</span>
              </span>
            )}
            {me.data.mockProviderEnabled && (
              <span
                className="hidden text-meta text-warning lg:inline"
                title="El proveedor mock está habilitado en este entorno"
              >
                Entorno con proveedor simulado habilitado
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-label leading-tight">{me.data.user.displayName}</p>
              <p className="text-meta text-ink-subtle">{roleLabel(me.data.workspace?.role)}</p>
            </div>
            <Button
              variant="quiet"
              size="sm"
              onClick={logout}
              icon={<LogOut className="size-4" aria-hidden />}
            >
              <span className="hidden sm:inline">Salir</span>
              <span className="sr-only sm:hidden">Cerrar sesión</span>
            </Button>
          </div>
        </header>
        <main id="main" className="flex-1 px-4 py-8 md:px-8 lg:px-10">
          <div className="mx-auto w-full max-w-[1400px]">{children}</div>
        </main>
      </div>
    </div>
  );
}

export function roleLabel(role?: string | null) {
  return role === 'admin'
    ? 'Administrador'
    : role === 'editor'
      ? 'Editor'
      : role === 'viewer'
        ? 'Lector'
        : 'Sin rol';
}

export function useCan() {
  const me = useMe();
  const perms = new Set(me.data?.permissions ?? []);
  return (p: Permission) => perms.has(p);
}

export { qk };
