# PROMPT MAESTRO — LISA · Intelligence Systems
**NXRU · Living Intelligence & Systems Architecture**  
Especificación de producto, desarrollo, seguridad, diseño y validación para Claude Code.

## 0. Encargo y modo de trabajo

Actúa como arquitecto de software senior, líder técnico full-stack, diseñador de producto, especialista en sistemas de IA, ingeniero de seguridad, QA y DevOps. Tu misión es construir **LISA**, una plataforma privada, modular, self-hosted y multiagente que será la infraestructura central de inteligencia de NXRU. No estás creando un chatbot aislado ni un dashboard ficticio. Debes entregar software funcional y verificable, con arquitectura extensible, documentación y pruebas.

Trabaja sobre el repositorio abierto. Antes de tocar código:
1. Lee `CLAUDE.md`, `AGENTS.md` si existe, instrucciones locales, archivos de configuración, estado Git, README, esquemas y pruebas.
2. Revisa el `lisa.md` que te entregué o `docs/STYLE_REFERENCE_ORIGINAL.md`. Es una **referencia visual**, no un requisito funcional ni una autorización para clonar Ori/Radiant. Adapta la estética a una interfaz original de LISA. En caso de conflicto, prevalece este prompt y `docs/LISA_DESIGN.md`.
3. Si existe `brand/`, inspecciona los tres PNG de identidad para utilizarlos como activos propios, no como referencia para redibujarlos. Si faltan, señala qué archivos faltan y usa un wordmark textual temporal, explícitamente marcado.
4. Enumera las skills, herramientas y MCP que ya estén disponibles. Lee los SKILL.md aplicables. Usa las skills locales de LISA que acompañan este encargo o crea su equivalente en `.claude/skills/` si faltan. No supongas que terceros están instalados; no descargues skills ni concedas permisos sin autorización.
5. Revisa versiones de runtime, gestor de paquetes y dependencias existentes. Conserva el stack compatible; registra cualquier desviación mediante ADR. Consulta documentación oficial cuando una API sea incierta. No inventes funciones, SDK ni modelos.
6. Presenta un diagnóstico corto, riesgos, decisiones y plan de fases con criterios verificables. Después implementa la primera base funcional en el entorno local; no te limites a redactar el plan. Continúa por incrementos coherentes y valida cada uno. Si hay repositorio existente, no lo reemplaces ni migres destructivamente sin aprobación.
7. No borres trabajo previo, no uses reset/force-push, no toques main directamente si hay ramas protegidas, no publiques datos, no despliegues a producción, no generes costes ni configures servicios externos con acciones reales sin autorización explícita. Para tareas locales reversibles y tests, actúa sin pedir confirmación repetidamente.
8. Trabaja con datos de prueba claramente etiquetados. No simules funcionalidad de producción ni digas que algo funciona si no lo verificaste. Si un proveedor real no tiene credenciales, deja el adaptador verificable mediante mock/test, documenta el bloqueo y separa ese resultado de pruebas reales.
9. Mantén un registro de decisiones, pendientes y evidencia en `docs/STATUS.md`, `docs/ROADMAP.md` y `docs/adr/`. No repitas el contexto entero en cada respuesta. Al cerrar un incremento, entrega archivos modificados, pruebas ejecutadas con resultados, fallos conocidos, riesgos, comandos de reproducción y siguiente prioridad.

### Disciplina de skills

- Arquitectura: `lisa-architecture` antes de cambios de límites, modelo de datos o integración.
- Producto/UI: `lisa-design` para componentes, páginas y revisión visual.
- Agentes/modelos: `lisa-agent-runtime` antes de providers, orquestación, memoria y evaluación.
- Seguridad: `lisa-security` para auth, permisos, secretos, herramientas y exposición de red.
- Datos: `lisa-data` antes de migraciones, RAG y aislamiento.
- QA: `lisa-quality` para pruebas y Definition of Done.
- Infraestructura: `lisa-ops` para Docker, despliegue, observabilidad y respaldos.
- Entrega: `lisa-delivery` para revisión de cada fase y documentación.
Si solo tienes este Markdown, crea cada skill con un SKILL.md conciso y una descripción de cuándo aplicarla, basado en sus responsabilidades y en este documento. Mantén las instrucciones permanentes en CLAUDE.md, no en memorias personales ni en un prompt gigante que deba repetirse en cada sesión. Si tu entorno admite subagentes y el usuario autoriza su uso, emplea revisores independientes para arquitectura, seguridad, QA y diseño; la responsabilidad de integración sigue siendo del agente principal.

## 1. Visión del producto

