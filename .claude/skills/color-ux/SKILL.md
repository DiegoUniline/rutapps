---
name: color-ux
description: Experta en color para interfaces de negocio (POS, ERP, apps móviles). Úsala SIEMPRE al elegir, crear, cambiar o revisar colores, paletas, tema claro/oscuro, colores de estado (pagado/pendiente/cancelado) o tokens de color, y al revisar pantallas con texto difícil de leer. Genera la paleta desde la marca con contraste WCAG garantizado y mide la existente con un script; evita paletas «de plantilla».
---

# Color UX — bonito, legible y propio

Una paleta se ve bien en un mockup y falla en caja: un cajero la lee 8 horas, con sol y en pantallas baratas. Los colores de moda (navy con menta, carbón con púrpura) **se ven perfectos y fallan contraste**: `#10B981` con texto blanco da 2.5:1, `#0D99FF` da 3.0:1 (mínimo 4.5:1). Aquí el color se **mide**, no se opina.

## Reglas que no se rompen
1. **Contraste medido, nunca a ojo.** Todo texto ≥ 4.5:1 contra su fondo (≥ 3:1 solo en texto de 24px o más, o negritas de 19px o más, y en bordes de controles). Lo calcula el script; si no lo corriste, no lo afirmes.
2. **Proporción 60-30-10, versión negocio:** 80–90 % neutros (fondos, texto, bordes), marca 5–15 % (navegación, botón principal, selección), acento 0–5 % (una sola cosa que debe llamar la atención). Nada de tarjetas o fondos completos de color.
3. **Estados separados de la marca.** Cuatro estados fijos: éxito (pagado/activo), información (en proceso/enviado), advertencia (pendiente/parcial, **ámbar**) y peligro (cancelado/vencido). Cada uno con `base` (relleno sólido), `-foreground`, `-soft` (fondo de etiqueta) y `-strong` (texto sobre soft y sobre fondo). **Nunca** uses el color de marca como estado. Una marca naranja no puede ser la advertencia.
4. **El color nunca es la única señal.** Estado = color + texto o ícono. Así lo entiende el daltónico (1 de cada 12 hombres) y la impresión en blanco y negro.
5. **Tokens, no valores sueltos.** Los colores viven como variables (`--primary`, `--success-soft`…) en un solo archivo de tema, claro y oscuro. En componentes nunca pongas un hex directo (`bg-[#10B981]`, `text-blue-500`).
6. **Claro y oscuro se diseñan por separado.** En oscuro el fondo no es negro puro, los colores bajan de saturación y los `-strong` se vuelven claros. El generador ya lo hace.

## No parecer «al montón»
- **Parte de la marca del cliente y de su giro**, no de la paleta de moda. Copiar la paleta viral es exactamente verse igual a todos.
- **Neutros teñidos con el tono de la marca** (grises con un 1 % de su color), no el gris frío de plantilla. El generador lo hace solo.
- **Un solo acento**, usado con intención en lo que más importa de la pantalla (el total, el botón de cobrar).
- **Evita los colores por defecto** de Tailwind y shadcn (`#3B82F6`, `#6366F1`, `#8B5CF6`) y el degradado púrpura-azul. El script los detecta.
- La personalidad sale del **tono y de dónde se usa**, no de poner más colores.

## Herramienta: `node .claude/skills/color-ux/scripts/colores.cjs`
| Comando | Para qué |
|---|---|
| `generar --marca '#hex' [--acento '#hex'] --css` | Paleta completa claro y oscuro desde la marca, con todos los pares ≥ 4.5:1. Conserva el color exacto de la marca si alcanza; si no, propone la variante más cercana y lo avisa. |
| `generar --marca '#hex'` | La misma paleta como tabla de contrastes, para mostrársela al dueño. |
| `revisar [--raiz .]` | Lee las variables de color del proyecto (`:root` y `.dark`, en hex, rgb, hsl, oklch, el formato de shadcn y `var()`), mide cada par texto/fondo y avisa de paletas de plantilla y estados que se confunden con la marca. Termina con código 1 si algo falla. |

## Método
1. **Pregunta solo lo que es del negocio:** ¿hay color o logo de marca? Si no hay, propón 2 o 3 tonos según el giro (tabla de abajo) con tu recomendación. No preguntes nada técnico.
2. `generar` con la marca. Muestra al dueño la tabla corta y los avisos (por ejemplo: «con texto blanco el botón no se lee; usa X o texto oscuro»). Una sola decisión por mensaje.
3. Escribe los tokens en el archivo de tema del proyecto (lo aprobado en `sistema-diseno`) y mapea los estados del sistema (pagado, pendiente, cancelado, vencido) a `success/info/warning/danger`.
4. `revisar` hasta 0 fallas. Si el proyecto ya tenía colores, corre `revisar` ANTES de cambiar nada y muestra las fallas reales encontradas.
5. Registra la paleta y su porqué en `docs/sistema-diseno.md` (y una D-XXX si cambia la marca).

## Guía por giro (punto de partida, la marca del cliente manda)
| Giro | Transmite | Base sugerida | Evita |
|---|---|---|---|
| Restaurante / comida | apetito, calidez | terracota, naranja quemado, verde oliva | el azul frío como dominante |
| Finanzas / cobranza | confianza, orden | marino o verde profundo | rojo como marca (choca con «vencido») |
| Farmacia / salud | limpieza, calma | verde azulado, azul medio | verde menta saturado con texto blanco |
| Distribución / ruta | energía, movimiento | marino + un acento cálido | más de un acento |
| Ropa / calzado | estilo | neutros cálidos + un acento de marca | arcoíris por categoría |
| Ferretería / refacciones | fuerza, claridad | grafito + amarillo o naranja de acento | amarillo con texto blanco (1.4:1) |

## Límites honestos
- El script garantiza **legibilidad**; no garantiza belleza. El buen gusto sigue en las reglas de proporción y en no parecer plantilla.
- Mide pares de variables con nombre (`X`/`X-foreground`, `X-strong`/`X-soft`/`background`). Los colores escritos directo en componentes no los ve: búscalos con `grep` y conviértelos en tokens.
- No simula daltonismo; por eso la regla 4 (color + texto o ícono) es obligatoria.
