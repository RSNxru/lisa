'use client';

import { Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import type { ModelDTO, ProviderDTO } from '@lisa/contracts';
import type { AgentConfig } from '@lisa/domain';
import { formatNumber } from '@/lib/format';
import { Button, Field, Input, Notice, Select, Slider, Tag, Textarea } from './ui';

export type Patch = (fn: (c: AgentConfig) => void) => void;

const Count = ({ value, max }: { value: string; max: number }) => (
  <span className="text-meta text-ink-subtle tabular-nums">
    {formatNumber(value.length)} / {formatNumber(max)}
  </span>
);

export function ProfilePanel({ c, patch }: { c: AgentConfig; patch: Patch }) {
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 md:grid-cols-2">
        <Field label="Nombre" htmlFor="p-name">
          <Input
            id="p-name"
            value={c.profile.name}
            maxLength={80}
            onChange={(e) => patch((d) => void (d.profile.name = e.target.value))}
          />
        </Field>
        <Field
          label="Idioma de respuesta"
          htmlFor="p-lang"
          hint="Código BCP 47, por ejemplo es-CL o en-US."
        >
          <Input
            id="p-lang"
            value={c.profile.language}
            maxLength={5}
            className="font-mono"
            onChange={(e) => patch((d) => void (d.profile.language = e.target.value))}
            aria-invalid={!/^[a-z]{2}(-[A-Z]{2})?$/.test(c.profile.language) || undefined}
          />
        </Field>
      </div>
      <Field
        label="Descripción"
        htmlFor="p-desc"
        hint="Visible en el listado de agentes."
        aside={<Count value={c.profile.description} max={500} />}
      >
        <Input
          id="p-desc"
          value={c.profile.description}
          maxLength={500}
          onChange={(e) => patch((d) => void (d.profile.description = e.target.value))}
        />
      </Field>
      <Field
        label="Propósito"
        htmlFor="p-purpose"
        hint="Qué resuelve este agente y para quién."
        aside={<Count value={c.profile.purpose} max={2000} />}
      >
        <Textarea
          id="p-purpose"
          value={c.profile.purpose}
          maxLength={2000}
          onChange={(e) => patch((d) => void (d.profile.purpose = e.target.value))}
        />
      </Field>
      <Field
        label="Identidad"
        htmlFor="p-identity"
        hint="Cómo se presenta y qué rol asume."
        aside={<Count value={c.profile.identity} max={4000} />}
      >
        <Textarea
          id="p-identity"
          value={c.profile.identity}
          maxLength={4000}
          onChange={(e) => patch((d) => void (d.profile.identity = e.target.value))}
        />
      </Field>
      <Field
        label="Límites"
        htmlFor="p-bounds"
        hint="Lo que no debe hacer o responder."
        aside={<Count value={c.profile.boundaries} max={4000} />}
      >
        <Textarea
          id="p-bounds"
          value={c.profile.boundaries}
          maxLength={4000}
          onChange={(e) => patch((d) => void (d.profile.boundaries = e.target.value))}
        />
      </Field>
    </div>
  );
}

const TONES = [
  { v: 'neutral', l: 'Neutral' },
  { v: 'cercano', l: 'Cercano' },
  { v: 'formal', l: 'Formal' },
  { v: 'tecnico', l: 'Técnico' },
] as const;