**LISA es la plataforma central donde se crean y administran identidades, agentes y sistemas de IA**. Debe poder operar sin ABI, LIA u otros personajes específicos: esas identidades serán configuraciones y recursos creados dentro de LISA, no constantes hardcodeadas en el motor.

Objetivos:
- Crear agentes por configuración: identidad, personalidad, objetivos, modelos, permisos, voz, memoria, apariencia, herramientas y conocimiento.
- Independizar cada agente de un proveedor concreto de IA: cambiar el modelo manteniendo los datos propios, sin garantizar respuestas idénticas.
- Ofrecer una API única y segura a cualquier aplicación NXRU. ABI Desktop y ABI Launcher serán clientes externos, no nuevos backends independientes.
- Gestionar conversaciones, memoria controlada, documentos/RAG, herramientas, ejecución multimodal, equipos y tareas de varios agentes.
- Experimentar y evaluar prompts, modelos y comportamientos antes de publicar versiones.
- Administrar credenciales, costos, latencias, cuotas, trazabilidad, aprobaciones y auditoría desde un panel privado.
- Permitir un despliegue inicial en un VPS Linux sin GPU; usar APIs externas o endpoints de modelos remotos. El PC local con Ollama podrá conectarse mediante una red privada autorizada.
- Diseñar para crecimiento gradual. La primera entrega debe funcionar de verdad con una arquitectura sencilla, sin microservicios por moda.

**No es:** una clonación de un producto existente, un entrenamiento de modelos fundacionales, una conciencia artificial, una herramienta de administración remota sin límites, ni un reemplazo de ARKFLOW/SENTINEL.

## 2. Integración con el ecosistema NXRU

| Sistema | Acuerdo de responsabilidad |
|---|---|
| LISA | Inteligencia, agentes, memoria, RAG, decisiones y herramientas autorizadas. Integra el módulo CORTEX de gestión de modelos. |
| ABI Desktop / ABI Launcher | Interfaces y voz; consumen sesiones, streaming y eventos mediante API. |
| LIA, ISA, SOI, NIS | Perfiles de agentes configurables; la propiedad y las herramientas son independientes. |
| ARKFLOW | Ejecuta automatizaciones y respaldos reales; LISA solicita tareas tipadas y recibe resultados, sin implementar un motor paralelo. |
| SENTINEL | Fuente autorizada de telemetría y alertas; LISA no reemplaza su monitoreo. |
| AXIOM | Gestión de proyectos y tareas autorizadas. |
| CAPITAL | Datos financieros solo mediante permisos explícitos, preferiblemente lectura mínima. |
| ATLAS | Fuente opcional de conocimiento; no asumir que existe aún. |
| IDENTITY | Futuro proveedor central de autenticación, compatible por OIDC cuando esté disponible. |

Construir adaptadores de integración independientes. Si un sistema externo todavía no existe, crear contrato, implementación mock etiquetada y ejemplo; jamás inventar endpoints actuales ni pedir credenciales en UI pública.

## 3. Capacidades y módulos

### 3.1 Control Center
Panel con salud del motor, agents publicados, ejecuciones, accesos, costos desglosados, errores, proveedores disponibles y alertas. Métricas calculadas de datos reales, período seleccionable, estados empty/loading/error. Navegación clara y búsqueda. Nada de KPI inventados.

### 3.2 Agent Studio
CRUD de agentes, duplicación, archivado, edición borrador y publicación explícita. Configuración:
- nombre, slug, descripción, propósito, instrucciones de sistema, idioma, identidad y límites;
- personalidad configurable mediante parámetros y reglas, tono, longitud, estilo de comunicación; sliders opcionales con una traducción determinista y validable a instrucciones; no prometer resultados exactos;
- modelo principal, fallback autorizados, temperatura y límites solo cuando soportados, contexto máximo, respuesta estructurada;
- memoria privada, compartida con ACL y opción de no almacenar; ámbitos de conocimiento;
- herramientas permitidas, máximo de iteraciones, costo, timeout, aprobaciones;
- avatar, configuración de voz, idioma/estilo, assets y estados visuales;
- tags, versiones inmutables, historial, diff, rollback y preview antes de activar.
Agent config versionada y publicada de manera atómica. Cada ejecución guarda la versión exacta de configuración y modelo seleccionados. No guardar claves de proveedor dentro del agente. Incluir plantillas opcionales ABI, LIA, ISA, SOI y NIS con permisos seguros; no activar tareas automáticas ni acceso sensible sin autorización.

