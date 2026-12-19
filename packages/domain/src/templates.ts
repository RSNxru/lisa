import type { AgentConfig } from './agent-config';
import { defaultAgentConfig } from './agent-config';

/**
 * Plantillas OPCIONALES de identidades NXRU. Son puntos de partida editables, no
 * casos especiales del motor: crean un agente normal en borrador, sin herramientas,
 * sin conocimiento ni tareas automáticas. El propósito real de cada identidad lo
 * define el equipo de NXRU; aquí no se inventa.
 */

export interface AgentTemplate {
  key: string;
  label: string;
  summary: string;
  build(): AgentConfig;
}

function scaffold(name: string, initials: string, description: string): AgentConfig {
  const c = defaultAgentConfig(name);
  c.profile.description = description;
  c.appearance.initials = initials;
  return c;
}

export const AGENT_TEMPLATES: readonly AgentTemplate[] = [
  {
    key: 'blank',
    label: 'Agente en blanco',
    summary: 'Configuración mínima para empezar desde cero.',
    build: () => defaultAgentConfig('Nuevo agente'),
  },
  {
    key: 'abi',
    label: 'ABI',
    summary: 'Identidad base para ABI Desktop / Launcher. Define propósito y voz.',
    build: () => scaffold('ABI', 'ABI', 'Identidad de interfaz para clientes ABI (plantilla).'),
  },
  ...(['LIA', 'ISA', 'SOI', 'NIS'] as const).map((n) => ({
    key: n.toLowerCase(),
    label: n,
    summary: `Perfil ${n} sin permisos ni herramientas. Completa su propósito.`,
    build: () => scaffold(n, n, `Perfil ${n} (plantilla, propósito por definir).`),
  })),
];

export function findTemplate(key: string): AgentTemplate | undefined {
  return AGENT_TEMPLATES.find((t) => t.key === key);
}
