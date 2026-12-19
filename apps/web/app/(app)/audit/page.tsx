'use client';

import { useCan } from '@/components/shell';
import { EmptyState, ErrorState, LoadingRows, Notice, PageHeader } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { useAudit } from '@/lib/queries';

const ACTION_LABEL: Record<string, string> = {
  'auth.login': 'Inicio de sesión',
  'auth.login_failed': 'Inicio de sesión fallido',
  'auth.logout': 'Cierre de sesión',
  'auth.workspace_switch': 'Cambio de workspace',
  'agent.create': 'Agente creado',
  'agent.draft_update': 'Borrador guardado',
  'agent.publish': 'Agente publicado',
  'agent.rollback': 'Versión activada',
  'agent.archive': 'Agente archivado',
  'agent.unarchive': 'Agente restaurado',
  'agent.duplicate': 'Agente duplicado',
  'provider.create': 'Proveedor agregado',
  'provider.update': 'Proveedor actualizado',
  'provider.test': 'Prueba de conexión',
  'provider.credential_set': 'Clave configurada',
  'provider.credential_delete': 'Clave eliminada',
  'bootstrap.admin': 'Administrador inicial creado',
  'model.upsert': 'Modelo declarado',
  'model.import': 'Modelos importados',
  'model.delete': 'Modelo quitado',
  'run.cancel': 'Ejecución cancelada',
};

export default function AuditPage() {
  const can = useCan();
  const allowed = can('audit:read');
  const audit = useAudit(allowed);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Auditoría"
        description="Registro inmutable de acciones sensibles del workspace. Nunca contiene claves, contraseñas ni contenido de mensajes."
      />
      {!allowed ? (
        <Notice tone="warning">Solo los administradores pueden ver la auditoría.</Notice>
      ) : audit.isPending ? (
        <LoadingRows rows={6} label="Cargando auditoría" />
      ) : audit.error ? (
        <ErrorState error={audit.error} onRetry={() => audit.refetch()} />
      ) : audit.data.length === 0 ? (
        <EmptyState title="Sin eventos" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-label [&_td]:pr-4 [&_th]:pr-4 [&_td:last-child]:pr-0 [&_th:last-child]:pr-0">
            <thead className="border-b border-line text-ink-muted">
              <tr>
                <th className="py-2 font-normal">Fecha</th>
                <th className="py-2 font-normal">Acción</th>
                <th className="py-2 font-normal">Actor</th>
                <th className="py-2 font-normal">Objeto</th>
                <th className="py-2 font-normal">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {audit.data.map((e) => (
                <tr key={e.id} className="align-top">
                  <td className="py-2.5 whitespace-nowrap text-ink-muted">
                    {formatDateTime(e.createdAt)}
                  </td>
                  <td className="py-2.5">
                    <span className={e.action.endsWith('failed') ? 'text-warning' : undefined}>
                      {ACTION_LABEL[e.action] ?? e.action}
                    </span>
                  </td>
                  <td className="py-2.5 font-mono text-meta text-ink-subtle">
                    {e.actorUserId?.slice(0, 8) ?? 'sistema'}
                  </td>
                  <td className="py-2.5 font-mono text-meta text-ink-subtle">
                    {e.targetType ? `${e.targetType} ${e.targetId?.slice(0, 8) ?? ''}` : '—'}
                  </td>
                  <td className="max-w-80 py-2.5 font-mono text-meta break-all text-ink-subtle">
                    {Object.keys(e.metadata).length ? JSON.stringify(e.metadata) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