### 3.3 Model Hub
Catálogo y adaptadores para Gemini, Anthropic, OpenAI, endpoint compatible OpenAI y Ollama, progresivos. Empezar con un proveedor real configurable + mock de test local y contrato listo para expandir. Capacidades declaradas por modelo: texto, vision, audio, structured output, tool calling, streaming, embeddings y límites. No asumir equivalencia entre proveedores.
- Probar conexión con petición acotada y confirmación si genera gasto; modelos detectados por API o declarados de forma transparente.
- Credenciales referenciadas de forma cifrada; nunca entregar al frontend.
- Routing por capacidades, políticas, presupuesto, privacidad y disponibilidad; fallback opt-in y trazable, no enviar datos a otro proveedor automáticamente si no está permitido.
- Cancelación, timeout, rate limit, reintentos con jitter solo para fallos transitorios y circuit breaker básico.
- Registrar tokens, latencia y costo estimado con tarifas versionadas y fecha; no inventar valores si no se conocen. Límites por agente/usuario/workspace.

### 3.4 Conversation & Memory
Chat por agente, sesiones archivables, historial paginado, regeneración ramificada opcional, cancelación de streaming, carga de adjuntos permitidos, exportación y eliminación.
- Context builder determinista: políticas de sistema, configuración publicada, mensajes recientes, memoria recuperada relevante y documentos autorizados; controlar presupuesto de contexto. Roles de instrucciones separados de datos no confiables; nunca tratar documentos o salida de herramientas como instrucciones privilegiadas.
- Memoria de corto plazo, episódica, semántica y procedimental, con origen, timestamp, confianza, alcance, expiración y revisión.
- Propuestas de memoria editable por usuario; opt-in para información sensible; no registrar secretos o contenido excluido. Escritura con consentimiento y ACL, deduplicación y borrado verificable. Resumen de contexto no equivale a reentrenamiento.
- Permitir memoria por identidad, por sesión y recursos compartidos explícitos. Mostrar los fragmentos usados para el contexto y control de retención.

### 3.5 Knowledge Hub (RAG)
Colecciones con ACL, documentos y versiones, metadata, cargas y conectores autorizados. Procesamiento asíncrono por worker: extracción segura de texto, segmentación, embeddings, indexación, búsqueda híbrida, citas con página/fragmento y evaluación de recuperación.
- MVP: TXT/MD/PDF textuales con validación de tamaño/MIME, sin ejecutar macros ni archivos, almacenamiento aislado; OCR fase posterior.
- No asumas que PDF escaneado contiene texto. Mostrar estados de ingestión, error y reintento.
- PostgreSQL + pgvector con dimensión de embedding declarada por colección, provider y modelo versionados; no mezclar vectores incompatibles. Cambiar embedding exige reindexado explícito.
- Filtrar permisos antes de devolver resultados y antes de incluirlos en prompt, no solo en UI. Mecanismos de borrado de chunks/embeddings y eliminación según política.
- Citas verificables y distinguir no encontrado de respuesta generada; no fabricar evidencia.

### 3.6 Tool Registry & Integrations
Herramientas definidas por JSON Schema, scopes, tipos de riesgo, timeout, límites, validación de entrada/salida y reglas de destino. Contratos de ejecución tipados. UI de permisos y prueba en entorno aislado.
- Tipos: lectura de API, búsqueda autorizada, cálculo, documentos, webhooks, conexión a NXRU y proveedores externos.
- Clasificar read-only, reversible y de alto impacto. Solo las aprobadas por policy pueden ejecutarse; toda acción externa que escribe, elimina, envía datos, ejecuta comandos, cambia producción o implica gastos requiere autorización adecuada, normalmente aprobación humana explícita.
- Validación SSRF y egress allowlist, evitar URLs internas/arbitrarias, rebinding, redirect inseguro y metadatos cloud.
- No permitir shell libre, acceso directo al socket Docker, ejecución arbitraria de código del LLM ni credenciales completas entregadas al modelo. Si se añade sandbox después, separarlo con red/FS/CPU/memoria restringidos y aprobación.
- Idempotency key y correlación por acción; nunca repetir operaciones no idempotentes por un fallo ambiguo.

