import { z } from 'zod';

/**
 * Configuración versionable de un agente. Se edita como borrador y se congela en
 * una `agent_version` inmutable al publicar. No contiene claves de proveedor:
 * solo referencia el `providerId` del workspace.
 */

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;
export const AgentSlug = z.string().regex(SLUG_RE, 'slug: minúsculas, números y guiones (2–48)');

const text = (max: number) => z.string().trim().max(max);

export const PersonalitySchema = z.object({
  tone: z.enum(['neutral', 'cercano', 'formal', 'tecnico']).default('neutral'),
  /** 0 = muy breve, 100 = muy detallado */
  verbosity: z.number().int().min(0).max(100).default(50),
  /** 0 = informal, 100 = muy formal */
  formality: z.number().int().min(0).max(100).default(50),
  /** 0 = sobrio, 100 = muy cálido */
  warmth: z.number().int().min(0).max(100).default(50),
  /** 0 = exploratorio, 100 = directo al punto */
  directness: z.number().int().min(0).max(100).default(50),
  rules: z.array(text(300).min(1)).max(20).default([]),
});
export type Personality = z.infer<typeof PersonalitySchema>;

export const AgentConfigSchema = z.object({
  profile: z
    .object({
      name: text(80).min(1),
      description: text(500).default(''),
      purpose: text(2000).default(''),
      language: z
        .string()
        .regex(/^[a-z]{2}(-[A-Z]{2})?$/)
        .default('es-CL'),
      identity: text(4000).default(''),
      boundaries: text(4000).default(''),
    })
    .strict(),
  personality: PersonalitySchema.strict().default(PersonalitySchema.parse({})),
  model: z
    .object({
      providerId: z.string().uuid().nullable().default(null),
      model: text(200).nullable().default(null),
      /** null = usar el valor por defecto del proveedor (no todos lo soportan) */
      temperature: z.number().min(0).max(2).nullable().default(null),
      maxOutputTokens: z.number().int().min(16).max(64_000).default(1024),
      contextBudgetTokens: z.number().int().min(1_000).max(1_000_000).default(8_000),
    })
    .strict(),
  instructions: z.object({ system: text(20_000).default('') }).strict(),
  memory: z
    .object({
      /** Mensajes recientes de la conversación incluidos como contexto de corto plazo. */
      shortTermMessages: z.number().int().min(0).max(100).default(20),
    })
    .strict(),
  /** Fase 2: colecciones de conocimiento. Debe permanecer vacío hasta entonces. */
  knowledge: z.object({ collectionIds: z.array(z.string().uuid()).max(0).default([]) }).strict(),
  /** Fase 3: herramientas. Debe permanecer vacío hasta que exista el Tool Registry. */
  tools: z.object({ allowed: z.array(z.string()).max(0).default([]) }).strict(),
  limits: z
    .object({
      runTimeoutMs: z.number().int().min(5_000).max(900_000).nullable().default(null),
    })
    .strict(),
  voice: z
    .object({
      ttsProvider: z.enum(['none', 'elevenlabs']).default('none'),
      voiceId: text(120).nullable().default(null),
      language: z
        .string()
        .regex(/^[a-z]{2}(-[A-Z]{2})?$/)
        .nullable()
        .default(null),
    })
    .strict(),
  appearance: z
    .object({
      initials: text(3).default(''),
    })
    .strict(),
});
export type AgentConfig = z.infer<typeof AgentConfigSchema>;
export type AgentConfigInput = z.input<typeof AgentConfigSchema>;

export function defaultAgentConfig(name: string): AgentConfig {
  return AgentConfigSchema.parse({
    profile: { name },
    model: {},
    instructions: {},
    memory: {},
    knowledge: {},
    tools: {},
    limits: {},
    voice: {},
    appearance: {},
  });
}

/** Problemas que impiden publicar (el borrador puede guardarse igualmente). */
export function publishBlockers(config: AgentConfig): string[] {
  const issues: string[] = [];
  if (!config.model.providerId) issues.push('Selecciona un proveedor de modelo.');
  if (!config.model.model) issues.push('Selecciona un modelo.');
  if (!config.profile.purpose && !config.instructions.system) {
    issues.push('Define un propósito o instrucciones de sistema.');
  }
  return issues;
}
