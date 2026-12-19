import { describe, expect, it } from 'vitest';
import {
  AgentConfigSchema,
  PERMISSIONS,
  ROLES,
  band,
  can,
  canTransition,
  defaultAgentConfig,
  estimateCostUsd,
  findTemplate,
  isTerminal,
  personalityToInstructions,
  publishBlockers,
} from '../src';

describe('permisos (deny-by-default)', () => {
  it('admin tiene todos los permisos', () => {
    for (const p of PERMISSIONS) expect(can('admin', p)).toBe(true);
  });
  it('viewer no puede escribir ni ver auditoría', () => {
    expect(can('viewer', 'agents:read')).toBe(true);
    expect(can('viewer', 'agents:write')).toBe(false);
    expect(can('viewer', 'conversations:write')).toBe(false);
    expect(can('viewer', 'providers:write')).toBe(false);
    expect(can('viewer', 'audit:read')).toBe(false);
  });
  it('editor no gestiona proveedores, credenciales ni auditoría', () => {
    expect(can('editor', 'agents:publish')).toBe(true);
    expect(can('editor', 'providers:write')).toBe(false);
    expect(can('editor', 'providers:test')).toBe(false);
    expect(can('editor', 'audit:read')).toBe(false);
  });
  it('rol nulo o desconocido no tiene permisos', () => {
    expect(can(null, 'agents:read')).toBe(false);
    expect(can(undefined, 'workspace:read')).toBe(false);
    expect(can('superuser' as never, 'agents:read')).toBe(false);
    expect(ROLES).toEqual(['admin', 'editor', 'viewer']);
  });
});

describe('personalidad → instrucciones (determinista)', () => {
  it('bandas', () => {
    expect(band(0)).toBe('low');
    expect(band(33)).toBe('low');
    expect(band(34)).toBe('mid');
    expect(band(66)).toBe('mid');
    expect(band(67)).toBe('high');
    expect(band(100)).toBe('high');
  });
  it('valores neutros no emiten instrucciones', () => {
    const p = defaultAgentConfig('x').personality;
    expect(personalityToInstructions(p)).toEqual([]);
  });
  it('misma entrada produce exactamente la misma salida', () => {
    const p = {
      tone: 'formal',
      verbosity: 10,
      formality: 90,
      warmth: 50,
      directness: 80,
      rules: ['  Cita fuentes.  '],
    } as const;
    const a = personalityToInstructions({ ...p, rules: [...p.rules] });
    const b = personalityToInstructions({ ...p, rules: [...p.rules] });
    expect(a).toEqual(b);
    expect(a).toHaveLength(5);
    expect(a.at(-1)).toBe('Cita fuentes.');
  });
});

describe('máquina de estados de runs', () => {
  it('transiciones válidas e inválidas', () => {
    expect(canTransition('queued', 'running')).toBe(true);
    expect(canTransition('queued', 'cancelled')).toBe(true);
    expect(canTransition('running', 'succeeded')).toBe(true);
    expect(canTransition('succeeded', 'running')).toBe(false);
    expect(canTransition('cancelled', 'running')).toBe(false);
    expect(canTransition('queued', 'succeeded')).toBe(false);
  });
  it('estados terminales', () => {
    expect(isTerminal('queued')).toBe(false);
    expect(isTerminal('running')).toBe(false);
    for (const s of ['succeeded', 'failed', 'cancelled', 'timed_out'] as const)
      expect(isTerminal(s)).toBe(true);
  });
});

describe('config de agente', () => {
  it('rechaza herramientas y conocimiento antes de su fase', () => {
    const c = defaultAgentConfig('x');
    expect(AgentConfigSchema.safeParse({ ...c, tools: { allowed: ['shell'] } }).success).toBe(
      false,
    );
    expect(
      AgentConfigSchema.safeParse({
        ...c,
        knowledge: { collectionIds: ['00000000-0000-0000-0000-000000000000'] },
      }).success,
    ).toBe(false);
  });
  it('rechaza campos desconocidos (strict)', () => {
    const c = defaultAgentConfig('x');
    expect(
      AgentConfigSchema.safeParse({ ...c, model: { ...c.model, apiKey: 'sk-x' } }).success,
    ).toBe(false);
  });
  it('bloqueadores de publicación', () => {
    const c = defaultAgentConfig('x');
    expect(publishBlockers(c)).toHaveLength(3);
    c.model.providerId = '00000000-0000-4000-8000-000000000000';
    c.model.model = 'm';
    c.profile.purpose = 'Ayudar';
    expect(publishBlockers(c)).toEqual([]);
  });
  it('plantillas no activan herramientas ni conocimiento', () => {
    for (const key of ['abi', 'lia', 'isa', 'soi', 'nis']) {
      const t = findTemplate(key)!.build();
      expect(t.tools.allowed).toEqual([]);
      expect(t.knowledge.collectionIds).toEqual([]);
    }
  });
});

describe('coste estimado', () => {
  it('sin tarifa → null (desconocido, nunca 0)', () => {
    expect(estimateCostUsd(null, 1000, 1000)).toBeNull();
  });
  it('con tarifa declarada', () => {
    expect(estimateCostUsd({ inputPerMTokUsd: 3, outputPerMTokUsd: 15 }, 1_000_000, 100_000)).toBe(
      4.5,
    );
  });
});