### 3.7 Agent Orchestration
Equipos de agentes, coordinador y colaboradores, delegación con contratos, dependencias, resultados estructurados y evaluación.
- Primero ejecución simple bien acotada de uno o varios pasos, después DAG y paralelismo. No delegación infinita.
- Máquina de estados persistente para Runs/Steps/ToolCalls/Approvals: queued, running, waiting_approval, succeeded, failed, cancelled, timed_out. Reanudación tras reinicio y lease/heartbeat para workers.
- Máximo de pasos, profundidad, fanout, tiempo, costo y concurrencia. Los permisos efectivos son la intersección de workspace, usuario, agente, herramienta y autorización por ejecución. Un delegado no recibe más permisos que el delegador.
- Cancelación cooperativa, timeout total, reintentos idempotentes y reconciliación para efectos externos. Cada step deja input/output redacted, estado, duration, trace ID y error clasificado.
- Human-in-the-loop con solicitud de aprobación visible, acción exacta, destino, alcance, datos necesarios, caducidad, aprobar/rechazar una vez, auditoría; evitar aprobar decisiones de forma genérica.
- Scheduling/eventos en fase posterior via ARKFLOW o scheduler acotado; no actividad autónoma por defecto.

### 3.8 Voice & Avatar
Separar adaptadores STT, TTS y recursos visuales del runtime cognitivo. ElevenLabs será opción TTS; no asumir suscripción disponible, almacenar voice ID y configuración soportada; audio generado puede implicar coste. Implementar interfaz y pruebas, y conectar proveedor real cuando haya credencial. Voz, audio y archivos personales solo se procesan conforme a permisos y retención. No clonar voces reales sin autorización.
- Eventos de expresión del avatar definidos como datos, no interpretados como emociones reales. Estados: idle, listening, thinking, speaking, tool_running, waiting_approval, error.
- API de streaming audio/texto compatible con clientes. Clientes deben tolerar desconexión, cancelar y recuperar sesión sin duplicar mensajes.

### 3.9 Labs, Prompts y Evaluaciones
Playground de modelos/agentes, comparación lado a lado, datasets versionados, prompts con historial y parámetros, pruebas de regresión y evaluación reproducible.
- Métricas: exactitud cuando haya verdad de referencia, validez de JSON, fidelidad de citas, éxito de herramientas, latencia, token/costo, errores, refusals y seguridad.
- Comparar misma entrada/config cuando sea razonable; no presentar evaluación subjetiva como verdad. Guardar run, modelo, fecha, dataset y criterios.
- Evaluaciones manuales, feedback de usuario y propuestas de mejora de prompts/memoria revisables. No modificación de personalidad ni autoaprendizaje irreversible sin aceptación.
- Publicación con gate de evaluaciones y rollback. Datos de producción desidentificados o excluidos.

### 3.10 Developer & Admin
API REST /v1, OpenAPI, documentación y ejemplos TypeScript. API keys por cliente con scopes, expiración, hash server-side y rotación; tokens de corta vida para sesiones. Webhooks firmados, timestamp y protección contra replay. SSE para streaming (preferido al inicio); WebSockets solo donde justificado. Consola de usuarios, workspaces, RBAC, auditoría, retención, cuotas, configuraciones de seguridad y salud.

## 4. Arquitectura técnica propuesta

VPS objetivo orientativo: Linux, 8 vCPU / 24 GB RAM / 300 GB SSD. Es compartido con otras aplicaciones; reserva capacidad y establece límites medidos. No ejecutar LLMs grandes en CPU del VPS como requisito. MVP para carga privada, escalable mediante workers.

**Stack propuesto**, no rígido ante un proyecto existente:
- Monorepo TypeScript con pnpm workspaces (Turborepo solo si aporta).
- Web: Next.js + React + TypeScript strict, Tailwind CSS, componentes accesibles (Radix/shadcn sin estilo por defecto si se usa), formularios validados, TanStack Query según necesidad.
- API: Fastify, Zod o validador compatible, contratos OpenAPI, servicios de dominio modular.
- Motor: procesos worker Node.js, Redis + BullMQ como cola inicial. PostgreSQL es fuente de verdad de tareas y eventos; Redis no sustituye persistencia durable. Outbox/inbox o mecanismo equivalente para coherencia. Evaluar Temporal únicamente cuando los requisitos de orquestación durable lo justifiquen.
- Datos: PostgreSQL + pgvector, ORM/migraciones (Drizzle o Prisma con elección documentada). Si se usa Supabase, aplicar sus políticas y claves de forma correcta; no mezclar ORMs ni auth sin razón.
- Storage: filesystem aislado para dev o S3-compatible/MinIO para producción opcional. Metadatos y ACL en base de datos. Evitar almacenamiento público de archivos.
- Auth: proveedor/librería madura compatible con sesiones seguras y futura OIDC. MVP privado, registro público deshabilitado; bootstrap admin seguro. MFA antes de acceso público. No implementar primitivas criptográficas propias.
- Providers: interfaces propias pequeñas y SDKs oficiales/comprobados; API server-side. Secrets cifrados con AEAD mediante biblioteca estándar y clave maestra fuera de DB; plan de rotación.
- Observabilidad: logging estructurado redacted, métricas, trazas correlacionadas; health/readiness internos y Prometheus/OpenTelemetry cuando corresponda.
- Infra: Docker Compose, reverse proxy Caddy/Nginx según entorno, TLS, backups externos, CI GitHub Actions. Despliegue reversible, sin docker socket expuesto ni puertos de DB/Redis públicos.

