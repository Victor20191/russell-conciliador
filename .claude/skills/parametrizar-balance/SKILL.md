---
name: parametrizar-balance
description: Resolver un balance de comprobación de un cliente que la app no lee bien (borrador descuadrado, cuentas de más o de menos, terceros mal leídos, «no importable»). Usar cuando el usuario trae un archivo de balance que falla en Russell Conciliador, pide parametrizar el balance de un cliente o pregunta si se arregla con parámetro o con código.
---

# Parametrizar el balance de un cliente

Objetivo: decir, con evidencia, si el archivo se lee bien con **opciones que ya
existen** (estructura del editor, memoria de carga del cliente) o si hace falta
**código**. Regla de trabajo: **el mapeo antes que el motor**.

## 0. Lo que hay que tener

- El archivo real del cliente (pedir la ruta; suele estar en `Descargas`). No
  leerlo de producción por la BD: `.env` apunta a PRODUCCIÓN y las lecturas
  directas están bloqueadas.
- Si el usuario ya ajustó la estructura en la app, el JSON del editor
  («Ajustar estructura del archivo») como `spec.json`. Si no, se pide al modelo.
- Si el cliente tiene correcciones memorizadas, pedirlas al usuario (lista de
  `{ cuenta, tipoFilaForzado, omitida, desacoplada, padreCodigo }`). Dos de los
  casos reales (LMS, GAF) eran correcciones viejas que dañaban la lectura.

## 1. Probar la lectura con el motor actual

```bash
npm run balance:probar -- "<archivo>" --spec spec.json            # sin IA, gratis (--tiempo 90 por defecto)
npm run balance:probar -- "<archivo>" --modelos sonnet            # ~USD 0,02 por archivo
npm run balance:probar -- "<archivo>" --hoja "<hoja>" --modelos sonnet --correcciones correcciones.json --solo-hojas
```

- `--modelos` cuesta dinero (clave de `.env`): pedir permiso antes de usar
  `opus` (~USD 0,12/archivo) o `fable` (~USD 0,35/archivo). `opus@high` fija el
  esfuerzo.
- El script pregunta al modelo exactamente lo mismo que la app (prompt de
  fábrica `prompt-extraccion.md`, vista previa de 60 filas) y busca por rondas
  una lectura que cuadre: débitos↔créditos, convención del crédito, columnas
  de montos que cuadran fila a fila (SI + D − C = SF), otra columna de código,
  otra primera fila, otra hoja (solo si la elegida no se lee), regla de detalle (jerarquía, lista plana o
  columna marcadora), subtotales de tercero, sin columnas de tercero, «Imputar
  solo hojas» y las correcciones (todas o una a una). Cada una se juzga con las
  **cuatro condiciones** del borrador (ecuación, partida doble, clases,
  agrupadoras) y el umbral de fábrica.
- Si ninguna cuadra, imprime los **arreglos por cuenta** que la dejan cuadrada
  (desacoplar, mover bajo el padre por código, convertir en agrupadora, incluir
  de nuevo una fila tachada como «Cuenta + NIT» y, solo si nada más ayuda, omitir) con su JSON de correcciones, y un **diagnóstico**:
  «viene del archivo» (saldo inicial que no cuadra, totales por clase del
  archivo que no cuadran entre sí, movimientos sin partida doble) o «lectura equivocada» (cuentas que no cumplen la identidad del saldo,
  códigos repetidos como agrupadora).
- `--json salida.json` guarda todo (incluido el spec de cada variante).

## 2. Leer el resultado

- **Una variante «Cuadrado» que no pierde cuentas** → es parámetro. Decirle al
  usuario qué cambiar en «Ajustar estructura del archivo» (o en la memoria de
  carga del cliente si la variante es «Imputar solo hojas» / «Sin las
  correcciones») y que lo guarde como perfil. En la app, el botón «Probar
  variantes (Beta)» del mismo editor hace esta prueba y aplica la variante.
- **Cuadra con advertencia de cuentas de menos** → sospechar: omitir cuentas
  también cuadra. Revisar qué cuentas se pierden antes de recomendarla. Las
  variantes que leen menos del 80 % de los códigos o cuyas cuentas no cumplen
  SI + D − C = SF ya van al final.
- **Cuadra con arreglos por cuenta** → son acciones del borrador, no del
  motor: el usuario las hace en el borrador y «Guardar cambios» las memoriza
  para el cliente. Revisar cada «Omitir» contra el archivo (puede tapar un
  dato real) y, si el mismo arreglo se repite en varios clientes con el mismo
  ERP, considerar llevarlo al motor.
- **Ninguna cuadra** → leer el diagnóstico antes de culpar al motor. «Viene
  del archivo» (EXPLORA traía el excedente sin trasladar desde el saldo
  inicial) se le dice al usuario para que lo revise con el cliente; no se
  arregla con código. «Lectura equivocada» sí apunta al motor.
- **Varios modelos dan la misma estructura y el mismo descuadre** → el problema
  no es el modelo: es una regla del motor que el `MappingSpec` no puede
  expresar (casos DELTA 681, LMS, IDOM, GAF, RESTREPO, QUIFARMA).

## 3. Si hace falta código

1. Reproducir con una prueba en `src/lib/balance/extraccion/*.test.ts` con las
   filas mínimas del archivo (anonimizadas), antes de tocar el motor.
2. Cambiar `transformar.ts` / `borrador.ts` con el menor alcance posible. La
   regla nueva debe activarse por la estructura del archivo, no por el nombre
   del cliente.
3. `npx tsc --noEmit`, `npx vitest run src/lib/balance` (las golden tests de
   `golden.test.ts` deben seguir verdes) y volver a correr `balance:probar`
   con el archivo real: la lectura actual debe salir «Cuadrado».
4. Actualizar la ficha de ayuda y `docs/carga-balance.md` si cambia lo que ve
   el usuario.
5. Clasificar la release (normalmente `patch`) sin crearla; no hacer commit,
   tag ni push sin pedirlo. Recordar que los borradores ya guardados no se
   recalculan: el usuario debe volver a leer el archivo.

## Para apagar esta skill

Renombrar o borrar la carpeta `.claude/skills/parametrizar-balance`. El botón
de la app se apaga aparte, en Parametrización › Parámetros de alertas › Funciones en beta.
