"use client";

// Preguntas sobre la FORMA del archivo con un dibujo por opción: una tablita de pocos renglones
// que muestra cómo se ve cada caso, con los encabezados del módulo. Las usan el editor de
// patrones (y la carga con «Archivo manual») y Configuración → Perfiles de carga.
import { useId, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import type { ModoSubtotales } from "@/lib/modulos/subtotales";
import type { ModoTercero } from "@/lib/modulos/cartera/modo-tercero";
import { INFO_TIPO_FORMATO, TIPOS_FORMATO_DECLARABLES, type TipoFormatoCartera } from "@/lib/modulos/cartera/tipo-formato";
import { ejemploDibujo, TERCEROS_EJEMPLO, type FamiliaDibujo } from "@/lib/modulos/dibujos-formato";

// ── La tablita ────────────────────────────────────────────────────────────────────────────

/** Cómo se pinta una celda del dibujo. */
type ClaseCelda =
  | "clave" // el dato del que trata la pregunta
  | "hereda" // vacío en el archivo; se toma del renglón de arriba
  | "marca" // la celda que el usuario señala
  | "numero";

type CeldaDibujo = { texto?: string; clase?: ClaseCelda | ClaseCelda[]; colSpan?: number };
type FilaDibujo = { tipo?: "titulo" | "total"; celdas: (CeldaDibujo | string)[] };

const CLASE_FILA: Record<NonNullable<FilaDibujo["tipo"]>, string> = {
  titulo: "bg-navy-50 font-semibold text-navy-800",
  total: "bg-ink-100 font-bold text-ink-800",
};

function TablaDibujo({ encabezados, filas }: { encabezados: string[]; filas: FilaDibujo[] }) {
  return (
    <table className="w-full table-fixed border-collapse text-[10.5px] leading-tight" aria-hidden="true">
      <thead>
        <tr>
          {encabezados.map((e, i) => (
            <th key={i} className="truncate border-b border-ink-200 bg-ink-50 px-1.5 py-1 text-left font-semibold text-ink-500">{e}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {filas.map((fila, i) => (
          <tr key={i} className={fila.tipo ? CLASE_FILA[fila.tipo] : "text-ink-700"}>
            {fila.celdas.map((c, j) => {
              const celda = typeof c === "string" ? { texto: c } : c;
              const clases = new Set([celda.clase ?? []].flat());
              const estilo = [
                "truncate border-b border-ink-100 px-1.5 py-[3px]",
                clases.has("numero") ? "text-right tabular-nums" : "",
                clases.has("clave") ? "bg-blue-50 font-semibold text-blue-800" : "",
                clases.has("hereda") ? "bg-blue-50 italic text-blue-400" : "",
                clases.has("marca") ? "bg-warn-100 font-semibold text-warn-700" : "",
              ].join(" ");
              return (
                <td key={j} colSpan={celda.colSpan} className={estilo}>
                  {clases.has("hereda") && <Icon name="chev-d" size={10} stroke={2.2} className="mr-0.5 inline-block align-[-1px]" />}
                  {celda.texto ?? ""}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ── Las tarjetas ──────────────────────────────────────────────────────────────────────────

export type OpcionConDibujo<T extends string> = {
  valor: T;
  titulo: string;
  /** Cuándo elegirla, en una frase. */
  cuando: string;
  dibujo: ReactNode;
  recomendado?: boolean;
};

const COLUMNAS_GRID = {
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-2 lg:grid-cols-3",
  4: "sm:grid-cols-2 xl:grid-cols-4",
} as const;

/** Una pregunta de opción única como tarjetas con dibujo (radios accesibles por teclado). */
export function OpcionesConDibujo<T extends string>({
  nombre,
  etiqueta,
  opciones,
  valor,
  onCambiar,
  pie,
}: {
  /** `name` de los radios: único en la pantalla. */
  nombre: string;
  etiqueta: ReactNode;
  opciones: OpcionConDibujo<T>[];
  /** Vacío: ninguna elegida todavía. */
  valor: T | "";
  onCambiar: (valor: T) => void;
  /** Lo que va debajo de las tarjetas (la muestra del archivo, avisos). */
  pie?: ReactNode;
}) {
  const grid = COLUMNAS_GRID[Math.min(4, Math.max(2, opciones.length)) as 2 | 3 | 4];
  // Dos editores en la misma pantalla no deben compartir el grupo de radios.
  const grupo = `${nombre}-${useId()}`;
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="mb-1.5 text-[11px] font-medium text-ink-600">{etiqueta}</legend>
      <div className={`grid grid-cols-1 gap-2 ${grid}`}>
        {opciones.map((o) => {
          const elegida = o.valor === valor;
          return (
            <label
              key={o.valor}
              className={`flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-md border px-2.5 py-2 transition ${
                elegida ? "border-blue-400 bg-blue-50 ring-1 ring-blue-200" : "border-ink-200 bg-white hover:border-blue-200"
              }`}
            >
              <span className="flex min-w-0 items-start gap-1.5 text-[11.5px] font-semibold leading-snug text-ink-800">
                <input
                  type="radio"
                  name={grupo}
                  value={o.valor}
                  checked={elegida}
                  onChange={() => onCambiar(o.valor)}
                  className="mt-0.5 shrink-0 accent-navy-700"
                />
                <span className="min-w-0 flex-1">{o.titulo}</span>
                {o.recomendado && (
                  <span className="shrink-0 rounded bg-ok-100 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-ok-700">
                    recomendado
                  </span>
                )}
              </span>
              <div className="overflow-hidden rounded border border-ink-150 bg-white">{o.dibujo}</div>
              <span className="text-[10.5px] leading-snug text-ink-500">{o.cuando}</span>
            </label>
          );
        })}
      </div>
      {pie}
    </fieldset>
  );
}

/**
 * Los primeros valores de una columna del archivo, para compararlos con los dibujos: «vacía»
 * donde no trae nada.
 */
export function MuestraDeColumnas({ titulo, filas }: { titulo: string; filas: string[][] }) {
  if (filas.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-ink-150 bg-white px-2.5 py-1.5 text-[11px] text-ink-500">
      <span>{titulo}</span>
      {filas.map((fila, i) => (
        <span key={i} className="inline-flex items-center gap-1 rounded border border-ink-200 px-1.5 py-0.5 tabular-nums text-ink-700">
          {fila.map((v, j) => (
            <span key={j} className={v ? "" : "italic text-ink-400"}>
              {j > 0 && <span className="mr-1 text-ink-300">|</span>}
              {v ? v.slice(0, 24) : "vacía"}
            </span>
          ))}
        </span>
      ))}
    </div>
  );
}

// ── Las cuatro preguntas ──────────────────────────────────────────────────────────────────

export type ModoClasificadorDibujo = "columna" | "arrastrar" | "seccion" | "global";

/** ¿Cómo viene el clasificador (cuenta, grupo, tipo, concepto, código) en el archivo? */
export function PreguntaModoClasificador({
  familia,
  etiqueta,
  valor,
  onCambiar,
  conGlobal = false,
  recomendado,
  pie,
}: {
  familia: FamiliaDibujo;
  /** La etiqueta del campo («Cuenta contable o grupo de activo»). */
  etiqueta: string;
  valor: ModoClasificadorDibujo;
  onCambiar: (modo: ModoClasificadorDibujo) => void;
  /** Perfiles de carga: también se puede declarar que el archivo no lo trae. */
  conGlobal?: boolean;
  recomendado?: ModoClasificadorDibujo | null;
  pie?: ReactNode;
}) {
  const { columnas: c, grupos: [g1, g2] } = ejemploDibujo(familia);
  const enc = [c.grupo, c.item, c.valor];
  const item = (nombre: string, v: string, grupo: CeldaDibujo | string): FilaDibujo => ({ celdas: [grupo, nombre, { texto: v, clase: "numero" }] });
  const opciones: OpcionConDibujo<ModoClasificadorDibujo>[] = [
    {
      valor: "columna",
      titulo: "En cada fila",
      cuando: "Cada renglón trae el dato, aunque se repita.",
      dibujo: (
        <TablaDibujo encabezados={enc} filas={[
          ...g1.items.map((i) => item(i.nombre, i.valor, { texto: g1.codigo, clase: "clave" })),
          ...g2.items.map((i) => item(i.nombre, i.valor, { texto: g2.codigo, clase: "clave" })),
        ]} />
      ),
    },
    {
      valor: "arrastrar",
      titulo: "Una vez por bloque",
      cuando: "Solo el primer renglón del bloque lo trae; los de abajo vienen en blanco y heredan el de arriba.",
      dibujo: (
        <TablaDibujo encabezados={enc} filas={[g1, g2].flatMap((g) =>
          g.items.map((i, n) => item(i.nombre, i.valor, n === 0 ? { texto: g.codigo, clase: "clave" } : { texto: g.codigo, clase: "hereda" })),
        )} />
      ),
    },
    {
      valor: "seccion",
      titulo: "En un renglón de título",
      cuando: "Va en un renglón propio encima de los renglones que agrupa; puede traer su total.",
      dibujo: (
        <TablaDibujo encabezados={enc} filas={[g1, g2].flatMap((g) => [
          { tipo: "titulo" as const, celdas: [{ texto: g.titulo, colSpan: 3, clase: "clave" as const }] },
          ...g.items.map((i) => item(i.nombre, i.valor, "")),
        ])} />
      ),
    },
  ];
  if (conGlobal) {
    opciones.push({
      valor: "global",
      titulo: "No viene en el archivo",
      cuando: "Todo el archivo queda bajo un único grupo; en el Consolidado se le asigna la cuenta.",
      dibujo: (
        <TablaDibujo encabezados={[c.item, c.valor]} filas={[...g1.items, ...g2.items].map((i) => ({ celdas: [i.nombre, { texto: i.valor, clase: "numero" }] }))} />
      ),
    });
  }
  return (
    <OpcionesConDibujo
      nombre="modo-clasificador"
      etiqueta={<>¿Cómo viene «{etiqueta}» en el archivo?</>}
      opciones={opciones.map((o) => ({ ...o, recomendado: o.valor === recomendado }))}
      valor={valor}
      onCambiar={onCambiar}
      pie={pie}
    />
  );
}

/** Cartera y CxP: ¿el NIT viene en cada fila o en una fila del cliente con sus documentos debajo? */
export function PreguntaModoTercero({
  familia,
  etiqueta,
  valor,
  onCambiar,
  recomendado,
  pie,
}: {
  familia: FamiliaDibujo;
  etiqueta: string;
  valor: ModoTercero;
  onCambiar: (modo: ModoTercero) => void;
  recomendado?: ModoTercero | null;
  pie?: ReactNode;
}) {
  const { columnas: c, grupos: [g1, g2] } = ejemploDibujo(familia);
  const [t1, t2] = TERCEROS_EJEMPLO;
  const enc = ["NIT", "Nombre", c.item, c.valor];
  const documentos: [typeof t1 | typeof t2, string, string][] = [
    [t1, g1.items[0].nombre, g1.items[0].valor],
    [t1, g1.items[1].nombre, g1.items[1].valor],
    [t2, g2.items[0].nombre, g2.items[0].valor],
  ];
  const opciones: OpcionConDibujo<ModoTercero>[] = [
    {
      valor: "columna",
      titulo: "En cada fila",
      cuando: "Cada documento trae el NIT en su mismo renglón y el cliente no tiene una fila propia encima de sus documentos.",
      dibujo: (
        <TablaDibujo encabezados={enc} filas={documentos.map(([t, doc, v]) => ({
          celdas: [{ texto: t.nit, clase: "clave" }, t.nombre, doc, { texto: v, clase: "numero" }],
        }))} />
      ),
    },
    {
      valor: "cabecera",
      titulo: "En una fila del cliente, con sus documentos debajo",
      cuando: "El NIT y el nombre van en una fila propia, a veces con el saldo del cliente, y los documentos vienen debajo, con o sin NIT. Esa fila no suma.",
      dibujo: (
        <TablaDibujo encabezados={enc} filas={[t1, t2].flatMap((t) => [
          { tipo: "titulo" as const, celdas: [{ texto: t.nit, clase: "clave" as const }, t.nombre, "", ""] },
          ...documentos.filter(([d]) => d === t).map(([, doc, v]) => ({
            celdas: [{ texto: t.nit, clase: "hereda" as const }, "", doc, { texto: v, clase: "numero" as const }],
          })),
        ])} />
      ),
    },
  ];
  return (
    <OpcionesConDibujo
      nombre="modo-tercero"
      etiqueta={<>¿Cómo viene «{etiqueta}» en el archivo?</>}
      opciones={opciones.map((o) => ({ ...o, recomendado: o.valor === recomendado }))}
      valor={valor}
      onCambiar={onCambiar}
      pie={pie}
    />
  );
}

/** Cartera y CxP: qué representa una fila del archivo (documento, tercero por edades o ambos). */
export function PreguntaTipoFormato({
  familia,
  etiqueta,
  valor,
  onCambiar,
  recomendado,
  pie,
}: {
  familia: FamiliaDibujo;
  etiqueta: ReactNode;
  valor: TipoFormatoCartera | "";
  onCambiar: (tipo: TipoFormatoCartera) => void;
  recomendado?: TipoFormatoCartera | null;
  pie?: ReactNode;
}) {
  const { columnas: c, grupos: [g1, g2] } = ejemploDibujo(familia);
  const [t1, t2] = TERCEROS_EJEMPLO;
  const num = (texto: string): CeldaDibujo => ({ texto, clase: "numero" });
  const edad = (texto: string): CeldaDibujo => ({ texto, clase: ["numero", "clave"] });
  const dibujos: Record<TipoFormatoCartera, ReactNode> = {
    documento: (
      <TablaDibujo encabezados={["NIT", c.item, c.valor]} filas={[
        { celdas: [t1.nit, { texto: g1.items[0].nombre, clase: "clave" }, num(g1.items[0].valor)] },
        { celdas: [t1.nit, { texto: g1.items[1].nombre, clase: "clave" }, num(g1.items[1].valor)] },
        { celdas: [t2.nit, { texto: g2.items[0].nombre, clase: "clave" }, num(g2.items[0].valor)] },
      ]} />
    ),
    edades: (
      <TablaDibujo encabezados={["NIT", "Al día", "1 a 30", "31 a 60", "Total"]} filas={[
        { celdas: [t1.nit, edad("1.500"), edad("300"), edad("200"), num("2.000")] },
        { celdas: [t2.nit, edad("2.500"), edad("0"), edad("0"), num("2.500")] },
      ]} />
    ),
    documento_edades: (
      <TablaDibujo encabezados={["NIT", c.item, "Al día", "1 a 30", "31 a 60"]} filas={[
        { celdas: [t1.nit, { texto: g1.items[0].nombre, clase: "clave" }, edad("1.200"), edad("0"), edad("0")] },
        { celdas: [t1.nit, { texto: g1.items[1].nombre, clase: "clave" }, edad("300"), edad("300"), edad("200")] },
        { celdas: [t2.nit, { texto: g2.items[0].nombre, clase: "clave" }, edad("2.500"), edad("0"), edad("0")] },
      ]} />
    ),
    cuenta_tercero: null,
  };
  const opciones = TIPOS_FORMATO_DECLARABLES.map((t): OpcionConDibujo<TipoFormatoCartera> => ({
    valor: t,
    titulo: INFO_TIPO_FORMATO[t].etiqueta,
    cuando: `${INFO_TIPO_FORMATO[t].fila}.`,
    dibujo: dibujos[t],
    recomendado: t === recomendado,
  }));
  return <OpcionesConDibujo nombre="tipo-formato" etiqueta={etiqueta} opciones={opciones} valor={valor} onCambiar={onCambiar} pie={pie} />;
}

/** ¿El archivo trae subtotales o un total al pie, y cómo se reconocen? */
export function PreguntaTotales({
  familia,
  etiqueta,
  valor,
  onCambiar,
  recomendado,
  pie,
}: {
  familia: FamiliaDibujo;
  etiqueta: ReactNode;
  valor: ModoSubtotales;
  onCambiar: (modo: ModoSubtotales) => void;
  recomendado?: ModoSubtotales | null;
  pie?: ReactNode;
}) {
  const { columnas: c, grupos: [g1, g2] } = ejemploDibujo(familia);
  const enc = [c.grupo, c.item, c.valor];
  const items = (g: typeof g1): FilaDibujo[] => g.items.map((i) => ({ celdas: [g.codigo, i.nombre, { texto: i.valor, clase: "numero" }] }));
  const total = (rotulo: CeldaDibujo | string, importe: string, rotuloItem: CeldaDibujo | string = ""): FilaDibujo => ({
    tipo: "total",
    celdas: [rotulo, rotuloItem, { texto: importe, clase: "numero" }],
  });
  const opciones: OpcionConDibujo<ModoSubtotales>[] = [
    {
      valor: "auto",
      titulo: "Detectarlas solas",
      cuando: "Reconoce los subtotales que dicen «Total», van en negrita o no tienen detalle y suman su bloque, y el total o el cuadro de cierre al pie. Sirve para la mayoría de archivos.",
      dibujo: <TablaDibujo encabezados={enc} filas={[...items(g1), total("", g1.total), ...items(g2), total(`Total ${g2.codigo}`, g2.total)]} />,
    },
    {
      valor: "rotulo",
      titulo: "Solo las que dicen «Total»",
      cuando: "Úsala si la detección toma como subtotal una fila que no lo es: solo cuentan las que dicen «Total» o «Subtotal».",
      dibujo: <TablaDibujo encabezados={enc} filas={[...items(g1), total({ texto: `Total ${g1.codigo}`, clase: "marca" }, g1.total), ...items(g2).slice(0, 1)]} />,
    },
    {
      valor: "nunca",
      titulo: "No trae totales",
      cuando: "El archivo solo trae renglones de detalle: ninguna fila se toma como subtotal ni como total.",
      dibujo: <TablaDibujo encabezados={enc} filas={[...items(g1), ...items(g2)]} />,
    },
    {
      valor: "manual",
      titulo: "Indicarlas yo",
      cuando: "Los subtotales se reconocen por una columna que tú señalas, por ejemplo la que dice «Total cliente».",
      dibujo: <TablaDibujo encabezados={enc} filas={[...items(g1), total("", g1.total, { texto: "Total cliente", clase: "marca" }), ...items(g2).slice(0, 1)]} />,
    },
  ];
  return <OpcionesConDibujo nombre="modo-totales" etiqueta={etiqueta} opciones={opciones.map((o) => ({ ...o, recomendado: o.valor === recomendado }))} valor={valor} onCambiar={onCambiar} pie={pie} />;
}