Estructura orientativa:
```text
apps/
  web/             # Panel y experiencia de usuario
  api/             # Auth, API REST, SSE, controllers
  worker/          # Ingesta, ejecuciones, jobs y reconciliación
packages/
  domain/          # Tipos, entidades, policy, reglas de negocio
  contracts/       # API DTOs, schemas, versionado y eventos
  db/              # Esquemas, consultas, migraciones
  runtime/         # Context builder, orchestration, tool runner
  providers/       # Adaptadores: LLM, embeddings, voz y storage
  ui/              # Tokens y componentes de LISA
  config/          # Validación de configuración
  testing/         # Factories, mock provider y fixtures
infra/             # Dockerfiles, compose, proxy, scripts controlados
docs/              # ROADMAP, STATUS, ADR, diseño, API, seguridad
brand/             # Originales del isotipo y wordmark
.claude/skills/    # Skills de implementación
CLAUDE.md
.env.example
```
No ejecutar procesos innecesarios; compartir PostgreSQL solo si hay separación segura por roles/base de datos. Aislar CI/test de producción.

### Límites e interfaces
Separar domain de infraestructura; servicios puros verificables, repositorios y adaptadores. El frontend jamás consulta secretos ni ejecuta tools. DTO distintos de entidades ORM. Timestamps UTC en DB, presentación por zona IANA (preferir America/Santiago como valor configurable). IDs estables, cursor pagination, errores tipados y código de correlación; validación de entrada y salida.

### Esquema lógico inicial
No crear todas las tablas hasta necesitarlas. Cada entidad de negocio tiene workspace_id, constraints y políticas coherentes; ningún ID enviado por cliente acredita propiedad.
- identity: users, workspaces, memberships, sessions, api_keys.
- agents: agents, agent_versions, agent_credentials_refs, agent_tools, agent_knowledge_grants.
- models: providers, provider_credentials, model_catalog, routing_policies, usage_events.
- conversations: conversations, messages, message_parts, attachments, memory_items, memory_grants.
- rag: knowledge_collections, documents, document_versions, chunks, embeddings, index_jobs.
- execution: runs, steps, tool_calls, approvals, run_events, outbox_events, jobs/leases según diseño.
- lab: prompt_templates, prompt_versions, datasets, dataset_cases, evaluations, evaluation_results.
- audit: audit_events, retention_policies, workspace_limits, webhook_subscriptions.
Claves foráneas que impiden relaciones cruzadas entre workspaces, uniques por workspace, índices alineados con queries reales; versionado y auditoría, borrado/archivo por política. RLS deny-by-default si se adopta (incluye workers con rol restringido y pruebas); en otro caso, autorización server-side centralizada y pruebas negativas de todas las consultas. Preferir doble defensa cuando sea razonable. No usar service role para peticiones de usuario.

### API mínima
Contratos iniciales (ajusta nombres, no eliminar garantías):
- GET /v1/health y readiness interno.
- GET/POST /v1/agents, GET/PATCH /v1/agents/:id, POST /v1/agents/:id/publish.
- GET/POST /v1/conversations, GET /v1/conversations/:id/messages.
- POST /v1/conversations/:id/messages crea una ejecución y retorna IDs; GET /v1/runs/:id/events transmite SSE; POST /v1/runs/:id/cancel.
- GET /v1/providers, POST/PATCH credenciales con nunca lectura de secretos.
- GET/POST /v1/knowledge/collections y carga de documentos autorizados.
- GET /v1/runs/:id, GET /v1/runs, GET/POST /v1/approvals/:id/decision.
- GET /v1/usage, GET /v1/audit (admin autorizado).
Versionar schemas y exponer OpenAPI; garantizar autorización, idempotencia, límites, validación, correlación y contratos de error en cada ruta. No incluir endpoints vacíos fingiendo que existen.

## 5. Sistema de diseño obligatorio (adaptación de lisa.md)

