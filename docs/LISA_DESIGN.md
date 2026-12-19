# LISA — Design System (v0.1, propuesta normativa)
Identidad: **LISA · Intelligence Systems**. Flor neuronal ascendente, inspirada en Lycoris radiata; logo propio de NXRU. Negro, burdeos, magenta contenido y marfil. Tecnológica, misteriosa, adaptable, corporativa.

Inspiración: STYLE_REFERENCE_ORIGINAL.md, entregado por el usuario como referencia estética. La presente revisión prevalece sobre la paleta naranja, textos y elementos de marca originales. La interfaz será original; no reproducir exactamente un sitio propietario. La referencia contiene un ejemplo pill que contradice su geometría recta: en LISA usamos controles rectangulares, 0px por defecto, 4px solo cuando un criterio ergonómico lo justifique. Focus visible obligatorio.

## Assets
- `brand/lisa-lockup.png`: composición horizontal holográfica.
- `brand/lisa-emblem.png`: isotipo carmesí independiente.
- `brand/lisa-wordmark.png`: logotipo y subtítulo.
Los dos assets separados son recreaciones de alta resolución, no recortes idénticos píxel a píxel. No redibujar sin autorización. PNG con fondo negro; no aplicar CSS para invertir. Mostrar sobre una superficie negra o marco negro con proporciones originales; para favicon usar versión temporal simple explícita si el detalle no es legible. No afirmar que están vectorizados ni animados.

## Tokens iniciales
```css
:root {
  --lisa-canvas: #080609;
  --lisa-surface: #100D12;
  --lisa-surface-raised: #19141B;
  --lisa-surface-subtle: #211820;
  --lisa-border: #342A33;
  --lisa-border-strong: #55414E;
  --lisa-text: #F5F0EB;
  --lisa-text-muted: #BAAAB4;
  --lisa-text-subtle: #9A8795;
  --lisa-brand: #A52B56;
  --lisa-action: #C54B75;
  --lisa-accent-bright: #E780A3;
  --lisa-accent-soft: #321923;
  --lisa-info: #8FB4E6;
  --lisa-warning: #E7B977;
  --lisa-danger: #F0808A;
  --lisa-success: #82C9B5;
  --lisa-radius: 0px;
  --lisa-font: Inter, system-ui, sans-serif;
  --lisa-mono: "Chivo Mono", "JetBrains Mono", monospace;
}
```
Verificar contraste de cada uso; algunos colores son de marca, no colores universales de texto. Acento solo en acciones, foco y selección. Reservar éxito/alerta/error para semántica con icono/etiqueta. Evitar verde corporativo. Priorizar contraste WCAG AA con medición real, no asumir cumplimiento por tokens.

## Layout y componentes
- Sidebar original colapsable; navegación por funciones habilitadas real; shell con header, breadcrumbs cuando aporten, perfil y estado real.
- Dashboard de datos: jerarquía tipográfica, tablas limpias, bordes finos, densidad cómoda, pocas cards, sin badges decorativos. Nunca gráficos inventados.
- Agent Studio: configuración editable, tabs con draft, Preview/Playground, permisos, detalles de ejecución; estados de guardado y publicación.
- Inputs, selects, dialogs, menus, tabs, botones: teclado, focus visible, nombres accesibles y contraste. Confirmación para operaciones destructivas.
- Headings de app 28–36px; body 14–16px; sección 20–24px, meta 12–13px; monospace selectivo. Responsive 375/768/1280/1440, zoom 200%.
- Branding holográfico en autenticación/onboarding y logo estático discreto en shell; motion 120–220ms, prefers-reduced-motion y pause fuera de vista. Estados runtime reales pueden cambiar pulso/filamentos en fase posterior.
- Sin pseudo-HUD ilegible, ilustración de franquicia, brillo en todas las cards, clones de Ori/Radiant, naranja de acción, paneles de relleno, cifras ficticias ni controles inertes.

## Revisión obligatoria
Verificar UI en navegador si disponible: capturas desktop/móvil, estados vacíos/de error/loading, keyboard, contraste, overflow, longitud de español y reducción de movimiento. Corregir regresiones de usabilidad antes de cerrar una fase.