export function PersonalityPanel({ c, patch }: { c: AgentConfig; patch: Patch }) {
  const [rule, setRule] = useState('');
  const p = c.personality;
  const addRule = () => {
    const r = rule.trim();
    if (!r || p.rules.length >= 20) return;
    patch((d) => void d.personality.rules.push(r.slice(0, 300)));
    setRule('');
  };
  return (
    <div className="flex flex-col gap-8">
      <Notice>
        Los controles se traducen en instrucciones explícitas dentro del prompt de sistema. Revisa
        el resultado en
        <strong> Vista previa del prompt</strong>.
      </Notice>
      <Field label="Tono" htmlFor="tone">
        <Select
          id="tone"
          value={p.tone}
          onChange={(e) =>
            patch(
              (d) =>
                void (d.personality.tone = e.target.value as AgentConfig['personality']['tone']),
            )
          }
        >
          {TONES.map((t) => (
            <option key={t.v} value={t.v}>
              {t.l}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-8 md:grid-cols-2">
        <Slider
          id="verbosity"
          label="Extensión"
          value={p.verbosity}
          low="Breve"
          high="Detallada"
          onChange={(v) => patch((d) => void (d.personality.verbosity = v))}
        />
        <Slider
          id="formality"
          label="Formalidad"
          value={p.formality}
          low="Informal"
          high="Formal"
          onChange={(v) => patch((d) => void (d.personality.formality = v))}
        />
        <Slider
          id="warmth"
          label="Calidez"
          value={p.warmth}
          low="Sobria"
          high="Cálida"
          onChange={(v) => patch((d) => void (d.personality.warmth = v))}
        />
        <Slider
          id="directness"
          label="Enfoque"
          value={p.directness}
          low="Exploratorio"
          high="Directo"
          onChange={(v) => patch((d) => void (d.personality.directness = v))}
        />
      </div>
      <div className="flex flex-col gap-3">
        <Field
          label="Reglas de estilo"
          htmlFor="rule-new"
          hint={`${p.rules.length} de 20. Cada regla se incluye literalmente.`}
        >
          <div className="flex gap-2">
            <Input
              id="rule-new"
              value={rule}
              maxLength={300}
              onChange={(e) => setRule(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addRule();
                }
              }}
              placeholder="Ejemplo: cita la fuente cuando la tengas."
            />
            <Button
              onClick={addRule}
              disabled={!rule.trim() || p.rules.length >= 20}
              icon={<Plus className="size-4" aria-hidden />}
            >
              Agregar
            </Button>
          </div>
        </Field>
        {p.rules.length > 0 && (
          <ul className="divide-y divide-line border-y border-line">
            {p.rules.map((r, i) => (
              <li key={`${i}-${r}`} className="flex items-start gap-3 py-2.5">
                <span className="flex-1 text-label">{r}</span>
                <button
                  onClick={() => patch((d) => void d.personality.rules.splice(i, 1))}
                  aria-label={`Quitar regla: ${r}`}
                  className="p-1 text-ink-subtle hover:text-danger"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function ModelPanel({
  c,
  patch,
  providers,
  models,
  canSeeProviders,
}: {
  c: AgentConfig;
  patch: Patch;
  providers: ProviderDTO[] | undefined;
  models: ModelDTO[] | undefined;
  canSeeProviders: boolean;
}) {
  if (!canSeeProviders)
    return <Notice>Tu rol no permite ver los proveedores del workspace.</Notice>;
  const available = (providers ?? []).filter((p) => p.enabled || p.id === c.model.providerId);
  const providerModels = (models ?? []).filter(
    (m) => m.providerId === c.model.providerId && (m.enabled || m.modelId === c.model.model),
  );
  const selected = providerModels.find((m) => m.modelId === c.model.model);
  const provider = providers?.find((p) => p.id === c.model.providerId);

  return (
    <div className="flex flex-col gap-6">
      {available.length === 0 && (
        <Notice tone="warning">
          No hay proveedores habilitados.{' '}
          <Link href="/models" className="text-accent underline">
            Configura uno en Model Hub
          </Link>
          .
        </Notice>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <Field
          label="Proveedor"
          htmlFor="m-provider"
          hint={
            provider?.simulated
              ? 'Proveedor simulado: respuestas deterministas, sin red.'
              : undefined
          }
        >
          <Select
            id="m-provider"
            value={c.model.providerId ?? ''}
            onChange={(e) =>
              patch((d) => {
                d.model.providerId = e.target.value || null;
                d.model.model = null;
              })
            }
          >
            <option value="">Sin seleccionar</option>
            {available.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.simulated && !/simulad|mock/i.test(p.name) ? ' (simulado)' : ''}
                {!p.enabled ? ' (deshabilitado)' : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Modelo"
          htmlFor="m-model"
          hint={
            c.model.providerId && providerModels.length === 0
              ? 'Este proveedor no tiene modelos en el catálogo. Impórtalos en Model Hub.'
              : undefined
          }
        >
          <Select
            id="m-model"
            value={c.model.model ?? ''}
            disabled={!c.model.providerId}
            onChange={(e) => patch((d) => void (d.model.model = e.target.value || null))}
          >
            <option value="">Sin seleccionar</option>
            {providerModels.map((m) => (
              <option key={m.id} value={m.modelId}>
                {m.displayName}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {selected && (
        <div className="flex flex-wrap gap-2">
          {selected.capabilities.streaming && <Tag>Streaming</Tag>}
          {selected.capabilities.vision && <Tag>Visión</Tag>}
          {selected.capabilities.toolCalling && <Tag>Herramientas</Tag>}
          {selected.contextWindow && (
            <Tag>Contexto {formatNumber(selected.contextWindow)} tokens</Tag>
          )}
          <Tag tone={selected.pricing ? 'neutral' : 'warning'}>
            {selected.pricing
              ? `US$${selected.pricing.inputPerMTokUsd} / US$${selected.pricing.outputPerMTokUsd} por millón`
              : 'Sin tarifa declarada'}
          </Tag>
          <Tag>{selected.source === 'detected' ? 'Detectado' : 'Declarado'}</Tag>
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-3">
        <Field
          label="Temperatura"
          htmlFor="m-temp"
          hint="Vacío usa el valor por defecto del proveedor."
        >
          <NumberInput
            id="m-temp"
            min={0}
            max={2}
            step={0.1}
            allowEmpty
            value={c.model.temperature}
            onCommit={(v) => patch((d) => void (d.model.temperature = v))}
          />
        </Field>
        <Field label="Máximo de tokens de salida" htmlFor="m-max" hint="Entre 16 y 64.000.">
          <NumberInput
            id="m-max"
            min={16}
            max={64000}
            integer
            value={c.model.maxOutputTokens}
            onCommit={(v) => patch((d) => void (d.model.maxOutputTokens = v ?? 1024))}
          />
        </Field>
        <Field
          label="Presupuesto de contexto"
          htmlFor="m-ctx"
          hint="Tokens estimados para instrucciones e historial."
        >
          <NumberInput
            id="m-ctx"
            min={1000}
            max={1000000}
            step={500}
            integer
            value={c.model.contextBudgetTokens}
            onCommit={(v) => patch((d) => void (d.model.contextBudgetTokens = v ?? 8000))}
          />
        </Field>
      </div>
      <Field
        label="Tiempo máximo por ejecución (segundos)"
        htmlFor="m-timeout"
        hint="Vacío usa el máximo de la plataforma. Nunca puede superarlo."
      >
        <NumberInput
          id="m-timeout"
          min={5}
          max={900}
          integer
          allowEmpty
          className="md:w-48"
          value={c.limits.runTimeoutMs === null ? null : Math.round(c.limits.runTimeoutMs / 1000)}
          onCommit={(v) =>
            patch((d) => void (d.limits.runTimeoutMs = v === null ? null : v * 1000))
          }
        />
      </Field>
    </div>
  );
}

export function InstructionsPanel({ c, patch }: { c: AgentConfig; patch: Patch }) {
  return (
    <div className="flex flex-col gap-4">
      <Notice>
        Se añaden después de la política de la plataforma, la identidad y la personalidad. Los
        mensajes de los usuarios nunca se mezclan con estas instrucciones.
      </Notice>
      <Field
        label="Instrucciones de sistema"
        htmlFor="i-system"
        aside={<Count value={c.instructions.system} max={20000} />}
      >
        <Textarea
          id="i-system"
          value={c.instructions.system}
          maxLength={20000}
          className="min-h-80 font-mono text-[0.8125rem]"
          onChange={(e) => patch((d) => void (d.instructions.system = e.target.value))}
        />
      </Field>
    </div>
  );
}

export function MemoryPanel({ c, patch }: { c: AgentConfig; patch: Patch }) {
  return (
    <div className="flex flex-col gap-6">
      <Field
        label="Mensajes recientes en contexto"
        htmlFor="mem-st"
        hint="Memoria de corto plazo: últimos mensajes de la conversación que se envían al modelo (0 a 100), siempre dentro del presupuesto de contexto."
      >
        <NumberInput
          id="mem-st"
          min={0}
          max={100}
          integer
          className="md:w-48"
          value={c.memory.shortTermMessages}
          onCommit={(v) => patch((d) => void (d.memory.shortTermMessages = v ?? 20))}
        />
      </Field>
      <Notice>
        La memoria de largo plazo (hechos aprobados, con procedencia y expiración) llega en la Fase
        2.
      </Notice>
    </div>
  );
}

export function PhasePanel({ phase, title, body }: { phase: string; title: string; body: string }) {
  return (
    <div className="flex flex-col items-start gap-3 border border-dashed border-line px-6 py-10">
      <Tag tone="info">{phase}</Tag>
      <p className="text-section font-light">{title}</p>
      <p className="max-w-prose text-ink-muted">{body}</p>
    </div>
  );
}

export function AppearancePanel({ c, patch }: { c: AgentConfig; patch: Patch }) {
  const preview = (c.appearance.initials || c.profile.name.slice(0, 2)).toUpperCase();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-end gap-6">
        <span
          aria-hidden
          className="flex size-16 items-center justify-center border border-brand/70 bg-accent-soft text-section text-accent"
        >
          {preview}
        </span>
        <Field
          label="Iniciales"
          htmlFor="ap-initials"
          hint="Hasta 3 caracteres. Vacío usa las dos primeras letras del nombre."
        >
          <Input
            id="ap-initials"
            value={c.appearance.initials}
            maxLength={3}
            className="w-28 font-mono uppercase"
            onChange={(e) =>
              patch((d) => void (d.appearance.initials = e.target.value.toUpperCase()))
            }
          />
        </Field>
      </div>
      <Notice>
        Avatar visual y voz se configuran en la Fase 5, con un proveedor autorizado y su coste
        visible.
      </Notice>
    </div>
  );
}

/**
 * Campo numérico que permite escribir libremente y confirma (acotado al rango) al
 * salir del campo o con Enter, en vez de corregir en cada pulsación.
 */
function NumberInput({
  id,
  value,
  min,
  max,
  step,
  integer,
  allowEmpty,
  className,
  onCommit,
}: {
  id: string;
  value: number | null;
  min: number;
  max: number;
  step?: number;
  integer?: boolean;
  allowEmpty?: boolean;
  className?: string;
  onCommit: (v: number | null) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (value === null ? '' : String(value));
  const commit = () => {
    if (text === null) return;
    const raw = text.trim();
    setText(null);
    if (raw === '') {
      onCommit(allowEmpty ? null : value);
      return;
    }
    let n = Number(raw.replace(',', '.'));
    if (!Number.isFinite(n)) return;
    if (integer) n = Math.round(n);
    onCommit(Math.min(max, Math.max(min, n)));
  };
  return (
    <Input
      id={id}
      type="number"
      inputMode={integer ? 'numeric' : 'decimal'}
      min={min}
      max={max}
      step={step ?? (integer ? 1 : 'any')}
      className={className}
      value={shown}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        }
      }}
    />
  );
}