Adapta sus principios de negro, tipografía luminosa ligera, densidad cómoda, hairlines, geometría recta y acento único a una experiencia propia de **LISA**. No copies el layout ni los componentes exactos de un sitio propietario, no uses su nombre ni sus assets. No mezcles orange con el burdeos de LISA. En la referencia hay una contradicción entre 0px radius y un ejemplo pill; aquí la regla explícita es rectangular, 0px en controles por defecto, excepción hasta 4px por ergonomía justificada; focus visible obligatorio.

**Paleta inicial** (propuesta ajustable por contraste medido, no tomar un valor de branding como garantía WCAG):
| Token | Hex | Uso |
|---|---|---|
| canvas | #080609 | Fondo global, casi negro |
| surface | #100D12 | Sidebar, paneles y encabezados |
| surface-raised | #19141B | Menús, inspector, filas activas neutras |
| surface-subtle | #211820 | Input y estados de hover |
| border | #342A33 | Separación estructural |
| border-strong | #55414E | Contornos en campos y controles |
| text | #F5F0EB | Marfil primario |
| text-muted | #BAAAB4 | Texto secundario |
| text-subtle | #9A8795 | Metadata (verificar contraste) |
| brand | #A52B56 | Burdeos ABI, marca y algunos fondos |
| action | #C54B75 | Acción/interactivo; ajustar para 4.5:1 |
| accent-bright | #E780A3 | Focus, links y progreso |
| accent-soft | #321923 | Selección tenue |
| info | #8FB4E6 | Informativo |
| warning | #E7B977 | Advertencia |
| danger | #F0808A | Error/destructivo |
| success | #82C9B5 | Confirmación semántica, nunca acento de marca |

- Acción primaria: fondo de contraste probado con texto marfil o casi negro según resultado medido. Acentos limitados, navegación seleccionada discreta. No verde como color corporativo. No halos decorativos generalizados, glassmorphism excesivo, gradientes en cards ni estética de dashboard genérico. Diferencia estados con iconos, texto y color.
- Tipografía: Inter (display/lectura) y Chivo Mono o JetBrains Mono (metadata, logs). Usa sustitutos libres o disponibles; no asumir licencia de TWK Everett/Switzer. Wordmark es el asset, no una fuente que recree el texto. Display de 56–80px solo en landing; dashboard títulos 28–36px, secciones 20–24px, lectura 14–16px, etiquetas 12–13px. No todo en monospace. Densidad cómoda; scale 4px, 8, 12, 16, 24, 32, 48, 64. Respeta zoom 200% y tamaños de objetivo.
- Isotipo: flor Lycoris radiata ascendente, carmesí neuronal. Usar PNG original de brand/lisa-emblem.png como elemento visual prominente (onboarding/login/intro) y wordmark separado en pantalla amplia. Usar variante simple de icono temporal cuando el PNG se pierda a 16px; no alterar los originales. Para app responsive, wordmark "LISA" y símbolo legibles; preservar proporción. El fondo negro de los PNG debe armonizar con el soporte.
- Movimiento: una flor que parece adaptarse (pulsos, filamentos, respiración) en estados seleccionados de ejecución o login. No animación infinita en cada tarjeta. Motion de 120–220ms, prefer-reduced-motion, detener fuera de vista, fallback estático. No afirmar que el PNG ya es una animación. Si se desarrolla animación, usar implementación original optimizada sobre datos de estado reales, nunca simular actividad. No utilizar mascot avatars como decoración permanente.
- Dashboard original, no landing comercial: shell con sidebar colapsable, command/search global, breadcrumbs si ayudan, workspace switcher solo si hay más de uno, menú de usuario, avisos útiles. Tablero asimétrico y datos con contraste, listado de agentes, estado de ejecuciones, actividad y salud. Paginas responsive, tablas con scroll accesible y detalle en móvil; no duplicar información.
- Cada pantalla necesita skeleton/empty/error/success, validación en formulario, foco y teclado, feedback explícito. Ningún control decorativo ni acciones falsas. Formularios complejos con secciones y cambios pendientes; confirmación destructiva.
- Iconografía coherente (Lucide u otra librería que ya use el repo), stroke consistente. No usar emojis como iconos de navegación. No relleno textual. Microcopy en español Chile/neutro por defecto, preparar i18n y preservar términos técnicos.
- Inspiración cyberpunk sobria: interfaz premium de infraestructura de inteligencia, no HUD ilegible, militar ni videojuego. No usar activos de franquicias externas.

