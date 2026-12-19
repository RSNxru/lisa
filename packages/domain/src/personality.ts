import type { Personality } from './agent-config';

/**
 * Traducción DETERMINISTA de los parámetros de personalidad a instrucciones de texto.
 * Misma entrada → mismo texto, siempre. Esto permite testearla, mostrarla en el
 * inspector del Agent Studio ("esto es lo que recibirá el modelo") y versionarla.
 *
 * No promete un comportamiento exacto del modelo: son indicaciones, no garantías.
 */

type Band = 'low' | 'mid' | 'high';

/** Bandas: 0–33 bajo, 34–66 neutro (no se emite instrucción), 67–100 alto. */
export function band(value: number): Band {
  if (value <= 33) return 'low';
  if (value >= 67) return 'high';
  return 'mid';
}

const TONE: Record<Personality['tone'], string | null> = {
  neutral: null,
  cercano: 'Usa un tono cercano y amable, sin perder precisión.',
  formal: 'Usa un tono formal y profesional.',
  tecnico: 'Usa un tono técnico: vocabulario preciso y sin simplificaciones innecesarias.',
};

const SLIDERS: Record<
  'verbosity' | 'formality' | 'warmth' | 'directness',
  Record<Exclude<Band, 'mid'>, string>
> = {
  verbosity: {
    low: 'Responde de forma breve: prioriza lo esencial en pocas frases.',
    high: 'Responde con detalle: explica el razonamiento visible, pasos y matices relevantes.',
  },
  formality: {
    low: 'Puedes usar un registro informal y natural.',
    high: 'Mantén un registro formal; evita coloquialismos.',
  },
  warmth: {
    low: 'Mantén un estilo sobrio y objetivo, sin expresiones emotivas.',
    high: 'Muestra calidez y empatía en la forma de expresarte.',
  },
  directness: {
    low: 'Explora alternativas y matices antes de concluir.',
    high: 'Ve directo al punto: da primero la respuesta o recomendación.',
  },
};

export function personalityToInstructions(p: Personality): string[] {
  const lines: string[] = [];
  const tone = TONE[p.tone];
  if (tone) lines.push(tone);
  for (const key of ['verbosity', 'formality', 'warmth', 'directness'] as const) {
    const b = band(p[key]);
    if (b !== 'mid') lines.push(SLIDERS[key][b]);
  }
  for (const rule of p.rules) {
    const r = rule.trim();
    if (r) lines.push(r);
  }
  return lines;
}