### Navegación prevista
Control Center; Agent Studio; Conversations/Playground; Model Hub; Memory; Knowledge; Tools; Teams/Orchestration; Runs/Approvals; Voice & Avatar; Prompt Lab/Evaluations; Usage; Audit; Settings. Mostrar únicamente rutas disponibles por permisos y fase, las futuras pueden documentarse o quedar claramente deshabilitadas con contexto; nunca placeholders interactivos fingiendo funcionalidad.

### Pantalla prioritaria Agent Studio
Header con identidad, estado/versión y acciones Draft/Publish/Test; columna de configuración con tabs Perfil, Modelo, Instrucciones, Memoria, Conocimiento, Herramientas, Voz y Apariencia; inspector con cambios, permisos, errores y límites; playground de chat con contexto, tokens si el proveedor entrega métricas, fuentes y tool calls. Responsive: tabs horizontales scrollables y panel de prueba colapsable. No perder datos al cambiar de tab o salir con draft.

## 6. Seguridad y privacidad obligatorias

Establece un threat model antes de fase de herramientas. Considera: usuario malicioso, acceso entre workspaces, robo de credenciales, inyección de prompts/documentos, SSRF, ejecución abusiva, salida sensible, abuso económico, callbacks falsificados, archivos maliciosos, logs y backups.
- Deny-by-default. Validar autorización server-side por recurso y operación, incluso streaming y descargar archivos. No confiar en client role. Separar admin, editor/desarrollador y viewer; cuentas de servicio scopes mínimos; auditoría de altas, cambios y revocación.
- Autenticación protegida; cookies HttpOnly/Secure/SameSite según diseño, CSRF en operaciones con sesión cookie, rate limits de login, expiración/revocación, MFA para exposición pública, seguridad de headers/CSP/CORS específico y no comodines con credenciales.
- Secretos solo server-side, claves de configuración nunca en Git ni logs, .env.example sin credenciales, validación de configuración. Cifrado AEAD con versionado de claves, ámbito e integridad, rotación y backup de claves fuera de DB. Hash de API keys/tokens cuando posible. No permitir recuperar credencial en UI, solo reemplazar.
- Los datos de usuarios/documentos, respuestas de modelo y herramientas son no confiables; los permisos no dependen de lo que diga el LLM. Los system prompts no son una frontera de seguridad. Separar propuestas de ejecución y política; sanitizar render Markdown/links/XSS. No exponer razonamiento interno de proveedores; mostrar resumen operativo y pasos reales.
- Quotas por workspace/agente/usuario; budgets y circuit breaker. Cortar ejecuciones que excedan límites; costo debe mostrarse como estimación o desconocido.
- PII y contenido sensible: minimización, scopes por provider, consentimiento/retención, enmascarado de logs y trazas, exportación/borrado verificado. Meter secretos en memoria está prohibido. No indexar archivos no autorizados.
- Integridad de logs: eventos append-only por aplicación, acceso limitado, correlación y retención; no prometer inmutabilidad absoluta si DB admin aún puede modificarlos.
- Despliegue: contenedores non-root, dependencias pinneadas con lockfile, secretos fuera de imagen, mínimos privilegios, solo proxy público, no exponer PostgreSQL/Redis ni Docker socket, TLS real. Escaneo de dependencias y secretos, tratar vulnerabilidades críticas antes de liberar.
- Respaldos cifrados externos y prueba periódica de restauración; documentar RPO/RTO objetivos y medirlos. No confundir backup exitoso con restauración probada. Integrar ARKFLOW cuando esté disponible.
- No publicar credenciales, claves demo ni administración abierta. Si una prueba necesita credenciales reales, pide solo que el usuario las configure localmente, nunca que las pegue en chat.

## 7. Fases y criterios de salida

**Fase 0 — Discovery y fundamento.** Inspección repo, docs, ADR, diseño de rutas y componentes, modelo amenaza, contratos, monorepo/stack, tooling, lint/typecheck/test/build/CI, compose dev aislado, env example. Criterio: arranque local reproducible, health, pipeline verde y especificación coherente.

**Fase 1 — Vertical slice real.** Auth privado + workspace + RBAC mínimo + migraciones; web shell y branding; Agent Studio CRUD/draft/publish; Provider Hub con mock explícito y un adaptador real configurado; conversaciones, runtime básico y streaming real, persistencia historial, cancelación, presupuesto limitado y redacted logging. Criterio: usuario autorizado crea agente, publica, chatea, ve salida y recarga para recuperar historial; otro workspace no puede acceder; mock funciona sin secretos; proveedor real solo se declara verificado si fue probado y autorizado.

**Fase 2 — Memoria y RAG.** Memory CRUD y políticas; ingestión de documentos/worker, indexación, embeddings, recuperación, citas, ACL y borrado. Criterio: pregunta con evidencia real, aislamiento negativo de colecciones, fallo de ingestión visible, eliminación de documento elimina acceso a sus chunks.

**Fase 3 — Herramientas y ejecuciones durables.** Tool registry, validación, scopes, aprobaciones, colas, run/step/outbox, retry e idempotencia; integración de lectura mock con SENTINEL y contrato ARKFLOW. Criterio: lectura permitida, escritura detenida sin aprobación, rechazo no ejecuta, reinicio conserva estado, cancelación y duplicados controlados, SSRF negado.

**Fase 4 — Multiagente y modelos.** Teams/DAG, rutas, límites, fallbacks con consentimiento, provider catalog ampliado; trazas operativas y costos. Criterio: equipo de dos agentes produce resultado estructurado, no escalamiento de scopes, límites de fanout/depth, fallback no filtra datos fuera de policy.

**Fase 5 — Lab, voz y clientes.** Prompt Lab, datasets/evals, feedback, versiones y gates, voz/STT/TTS, avatar events, API keys/scopes, SDK ejemplos ABI Desktop/Launcher. Criterio: comparación reproducible, cancelación audio, integración cliente sin almacenar secretos, revocación API key probada.

**Fase 6 — Producción y resistencia.** Harden auth/MFA y red, revisión OWASP/secretos, backups externos y restore drill, health, métricas, alarmas, load tests con presupuesto de recursos y rollback; runbooks. Criterio: tests verdes, sin críticos abiertos, restauración verificada, auditoría y límites documentados, aprobación de despliegue explícita.

No prometer completar todas las fases en un solo turno. Integra incrementos que funcionen. Actualiza roadmap con estados Planned / In progress / Verified / Blocked. Nunca marcar verified sin evidencia. Para primera entrega prioriza Fases 0–1, no construir 15 módulos vacíos ni invertir más tiempo en UI que en el vertical slice.

## 8. Definition of Done y validación

Por cada historia:
- criterios de aceptación observables, dominio/contratos, permisos, pruebas y UI real;
- lint, format check, typecheck, tests unitarios, integración PostgreSQL/Redis aislados, E2E Playwright para flujos críticos, build de producción; comandos exactos según repo;
- tests negativos: IDOR/workspace A vs B, viewer vs admin, stream y archivos protegidos, API keys expiradas, request inválida, prompt injection que intenta ejecutar tool no permitido, SSRF/redirects, aprobación denegada y replays, reintento idempotente, límites de consumo y redaction;
- tests de fallos: provider timeout/429/error, caída de worker, Redis indisponible, cancelación, documentos dañados, memoria degradada, fallback no permitido;
- UX: desktop 1280/1440, tablet 768, móvil 375/390, teclado, foco, zoom, contraste, reduced motion; screenshots y revisión de overflow, labels y estados reales. Revisar el navegador si se dispone, no afirmar que hubo inspección visual si no la hubo;
- validación de migraciones base vacía y upgrade, rollback seguro o forward-fix documentado;
- CI sin secretos reales, roles mínimos; no tests destructivos hacia producción;
- documentación de API, variables, ADR, runbook y limitaciones. Reproducción con comandos verificables.
Prueba local real no equivale a prueba de carga ni producción. Señala resultados y límites honestamente.

## 9. Resultado esperado de la primera sesión

1. Diagnóstico del repo y decisiones técnicas con una ADR inicial.
2. Plan ejecutable Fase 0–1 con criterios de aceptación y ruta de implementación, no un plan tipo marketing.
3. Configuración de reglas permanentes y skills locales, respetando las presentes.
4. Código base local, entorno reproducible y el primer vertical slice funcional, o evidencia concreta de avance/bloqueo si la sesión no alcanza. Nada de módulos falsos.
5. Estado actualizado, pruebas ejecutadas, screenshots si posible, dependencias/credenciales necesarias y pasos para continuar.
6. No despliegues a VPS ni uses credenciales reales sin autorización. Pídeme una decisión solo si afecta costes, datos, seguridad, producción, cambios irreversibles o una preferencia realmente bloqueante.

**Comienza ahora leyendo el repositorio y estos archivos. Diseña y construye LISA como una infraestructura privada de inteligencia, no como una demo.**

### Referencias para Claude Code
- https://code.claude.com/docs/en/overview
- https://code.claude.com/docs/en/skills
- https://code.claude.com/docs/en/memory

Verifica la versión local y los mecanismos disponibles antes de aplicar opciones, skills, MCP o hooks. No es obligatorio instalar servicios externos para comenzar.
