"use client";

// Editor del MAPEO de columnas de un archivo de módulo. Lo comparten la carga con «Archivo
// manual» (modo «carga») y la interfaz de patrones por aplicativo (modo «patron»). En modo patrón
// no se piden los datos de un cargue (TRM, fecha de corte, fila del total): son de cada archivo.
import {
  useEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  useTransition,
  type Dispatch,
  type ReactNode,
  type Ref,
  type SetStateAction,
} from "react";
import { notifyError } from "@/lib/client-notifications";
import { columnaLetra } from "@/lib/balance/extraccion/hojas-cliente";
import type { SpecModulo } from "@/lib/modulos/extraccion/esquema";
import type { ModoSubtotales } from "@/lib/modulos/subtotales";
import { Alerta } from "@/components/alerta";
import { totalesQueSeSumarian } from "@/lib/modulos/extraccion/rotulo-gran-total";
import { conTotalesRecomendados, tieneTotalesRecomendados } from "@/lib/modulos/extraccion/respuesta-totales";
import {
  esTipoFormatoCartera,
  esTipoFormatoDeclarable,
  faltantesTipoFormato,
  INFO_TIPO_FORMATO,
  nivelCarteraDeSpec,
  nivelDeTipoFormato,
  tipoFormatoSugerido,
  type TipoFormatoCartera,
} from "@/lib/modulos/cartera/tipo-formato";
import { sugerirTrmCierre, type AnalisisModulo } from "@/app/actions/modulos-datos";
import type { CeldaMuestra } from "@/lib/modulos/extraccion/vista-analisis";
import { tieneValorFormula } from "@/lib/modulos/extraccion/valor-formula";
import { saldoNoCoincideConEdades } from "@/lib/modulos/cartera/aviso-saldo-edades";
import { AYUDA_SALDO_MAPEO, etiquetaSaldoMapeo, notaSaldoConEdades } from "@/lib/modulos/cartera/etiqueta-saldo";
import { retirarConfirmacionValor } from "@/lib/modulos/extraccion/valor-sin-impuestos";
import { ConfirmacionIvaValor, EnlaceFormula, FormulaValor, NotaFormulaValor } from "./campo-valor-modulo";
import { notaCampoMapeo } from "@/lib/modulos/extraccion/notas-campo";
import {
  campoDeErrorMapeo,
  errorMapeoVigente,
  idCampoMapeo,
  idMensajeCampoMapeo,
  rolDerivado,
  type CampoErrorMapeo,
  type ErrorCampoMapeo,
} from "./campo-error-mapeo";

// `cargar-modulo-modal` lo importa desde aquí; la regla vive junto a las demás de este campo.
export { rolDerivado };
import { hoyColombiaISO, motivoFechaFutura, nombreFecha } from "@/lib/fecha-cargue";
import { ConfirmacionFecha } from "@/components/confirmacion-fecha";
import { cuentaDelClasificador } from "@/lib/modulos/cuenta-clasificador";
import { codigoEnRangos, parsearRangosCodigos, textoRangosCodigos } from "@/lib/modulos/nomina/codigos-deduccion";
import { IconoEnTexto } from "@/components/icons";
import { avisosColumnaDoble, type AvisoColumnaDoble, type SumaDelRol } from "@/lib/modulos/columna-doble";
import { AvisosColumnaDoble } from "./avisos-columna-doble";
import { conModoTercero, modoTerceroDe, muestraPareceCabecera, type ModoTercero } from "@/lib/modulos/cartera/modo-tercero";
import { familiaDibujo, muestraPareceSeccion } from "@/lib/modulos/dibujos-formato";
import { conSenalSeccion, opcionesSenalSeccion, sinSenalSeccion, sugerirSenalSeccion, valorSenalSeccion } from "@/lib/modulos/senal-seccion";
import type { ComprobacionMapeo } from "@/lib/modulos/extraccion/diagnostico-mapeo";
import { etiquetaAgrupador, mensajeAgrupadorObligatorio } from "@/lib/modulos/etiqueta-agrupador";
import { CampoFilaExcel } from "./campo-fila-excel";
import { MuestraDeColumnas, PreguntaModoClasificador, PreguntaModoTercero, PreguntaTipoFormato, PreguntaTotales } from "./dibujos-formato";

/** Lo que «Probar el mapeo» dijo de cada campo y con qué mapeo lo dijo. */
export type RevisionCampos = {
  spec: Pick<SpecModulo, "hoja" | "filaEncabezado" | "columnas">;
  motivos: Record<string, ComprobacionMapeo[]>;
};

export type RolModulo = {
  nombre: string;
  etiqueta: string;
  tipo: string;
  requerido: boolean;
  /**
   * Roles de los que se DERIVA este (Nómina: «Valor» sale de devengo/deducción o débito/crédito).
   * Con alguno mapeado deja de ser obligatorio: SIESA y Novasoft no traen una columna de valor.
   */
  derivaDe?: string[];
  /** Grupo de importes que el módulo suma entre sí (Activos fijos): avisa la columna doble. */
  suma?: SumaDelRol;
};

/** Lo que el editor expone a quien lo contiene (por `ref`). */
export type EditorMapeoModuloHandle = {
  /**
   * Lleva el foco al selector que un error del servidor reclama (columna obligatoria sin mapear,
   * tipo de formato), lo desplaza a la vista y lo resalta hasta que se corrija. Devuelve `false`
   * —y no hace nada— si el mensaje no corresponde a un campo de este editor.
   */
  enfocarError: (mensaje: string) => boolean;
};

type ModoClasificador = "columna" | "arrastrar" | "seccion" | "global";

const modoClasificadorDe = (s: SpecModulo): ModoClasificador => s.clasificadorModo ?? (s.arrastrarClasificador ? "arrastrar" : "columna");

/** Las tarjetas de la forma del archivo que pueden llegar con la opción recomendada marcada. */
type PreguntaForma = "tipoFormato" | "agrupador" | "tercero" | "totales";
const NINGUNA_TOCADA: ReadonlySet<PreguntaForma> = new Set();

export const celdaTxt = (v: CeldaMuestra): string => (v == null ? "" : typeof v === "number" ? String(v) : v);

const claseCampoBase = "w-full min-w-0 rounded-md border bg-white px-2.5 py-1.5 text-[12px] text-ink-700 outline-none";
const claseCampo = `${claseCampoBase} border-ink-200 focus:border-blue-400`;
// Mismo rojo (err-700) que el toast de error. Es una variante completa, no un añadido: dos
// utilidades de borde en la misma clase no tienen un ganador garantizado.
const claseCampoInvalido = `${claseCampoBase} border-err-700 ring-1 ring-err-700 focus:border-err-700`;

/** Etiquetas de columna para los selectores: «C · Encabezado», con la letra real de Excel. */
export function opcionesColumnaAnalisis(analisis: AnalisisModulo): { index1: number; label: string }[] {
  const ancho = analisis.ancho ?? analisis.encabezado?.length ?? 0;
  return Array.from({ length: ancho }, (_, c) => {
    const enc = celdaTxt(analisis.encabezado?.[c] ?? null);
    return { index1: c + 1, label: `${columnaLetra(c + (analisis.columnaInicial ?? 0))}${enc ? ` · ${enc.slice(0, 28)}` : ""}` };
  });
}

/**
 * Columnas que dos importes que se suman toman a la vez (Activos fijos: costo y valorización),
 * nombradas como en los selectores: «D («VALOR»)». Lo usa también la carga con patrón.
 */
export function avisosColumnaDobleAnalisis(
  analisis: AnalisisModulo,
  spec: SpecModulo,
  roles: RolModulo[],
  rolValor: string,
): AvisoColumnaDoble[] {
  return avisosColumnaDoble({
    roles,
    spec,
    rolValor,
    rotulo: (c) => {
      const enc = celdaTxt(analisis.encabezado?.[c - 1] ?? null).trim();
      return `${columnaLetra(c - 1 + (analisis.columnaInicial ?? 0))}${enc ? ` («${enc.slice(0, 40)}»)` : ""}`;
    },
  });
}

/** TRM de cierre y fecha de corte: datos de ESTE cargue (Cartera y CxP). */
export function CamposCargueCartera({
  spec,
  setSpec,
  fechaCorteSugerida,
  corteConfirmado,
  onConfirmarCorte,
}: {
  spec: SpecModulo;
  setSpec: Dispatch<SetStateAction<SpecModulo | null>>;
  fechaCorteSugerida: string;
  /** La fecha de corte que quien carga ya confirmó (la sugerida no se pregunta). */
  corteConfirmado?: string | null;
  onConfirmarCorte?: (fecha: string) => void;
}) {
  const monedaArchivo = spec.monedaArchivo ?? "COP";
  const fechaCorte = spec.fechaCorte ?? fechaCorteSugerida;
  // La fecha de corte no puede ser futura; si se cambió la sugerida, se confirma.
  const errorCorte = fechaCorte ? motivoFechaFutura(fechaCorte, "La fecha de corte") : null;
  const pedirConfirmacion = onConfirmarCorte != null && !!spec.fechaCorte && spec.fechaCorte !== fechaCorteSugerida;
  const [consultandoTrm, startConsultarTrm] = useTransition();
  const usarTrmOficial = () => {
    if (!fechaCorte) return;
    startConsultarTrm(async () => {
      const r = await sugerirTrmCierre({ fecha: fechaCorte });
      if (r.ok && r.trm) setSpec((s) => (s ? { ...s, trmCierre: Math.round((r.trm as number) * 100) / 100 } : s));
      else notifyError(r.message ?? "No se pudo consultar la TRM oficial.");
    });
  };
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <label className="flex min-w-0 flex-col gap-1">
        <span className="text-[11px] font-medium text-ink-600">TRM de cierre{monedaArchivo !== "COP" ? " (obligatoria)" : ""}</span>
        <span className="flex min-w-0 gap-1">
          <input
            type="number"
            min="0"
            step="0.01"
            value={spec.trmCierre ?? ""}
            onChange={(e) => setSpec((s) => (s ? { ...s, trmCierre: Number(e.target.value) > 0 ? Number(e.target.value) : undefined } : s))}
            placeholder="Pesos por unidad"
            className={claseCampo}
          />
          <button
            type="button"
            onClick={usarTrmOficial}
            disabled={consultandoTrm || !fechaCorte}
            title="Consultar la TRM oficial de la fecha de corte"
            className="shrink-0 rounded-md border border-ink-200 bg-white px-2 text-[11px] font-semibold text-ink-600 hover:border-navy-700 hover:text-navy-700 disabled:opacity-60"
          >
            {consultandoTrm ? "…" : "Oficial"}
          </button>
        </span>
      </label>
      <label className="flex min-w-0 flex-col gap-1">
        <span className="text-[11px] font-medium text-ink-600">Fecha de corte</span>
        <input
          type="date"
          value={fechaCorte}
          max={hoyColombiaISO()}
          onChange={(e) => setSpec((s) => (s ? { ...s, fechaCorte: e.target.value || undefined } : s))}
          className={claseCampo}
        />
      </label>
      {fechaCorte && (errorCorte || pedirConfirmacion) && (
        <div className="sm:col-span-2">
          <ConfirmacionFecha
            error={errorCorte}
            pregunta={<>Seleccionaste el <b>{nombreFecha(fechaCorte)}</b> como fecha de corte.</>}
            confirmada={corteConfirmado === fechaCorte}
            confirmadaTexto={<>Fecha de corte confirmada: {nombreFecha(fechaCorte)}.</>}
            onConfirmar={() => onConfirmarCorte?.(fechaCorte)}
          />
        </div>
      )}
      <span className="text-[11px] leading-snug text-ink-500 sm:col-span-2">
        {monedaArchivo !== "COP"
          ? `Los importes se leen en ${monedaArchivo} y se convierten a pesos con la TRM de cierre; la divisa queda en cada fila.`
          : "La TRM de cierre solo se usa si el archivo trae importes con su divisa escrita («USD (54,323.40)»). Contra la fecha de corte se miden los días vencidos y las edades."}
      </span>
    </div>
  );
}

/**
 * Nómina: qué CÓDIGOS de concepto son deducciones, para un archivo con un solo «Valor» en positivo
 * y sin columna de tipo (NOMINAI: 500–799). Es del formato: viaja con el patrón y con el perfil.
 * El texto se edita libre y solo se guarda en el spec cuando se entiende.
 */
type RangoEdad = NonNullable<SpecModulo["familias"]>[string][number];

/** Los rangos de vencimiento con la columna de la que se leen («Vigente · AS»). */
function ChipsRangos({ rangos, letraDe, className = "" }: { rangos: readonly RangoEdad[]; letraDe: (columna: number) => string; className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-1 ${className}`}>
      {rangos.map((r) => (
        <li key={r.columna} className={`rounded border px-1.5 py-0.5 text-[10.5px] ${r.clase === "excluir" ? "border-warn-500 bg-warn-100 text-warn-700" : "border-ink-200 bg-white text-ink-600"}`}>
          {r.etiqueta} · {letraDe(r.columna)}{r.clase === "excluir" ? " · no suma" : r.resta ? " · resta" : ""}
        </li>
      ))}
    </ul>
  );
}

/** Los dos campos de rangos de códigos de Nómina: qué códigos restan y cuáles no se cargan. */
const CAMPOS_RANGOS = {
  codigosDeduccion: {
    titulo: "Códigos de deducción (opcional)",
    ejemplo: "Ej.: 500-799; 100-150",
    ayuda: "Solo si el archivo trae todos los valores en positivo y ninguna columna dice qué es devengo y qué es deducción (NOMINAI: 500-799). Los conceptos con esos códigos se restan. Varios rangos van separados con coma o punto y coma: 500-799; 100-150.",
    efecto: "se restan",
  },
  codigosExcluidos: {
    titulo: "Códigos que no se cargan (opcional)",
    ejemplo: "Ej.: 500-1000",
    ayuda: "Los conceptos con esos códigos se leen pero no entran al cargue: en el borrador quedan como «no suma» y se pueden incluir de nuevo uno por uno. Al cargar un archivo con este patrón, la carga propone dejarlos fuera y quien carga decide si los deja fuera o carga todos los conceptos. Ten en cuenta que, si son deducciones, el «Control de deducciones» queda sin ellas. Varios rangos van separados con coma o punto y coma: 500-1000; 9000.",
    efecto: "no se cargan",
  },
} as const;

function RangosCodigosNomina({
  campo,
  analisis,
  spec,
  setSpec,
}: {
  campo: keyof typeof CAMPOS_RANGOS;
  analisis: AnalisisModulo;
  spec: SpecModulo;
  setSpec: Dispatch<SetStateAction<SpecModulo | null>>;
}) {
  const textos = CAMPOS_RANGOS[campo];
  const [texto, setTexto] = useState(() => textoRangosCodigos(spec[campo]));
  const [error, setError] = useState<string | null>(null);
  const cambiar = (valor: string) => {
    setTexto(valor);
    const r = parsearRangosCodigos(valor);
    if (!r.ok) { setError(r.error); return; }
    setError(null);
    setSpec((s) => (s ? { ...s, [campo]: r.rangos } : s));
  };
  // Vista previa con la muestra: el código sale de su columna o del «001 - BASICO» del concepto.
  const colCodigo = spec.columnas.codigo ?? 0;
  const colConcepto = spec.columnas.concepto ?? 0;
  const enMuestra = new Map<string, string>();
  for (const f of analisis.muestraFilas ?? []) {
    const crudoCodigo = colCodigo >= 1 ? celdaTxt(f[colCodigo - 1] ?? null).trim() : "";
    const crudoConcepto = colConcepto >= 1 ? celdaTxt(f[colConcepto - 1] ?? null).trim() : "";
    const m = /^(\d{1,9})\s*-\s*(.*)$/.exec(crudoConcepto);
    const codigo = crudoCodigo || m?.[1] || "";
    if (codigoEnRangos(codigo, spec[campo])) enMuestra.set(codigo, (m?.[2] ?? crudoConcepto).trim());
  }
  return (
    <label className="flex min-w-0 flex-col gap-1 border-t border-ink-150 pt-2">
      <span className="text-[11px] font-medium text-ink-600">{textos.titulo}</span>
      <input
        type="text"
        value={texto}
        onChange={(e) => cambiar(e.target.value)}
        placeholder={textos.ejemplo}
        aria-invalid={error != null}
        className={`${claseCampo} max-w-xs`}
      />
      <span className="text-[11px] leading-snug text-ink-500">{textos.ayuda}</span>
      {error ? (
        <span className="text-[11px] font-semibold leading-snug text-err-700">{error}</span>
      ) : spec[campo]?.length ? (
        <span className="text-[11px] leading-snug text-ink-600">
          {enMuestra.size > 0
            ? `En las primeras filas: ${[...enMuestra.entries()].slice(0, 4).map(([c, n]) => `${c} ${n}`).join(" · ")} ${textos.efecto}.`
            : "En las primeras filas no aparece ninguno de esos códigos: «Probar el mapeo» muestra el efecto en el archivo."}
        </span>
      ) : null}
    </label>
  );
}

const COLOR_MOTIVO: Record<ComprobacionMapeo["nivel"], string> = {
  corregir: "text-err-700",
  confirmar: "text-warn-700",
  informa: "text-info-700",
  bien: "text-ok-700",
};

/** Lo que la prueba del mapeo dijo de un campo, con la columna que el sistema pondría. */
function MotivoCampo({ motivo, letra, onUsar }: { motivo: ComprobacionMapeo; letra: string | null; onUsar: (columna: number) => void }) {
  return (
    <span className={`text-[11px] leading-snug ${COLOR_MOTIVO[motivo.nivel]}`}>
      <IconoEnTexto name={motivo.nivel === "informa" ? "info" : "warn"} />{motivo.detalle}
      {motivo.columna != null && letra && (
        <button type="button" onClick={() => onUsar(motivo.columna!)} className="ml-1 font-semibold underline underline-offset-2">
          Usar la columna {letra}
        </button>
      )}
    </span>
  );
}

export function EditorMapeoModulo({
  moduloCodigo,
  analisis,
  spec,
  setSpec,
  roles,
  clasificadorRol,
  rolValor,
  confirmarValorSinImpuestos,
  conNivelCartera,
  cuentaEnClasificador = false,
  modo: modoEditor,
  onCambiarHoja,
  fechaCorteSugerida = "",
  onCambioMarcaTotales,
  marcaTotalesCarga,
  ref,
  corteConfirmado,
  onConfirmarCorte,
  exigirTipoFormato = false,
  mapeoBloqueado = false,
  marcarRecomendadas = false,
  revisionCampos = null,
}: {
  moduloCodigo: string;
  analisis: AnalisisModulo;
  spec: SpecModulo;
  setSpec: Dispatch<SetStateAction<SpecModulo | null>>;
  roles: RolModulo[];
  clasificadorRol: string;
  /** El rol del valor del descriptor: admite una fórmula de varias columnas. */
  rolValor: string;
  /** Ingresos: pregunta si el valor excluye el IVA cuando sale de una columna de «total». */
  confirmarValorSinImpuestos: boolean;
  /** Activos fijos: el clasificador trae pegada la cuenta del cliente («AF152805»). */
  cuentaEnClasificador?: boolean;
  conNivelCartera: boolean;
  modo: "carga" | "patron";
  /**
   * Carga con «Formato propio» de quien no es administrador: el mapeo es el del formato guardado y
   * no se cambia; solo quedan abiertos los datos de ESTE cargue (hoja, fecha de corte, TRM, celda
   * del total). El servidor rechaza un mapeo distinto del guardado.
   */
  mapeoBloqueado?: boolean;
  /** Sin él no se ofrece elegir la hoja aquí: quien usa el editor ya la deja elegir en otro sitio. */
  onCambiarHoja?: (hoja: string) => void;
  /** Carga: fin del período, valor por defecto de la fecha de corte. */
  fechaCorteSugerida?: string;
  /** Se invoca cuando cambia el modo o la columna de los totales (la celda ubicada deja de valer). */
  onCambioMarcaTotales?: () => void;
  /** Carga: número de fila + «Ubicar celda» del total manual. */
  marcaTotalesCarga?: ReactNode;
  /** Opcional: para llevar el foco al campo que un error del servidor reclama. */
  ref?: Ref<EditorMapeoModuloHandle>;
  /** Carga: la fecha de corte ya confirmada y cómo confirmarla (ver `CamposCargueCartera`). */
  corteConfirmado?: string | null;
  onConfirmarCorte?: (fecha: string) => void;
  /**
   * Cartera y CxP: el tipo de formato es obligatorio (siempre en el patrón; en la carga, cuando el
   * aplicativo no tiene patrón y la lectura se configura ahí, porque podrá guardarse como patrón).
   */
  exigirTipoFormato?: boolean;
  /**
   * El mapeo es el que propuso la lectura de la muestra (patrón nuevo): las tarjetas de la forma
   * del archivo llegan con la opción recomendada ya marcada. Sin él (editar una versión, partir de
   * otra, la carga) la recomendación solo se señala.
   */
  marcarRecomendadas?: boolean;
  /** La última prueba del mapeo: su motivo se muestra junto a cada campo, mientras no se cambie. */
  revisionCampos?: RevisionCampos | null;
}) {
  const esCarga = modoEditor === "carga";
  // Nómina es el único módulo con devengo/deducción. Los códigos de deducción solo hacen falta
  // cuando el valor viene en UNA columna: con devengo/deducción o débito/crédito aparte ya se sabe.
  const esNomina = roles.some((r) => r.nombre === "devengo");
  const valorPorColumnasAparte = ["devengo", "deduccion", "debito", "credito"].some((rol) => (spec.columnas[rol] ?? 0) >= 1);
  const tipoObligatorio = modoEditor === "patron" || exigirTipoFormato;

  // Error del servidor atribuido a un campo. El resaltado se DERIVA de este estado y del mapeo
  // actual (`errorMapeoVigente`): al corregir el campo desaparece solo, sin efectos que lo limpien.
  const uid = useId();
  const raizRef = useRef<HTMLDivElement>(null);
  const [errorCampo, setErrorCampo] = useState<ErrorCampoMapeo | null>(null);
  useImperativeHandle(
    ref,
    () => ({
      enfocarError: (mensaje: string) => {
        const campo = campoDeErrorMapeo(mensaje, roles);
        if (!campo || !errorMapeoVigente(campo, { spec, roles, clasificadorRol, rolValor })) return false;
        setErrorCampo({ campo, mensaje });
        return true;
      },
    }),
    [spec, roles, clasificadorRol, rolValor],
  );
  // Con el resaltado ya pintado, foco y desplazamiento. Solo lee el DOM de ESTE editor (el id es
  // único por instancia y se comprueba que cuelgue de su raíz); no cambia estado.
  useEffect(() => {
    if (!errorCampo) return;
    const control = document.getElementById(idCampoMapeo(uid, errorCampo.campo));
    if (!control || !raizRef.current?.contains(control)) return;
    control.focus({ preventScroll: true });
    const reducirMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    control.scrollIntoView({ block: "center", behavior: reducirMovimiento ? "auto" : "smooth" });
  }, [errorCampo, uid]);
  const errorActivo =
    errorCampo && errorMapeoVigente(errorCampo.campo, { spec, roles, clasificadorRol, rolValor }) ? errorCampo : null;
  const campoConError = errorActivo?.campo ?? null;
  const rolConError = campoConError?.tipo === "rol" ? campoConError.rol : null;
  const tipoFormatoConError = campoConError?.tipo === "tipoFormato";
  const mensajeError = errorActivo?.mensaje ?? "";
  const campoTipoFormato: CampoErrorMapeo = { tipo: "tipoFormato" };
  // Las tarjetas en que quien mapea ya eligió, para ESTE análisis: otra muestra u otra hoja traen
  // otro mapeo y las vuelven a dejar libres (se deriva del análisis, sin efectos que las limpien).
  const [tocadasDe, setTocadasDe] = useState<{ analisis: AnalisisModulo; preguntas: ReadonlySet<PreguntaForma> } | null>(null);
  const tocadas = tocadasDe?.analisis === analisis ? tocadasDe.preguntas : NINGUNA_TOCADA;
  const tocar = (pregunta: PreguntaForma) =>
    setTocadasDe((t) => ({ analisis, preguntas: new Set([...(t?.analisis === analisis ? t.preguntas : []), pregunta]) }));

  const setCol = (rol: string, col: number) => setSpec((s) => {
    if (!s) return s;
    const siguiente = { ...s, columnas: { ...s.columnas, [rol]: col } };
    return rol === rolValor ? retirarConfirmacionValor(siguiente) : siguiente;
  });
  const setEnc = (v: number) => setSpec((s) => (s ? { ...s, filaEncabezado: v } : s));
  const setDat = (v: number) => setSpec((s) => (s ? { ...s, primeraFilaDatos: v } : s));
  const modo = modoClasificadorDe(spec);
  // Cómo se reconoce el renglón de título: la negrita o una columna mapeada que venga vacía en él.
  const letraSenal = (col: number) => columnaLetra(col - 1 + (analisis.columnaInicial ?? 0));
  const opcionesSenal = opcionesSenalSeccion(roles, spec, clasificadorRol, letraSenal);
  const valorSenal = valorSenalSeccion(spec, opcionesSenal);
  const conModoClasificador = (s: SpecModulo, m: ModoClasificador): SpecModulo => {
    const siguiente = { ...s, clasificadorModo: m, arrastrarClasificador: m === "arrastrar" ? true : undefined };
    if (m !== "seccion") return sinSenalSeccion(siguiente);
    // Al entrar al modo se conserva la señal que siga valiendo; si no, se propone desde la muestra.
    const opciones = opcionesSenalSeccion(roles, siguiente, clasificadorRol, letraSenal);
    if (valorSenalSeccion(siguiente, opciones)) return siguiente;
    return conSenalSeccion(siguiente, sugerirSenalSeccion(analisis.muestraFilas ?? [], siguiente, clasificadorRol, opciones));
  };
  const setModo = (m: ModoClasificador) => setSpec((s) => (s ? conModoClasificador(s, m) : s));
  // Selección del clasificador: -1 = un solo valor global; ≥1 = columna.
  const onSelectClasificador = (v: number) => {
    if (v === -1) { setModo("global"); return; }
    setCol(clasificadorRol, v);
    if (modo === "global") setModo("columna");
  };
  const setSenalSeccion = (valor: string) => setSpec((s) => (s ? conSenalSeccion(s, valor) : s));
  // Qué representa una fila de ESTE archivo y de dónde viene su cartera. El archivo no siempre
  // lo dice: un mismo cliente entrega un mes el resumen por tercero y otro el detalle por
  // documento, y de eso depende qué suma y qué es control.
  const nivelCartera = nivelCarteraDeSpec(spec);
  // El tipo de formato fija el nivel y decide qué controles se validan en cada cargue.
  const tipoSugerido = tipoFormatoSugerido(spec);
  const faltanTipo = faltantesTipoFormato(spec);
  const setTipoFormato = (valor: string) =>
    setSpec((s) => {
      if (!s) return s;
      if (!esTipoFormatoCartera(valor)) return { ...s, tipoFormato: undefined };
      return { ...s, tipoFormato: valor, nivel: nivelDeTipoFormato(valor) };
    });
  const origenCartera = spec.origenCartera ?? "nacional";
  const monedaArchivo = spec.monedaArchivo ?? "COP";
  const setMonedaArchivo = (m: string) =>
    setSpec((s) => (s ? { ...s, monedaArchivo: m === "COP" ? undefined : m, ...(m !== "COP" && !s.origenCartera ? { origenCartera: "exterior" as const } : {}) } : s));
  const rangosDetectados = spec.familias?.edades ?? [];
  // Un rango leído en una columna sin rótulo: el archivo lo rotula al lado de sus cifras (DERMAPAU).
  const rangosCorridos = rangosDetectados.some((r) => !celdaTxt(analisis.encabezado?.[r.columna - 1] ?? null).trim());
  const modoSubtotales: ModoSubtotales = spec.subtotales ?? "auto";
  // «No trae totales» con una fila «Total general» en una columna mapeada: se sumaría como renglón.
  const totalSumado = totalesQueSeSumarian(spec, analisis.rotulosGranTotal, { clasificador: clasificadorRol, valor: rolValor })[0];
  const totalesRecomendados = marcarRecomendadas ? analisis.totalesRecomendados ?? null : null;
  const setModoSubtotales = (m: ModoSubtotales) => {
    tocar("totales");
    onCambioMarcaTotales?.();
    // Al volver a «Indicarlas yo» recomendada, regresan su columna y su texto.
    if (m === "manual" && totalesRecomendados?.modo === "manual") {
      setSpec((s) => (s ? conTotalesRecomendados(s, totalesRecomendados) : s));
      return;
    }
    setSpec((s) =>
      s
        ? {
            ...s,
            subtotales: m === "auto" ? undefined : m,
            // La columna marcadora solo existe en el modo manual; al salir se retira.
            subtotalesColumna: m === "manual" ? (s.subtotalesColumna ?? 0) : undefined,
            subtotalesTexto: m === "manual" ? s.subtotalesTexto : undefined,
            // El importe de las filas de total se declara junto con ellas, en el modo manual.
            subtotalesImporteColumna: m === "manual" ? s.subtotalesImporteColumna : undefined,
            subtotalesFila: undefined,
          }
        : s,
    );
  };
  const setColumnaMarcaTotales = (columna: number) => {
    tocar("totales");
    onCambioMarcaTotales?.();
    setSpec((s) => (s ? { ...s, subtotalesColumna: columna || undefined, subtotalesFila: undefined, subtotalesTexto: esCarga ? undefined : s.subtotalesTexto } : s));
  };

  // El motivo de un campo deja de valer en cuanto se le cambia la columna, la hoja o los títulos.
  const motivosDe = (rol: string): ComprobacionMapeo[] =>
    revisionCampos && revisionCampos.spec.hoja === spec.hoja && revisionCampos.spec.filaEncabezado === spec.filaEncabezado
      && (revisionCampos.spec.columnas[rol] ?? 0) === (spec.columnas[rol] ?? 0)
      ? revisionCampos.motivos[rol] ?? []
      : [];
  const opciones = opcionesColumnaAnalisis(analisis);
  const preview = (rol: string): string[] => {
    const col = spec.columnas[rol] ?? 0;
    if (col < 1) return [];
    return (analisis.muestraFilas ?? []).slice(0, 6).map((f) => celdaTxt(f[col - 1] ?? null));
  };
  // ¿La columna del clasificador viene mayormente vacía? (señal de agrupación → arrastrar).
  const clasifEsparso = (() => {
    const col = spec.columnas[clasificadorRol] ?? 0;
    if (col < 1) return false;
    const vals = (analisis.muestraFilas ?? []).map((f) => celdaTxt(f[col - 1] ?? null));
    if (vals.length < 3) return false;
    return vals.filter((v) => !v).length / vals.length >= 0.3;
  })();
  const clasificadorEtiqueta = roles.find((rol) => rol.nombre === clasificadorRol)?.etiqueta ?? "clasificador";
  // Los dibujos de las preguntas sobre la forma del archivo usan los encabezados de este módulo.
  const familia = familiaDibujo(roles, clasificadorRol);
  // La lectura ya vio en el archivo entero que la cuenta va en renglones de título («Cuenta: | 2101…»):
  // pesa más que las primeras filas, mientras el agrupador siga en esa columna.
  const seccionPropuesta = marcarRecomendadas && analisis.spec != null && modoClasificadorDe(analisis.spec) === "seccion"
    && (spec.columnas[clasificadorRol] ?? 0) === (analisis.spec.columnas[clasificadorRol] ?? 0);
  const modoRecomendado = seccionPropuesta || muestraPareceSeccion(analisis.muestraFilas ?? [], spec.columnas, clasificadorRol, rolValor)
    ? "seccion"
    : clasifEsparso ? "arrastrar" : null;
  // Los primeros valores de unas columnas del archivo, para compararlos con los dibujos.
  const letraDe = (col: number) => columnaLetra(col - 1 + (analisis.columnaInicial ?? 0));
  const muestraDe = (cols: number[]) => (analisis.muestraFilas ?? []).slice(0, 6).map((f) => cols.map((c) => celdaTxt(f[c - 1] ?? null)));
  // Con edades, el campo del saldo tiene que traer el saldo de CADA documento: si en la muestra no
  // coincide con la suma de sus edades (INDAER: la M trae días en las facturas), se avisa.
  const columnaSaldo = spec.columnas[rolValor] ?? 0;
  const saldoContraEdades = conNivelCartera && !tieneValorFormula(spec)
    ? saldoNoCoincideConEdades(analisis.muestraFilas ?? [], columnaSaldo, rangosDetectados.filter((r) => r.clase !== "excluir").map((r) => r.columna), rangosDetectados.filter((r) => r.resta).map((r) => r.columna))
    : null;
  const pesos = (n: number) => new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(n);
  // Cartera y CxP: ¿el NIT viene en cada fila o en una fila del cliente con sus documentos debajo?
  const modoTercero = modoTerceroDe(spec);
  const terceroPareceCabecera = conNivelCartera && muestraPareceCabecera(analisis.muestraFilas ?? [], spec.columnas);

  // Patrón nuevo: la opción recomendada de cada tarjeta llega marcada y quien mapea la cambia si
  // quiere. Mientras no elija en esa tarjeta, la marca sigue a la recomendación (que cambia al
  // mapear la columna del agrupador o del NIT, por ejemplo) y, sin recomendación, vuelve a lo que
  // propuso la lectura de la muestra (`analisis.spec`).
  const propuesto = analisis.spec ?? spec;
  const libre = (pregunta: PreguntaForma) => marcarRecomendadas && !tocadas.has(pregunta);
  // El tipo se sugiere con el nivel de la muestra: el que fija la marca no puede decidir la sugerencia.
  const tipoMuestra = tipoFormatoSugerido({ ...spec, tipoFormato: undefined, nivel: propuesto.nivel });
  const tipoRecomendado = esTipoFormatoDeclarable(tipoMuestra) ? tipoMuestra : null;
  const objetivoTipo: TipoFormatoCartera | "sin" | null =
    libre("tipoFormato") && conNivelCartera && !propuesto.tipoFormato ? (tipoRecomendado ?? "sin") : null;
  const modoPropuesto = modoClasificadorDe(propuesto);
  const objetivoAgrupador: ModoClasificador | null =
    libre("agrupador") && modo !== "global" && modoPropuesto !== "global" ? (modoRecomendado ?? modoPropuesto) : null;
  const objetivoTercero: ModoTercero | null =
    libre("tercero") && conNivelCartera ? (terceroPareceCabecera ? "cabecera" : modoTerceroDe(propuesto)) : null;
  const objetivoTotales = libre("totales") ? totalesRecomendados : null;
  const marcarObjetivos = useEffectEvent(() => {
    setSpec((s) => {
      if (!s) return s;
      let siguiente = s;
      if (objetivoTipo != null) {
        const tipo = objetivoTipo === "sin" ? undefined : objetivoTipo;
        if (siguiente.tipoFormato !== tipo) {
          siguiente = { ...siguiente, tipoFormato: tipo, nivel: tipo ? nivelDeTipoFormato(tipo) : propuesto.nivel };
        }
      }
      if (objetivoAgrupador != null && modoClasificadorDe(siguiente) !== objetivoAgrupador) {
        siguiente = conModoClasificador(siguiente, objetivoAgrupador);
      }
      if (objetivoTercero != null && modoTerceroDe(siguiente) !== objetivoTercero) {
        siguiente = conModoTercero(siguiente, objetivoTercero);
      }
      if (objetivoTotales != null && !tieneTotalesRecomendados(siguiente, objetivoTotales)) {
        siguiente = conTotalesRecomendados(siguiente, objetivoTotales);
      }
      // Sin cambios se devuelve el mismo mapeo: no hay otro render.
      return siguiente;
    });
  });
  // También corre si el mapeo cambia de mano (otra muestra u otra hoja) con los mismos objetivos.
  useEffect(() => {
    if (objetivoTipo == null && objetivoAgrupador == null && objetivoTercero == null && objetivoTotales == null) return;
    marcarObjetivos();
  }, [objetivoTipo, objetivoAgrupador, objetivoTercero, objetivoTotales, spec.tipoFormato, modo, modoTercero, modoSubtotales]);

  const etiquetaNit =roles.find((rol) => rol.nombre === "nit")?.etiqueta ?? "NIT / cédula del tercero";
  // En renglones de sección, si la sección se lee en la columna del NIT, la fila del cliente se toma
  // como sección y sus documentos nunca heredan el NIT (le pasó a INDAER con la cuenta en la F).
  const seccionTapaCabecera = modoTercero === "cabecera" && modo === "seccion"
    && (spec.columnas[clasificadorRol] ?? 0) >= 1 && spec.columnas[clasificadorRol] === spec.columnas.nit;
  const colSubtotales = spec.subtotalesColumna ?? 0;
  // Dos importes que se suman leyendo la misma columna: el valor quedaría duplicado. Solo avisa.
  const avisosDoble = avisosColumnaDobleAnalisis(analisis, spec, roles, rolValor);
  const rolesEnColumnaDoble = new Set(avisosDoble.flatMap((a) => a.roles));

  return (
    // Bloqueado, el mapeo se ve inactivo: fondo gris y cursor de «no permitido» en lo deshabilitado.
    <div
      ref={raizRef}
      className={`flex flex-col gap-4${mapeoBloqueado ? " [&_fieldset:disabled_:is(select,input,button)]:cursor-not-allowed [&_fieldset:disabled_:is(select,input)]:bg-ink-50 [&_fieldset:disabled_:is(select,input)]:text-ink-500 [&_fieldset:disabled_button]:opacity-60" : ""}`}
    >
      {/* Si todo el archivo es un balance, ya lo dice el aviso de «¿Este archivo sirve?». */}
      {analisis.advertenciaHojas && analisis.avisoArchivo?.motivo !== "balance" && (
        <p className="rounded-md border border-info-500 bg-info-100 px-3 py-2 text-[11.5px] font-medium leading-relaxed text-info-700">
          {analisis.advertenciaHojas}
        </p>
      )}
      {/* Nómina: los meses que trae el archivo, para declarar el período viendo lo que hay. */}
      {analisis.periodosDetectados && analisis.periodosDetectados.length > 0 && (
        <p className="rounded-md border border-blue-300 bg-blue-50 px-3 py-2 text-[11.5px] leading-relaxed text-blue-800">
          <b>Períodos en el archivo:</b>{" "}
          {analisis.periodosDetectados.map((p) => `${p.periodo} (${p.filas.toLocaleString("es-CO")} filas · $ ${p.valor.toLocaleString("es-CO", { maximumFractionDigits: 0 })})`).join(" · ")}.
          {esCarga && analisis.periodosDetectados.length > 1 && " Entran al cargue las filas del año hasta el período declarado; las posteriores y las de años anteriores quedan fuera."}
        </p>
      )}

      {onCambiarHoja && (analisis.hojas?.length ?? 0) > 1 && (
        <label className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="shrink-0 text-[11px] font-medium text-ink-600">Hoja</span>
          <select value={spec.hoja} onChange={(e) => onCambiarHoja(e.target.value)} className="min-w-0 max-w-full rounded-md border border-ink-200 bg-white px-2 py-1.5 text-ink-700 outline-none focus:border-blue-400">
            {analisis.hojas?.map((h) => <option key={h} value={h}>{h}</option>)}
          </select>
          <span className="shrink-0 text-[11px] text-ink-400">{analisis.totalFilas} filas</span>
        </label>
      )}

      {mapeoBloqueado && (
        <p className="rounded-md border border-ink-200 bg-ink-50 px-3 py-1.5 text-[11.5px] leading-relaxed text-ink-600">
          El mapeo es el del formato propio guardado: solo un administrador puede cambiarlo. Responde los datos de este cargue.
        </p>
      )}

      <fieldset disabled={mapeoBloqueado} className="contents">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {/* Filas como se ven en Excel, contando las vacías; el mapeo guarda la fila de la grilla. */}
        <CampoFilaExcel etiqueta="Fila de encabezado" indice={spec.filaEncabezado} filasExcel={analisis.filasExcel} modo="exacta" onCambiar={setEnc} />
        <CampoFilaExcel etiqueta="Primera fila de datos" indice={spec.primeraFilaDatos} filasExcel={analisis.filasExcel} modo="siguiente" onCambiar={setDat} />
      </div>

      <div className="overflow-hidden rounded-md border border-ink-150">
        <div className="border-b border-ink-100 bg-ink-50 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-500">Mapeo de columnas</div>
        {avisosDoble.length > 0 && (
          <div className="border-b border-ink-100 px-3 py-2.5">
            <AvisosColumnaDoble avisos={avisosDoble} consejo="Si el archivo no trae ese dato, deja en «— sin mapear —» el campo que sobra." />
          </div>
        )}
        <div className="flex flex-col divide-y divide-ink-100">
          {roles.map((rc) => {
            const muestras = preview(rc.nombre);
            const muestraTxt = muestras.filter(Boolean).slice(0, 2).join(" · ") || "—";
            const campoRol: CampoErrorMapeo = { tipo: "rol", rol: rc.nombre };
            const conFormula = rc.nombre === rolValor && tieneValorFormula(spec);
            const invalido = rolConError === rc.nombre;
            // El agrupador no tiene que ser esa columna literal: sirve otra que agrupe los renglones.
            // Cartera y CxP: el saldo dice de qué fila es, según el tipo de formato.
            const etiquetaCampo = rc.nombre === clasificadorRol
              ? etiquetaAgrupador(rc.etiqueta)
              : rc.nombre === rolValor && conNivelCartera ? etiquetaSaldoMapeo(spec.tipoFormato) : rc.etiqueta;
            return (
              <div key={rc.nombre} className="flex flex-col gap-1.5 px-3 py-2.5">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className={`text-[12px] font-medium leading-snug ${invalido ? "text-err-700" : "text-ink-700"}`}>
                    {etiquetaCampo}
                    {/* El agrupador es obligatorio en todos los módulos salvo Nómina: su columna o «Un único clasificador». */}
                    {(rc.requerido || (rc.nombre === clasificadorRol && !esNomina)) && !rolDerivado(rc, spec.columnas) && !conFormula && <span className="text-err-700"> *</span>}
                  </span>
                  {conFormula && (
                    <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-blue-700">fórmula</span>
                  )}
                  {rolDerivado(rc, spec.columnas) && (
                    <span
                      className="rounded bg-ink-100 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-ink-600"
                      title={`Se deriva de: ${(rc.derivaDe ?? []).filter((rol) => (spec.columnas[rol] ?? 0) >= 1).map((rol) => roles.find((r) => r.nombre === rol)?.etiqueta ?? rol).join(", ")}.`}
                    >
                      se deriva
                    </span>
                  )}
                  {rc.nombre === clasificadorRol && (
                    <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-blue-700">clasifica</span>
                  )}
                  {rolesEnColumnaDoble.has(rc.nombre) && (
                    <span className="rounded bg-warn-100 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-warn-700">columna repetida</span>
                  )}
                  {/* Con rangos de vencimiento, el saldo es su suma: se dice junto al campo y se muestran para revisarlos. */}
                  {rc.nombre === rolValor && conNivelCartera && rangosDetectados.length > 0 && (
                    <Alerta
                      nivel="informativa"
                      rotulo="Con edades"
                      titulo={notaSaldoConEdades(spec.tipoFormato).titulo}
                      className="basis-full py-2 lg:ml-3 lg:basis-0 lg:flex-1"
                    >
                      {notaSaldoConEdades(spec.tipoFormato).texto}
                      <ChipsRangos rangos={rangosDetectados} letraDe={letraDe} className="mt-1.5" />
                    </Alerta>
                  )}
                </div>
                {conFormula ? (
                  <FormulaValor
                    spec={spec}
                    setSpec={setSpec}
                    rolValor={rolValor}
                    opciones={opciones}
                    muestraFilas={analisis.muestraFilas ?? []}
                    columnaInicial={analisis.columnaInicial ?? 0}
                  />
                ) : (
                <div className="flex min-w-0 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                  <select
                    id={idCampoMapeo(uid, campoRol)}
                    aria-label={etiquetaCampo}
                    aria-invalid={invalido || undefined}
                    aria-describedby={invalido ? idMensajeCampoMapeo(uid, campoRol) : undefined}
                    value={rc.nombre === clasificadorRol && modo === "global" ? -1 : spec.columnas[rc.nombre] ?? 0}
                    onChange={(e) => (rc.nombre === clasificadorRol ? onSelectClasificador(Number(e.target.value)) : setCol(rc.nombre, Number(e.target.value)))}
                    className={`${invalido ? claseCampoInvalido : claseCampo} flex-1`}
                  >
                    {rc.nombre === clasificadorRol && !esNomina
                      ? <option value={0} disabled>— escoge su columna o «Un único clasificador» —</option>
                      : <option value={0}>— sin mapear —</option>}
                    {/* Nómina no: su clasificador es el código del concepto (`admiteClasificadorUnico`). */}
                    {rc.nombre === clasificadorRol && !esNomina && <option value={-1}>Un único clasificador para todo el archivo</option>}
                    {opciones.map((o) => (
                      <option key={o.index1} value={o.index1}>{o.label}</option>
                    ))}
                  </select>
                  <span className="min-w-0 truncate text-[11px] leading-snug text-ink-400 sm:w-36 sm:shrink-0" title={muestras.join(" · ")}>
                    {muestraTxt}
                  </span>
                </div>
                )}
                {invalido && !conFormula && (
                  <span id={idMensajeCampoMapeo(uid, campoRol)} className="text-[11px] font-medium leading-snug text-err-700">
                    {mensajeError}
                  </span>
                )}
                {motivosDe(rc.nombre).map((m) => (
                  <MotivoCampo
                    key={m.id}
                    motivo={m}
                    letra={m.columna ? letraDe(m.columna) : null}
                    onUsar={(columna) => (rc.nombre === clasificadorRol ? onSelectClasificador(columna) : setCol(rc.nombre, columna))}
                  />
                ))}
                {rc.nombre !== rolValor && notaCampoMapeo(moduloCodigo, rc.nombre) && (
                  <span className="text-[11px] leading-snug text-ink-500">{notaCampoMapeo(moduloCodigo, rc.nombre)}</span>
                )}
                {rc.nombre === rolValor && (
                  <>
                    {conNivelCartera && !conFormula && (
                      <span className="text-[11px] leading-snug text-ink-500">{AYUDA_SALDO_MAPEO}</span>
                    )}
                    {saldoContraEdades && (
                      <span className="text-[11px] leading-snug text-warn-700">
                        <IconoEnTexto name="warn" />La columna {letraDe(columnaSaldo)} no coincide con la suma de las edades en {saldoContraEdades.distintas} de {saldoContraEdades.comparadas} filas de la muestra (por ejemplo, {pesos(saldoContraEdades.ejemplo.saldo)} contra {pesos(saldoContraEdades.ejemplo.edades)}). Este campo es el saldo de cada documento, en su mismo renglón. Si esa columna trae otra cosa, como días o un importe solo en los subtotales, déjalo sin mapear: el saldo sale de las edades, y el subtotal de cada cliente va en «Columna con el importe de los subtotales».
                      </span>
                    )}
                    <NotaFormulaValor moduloCodigo={moduloCodigo} />
                    <EnlaceFormula spec={spec} setSpec={setSpec} rolValor={rolValor} ancho={opciones.length} />
                    {confirmarValorSinImpuestos && (
                      <ConfirmacionIvaValor spec={spec} setSpec={setSpec} rolValor={rolValor} encabezado={analisis.encabezado ?? []} />
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
      </fieldset>

      {conNivelCartera && (
        <div className="flex flex-col gap-2 rounded-md border border-ink-150 bg-ink-50 px-3 py-2.5">
          <fieldset disabled={mapeoBloqueado} className="contents">
          {/* El foco de un error del servidor cae en el contenedor de las tarjetas. */}
          <div
            id={idCampoMapeo(uid, campoTipoFormato)}
            tabIndex={-1}
            aria-invalid={tipoFormatoConError || undefined}
            aria-describedby={tipoFormatoConError ? idMensajeCampoMapeo(uid, campoTipoFormato) : undefined}
            className={`rounded-md outline-none ${tipoFormatoConError ? "p-1.5 ring-1 ring-err-700" : ""}`}
          >
            <PreguntaTipoFormato
              familia={familia}
              etiqueta={
                <span className={tipoFormatoConError ? "text-err-700" : undefined}>
                  Tipo de formato{tipoObligatorio && <span className="text-err-600"> *</span>}
                </span>
              }
              valor={spec.tipoFormato ?? ""}
              onCambiar={(t) => { tocar("tipoFormato"); setTipoFormato(t); }}
              recomendado={marcarRecomendadas ? tipoRecomendado : spec.tipoFormato ? null : tipoSugerido}
              pie={
                <>
                  <span className="text-[11px] leading-snug text-ink-500">
                    {spec.tipoFormato
                      ? `Se valida: ${INFO_TIPO_FORMATO[spec.tipoFormato].controles.join("; ").toLowerCase()}.`
                      : `${tipoObligatorio ? "Elige el tipo." : "Sin declarar:"} Cada fila se toma como ${nivelCartera === "documento" ? "un documento" : "un tercero"}.`}
                    {" "}Un período suma por UN solo nivel: si además cargas el otro, entra como control y se compara tercero por tercero.
                  </span>
                  {faltanTipo.length > 0 && <span className="text-[11px] font-medium leading-snug text-err-700">{faltanTipo.join(" ")}</span>}
                  {tipoFormatoConError && (
                    <span id={idMensajeCampoMapeo(uid, campoTipoFormato)} className="text-[11px] font-medium leading-snug text-err-700">
                      {mensajeError}
                    </span>
                  )}
                </>
              }
            />
          </div>
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] font-medium text-ink-600">¿De dónde es esta cartera?</span>
            <select value={origenCartera} onChange={(e) => setSpec((s) => (s ? { ...s, origenCartera: e.target.value as "nacional" | "exterior" | "mixta" } : s))} className={claseCampo}>
              <option value="nacional">Nacional</option>
              <option value="exterior">Del exterior (se factura en divisa)</option>
              <option value="mixta">Mixta: lo dice la cuenta de cada fila</option>
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 sm:max-w-xs">
            <span className="text-[11px] font-medium text-ink-600">Moneda de los importes</span>
            <select value={monedaArchivo} onChange={(e) => setMonedaArchivo(e.target.value)} className={claseCampo}>
              <option value="COP">Pesos (COP)</option>
              <option value="USD">Dólares (USD)</option>
              <option value="EUR">Euros (EUR)</option>
            </select>
          </label>
          </fieldset>
          {esCarga && (
            <CamposCargueCartera
              spec={spec}
              setSpec={setSpec}
              fechaCorteSugerida={fechaCorteSugerida}
              corteConfirmado={corteConfirmado}
              onConfirmarCorte={onConfirmarCorte}
            />
          )}
          <div className="border-t border-ink-150 pt-2">
            <span className="text-[11px] font-medium text-ink-600">Rangos de vencimiento detectados</span>
            {rangosDetectados.length === 0 ? (
              <p className="mt-1 text-[11px] leading-snug text-ink-500">Ninguno. El saldo saldrá de la columna de total.</p>
            ) : (
              <>
                <ChipsRangos rangos={rangosDetectados} letraDe={letraDe} className="mt-1" />
                <p className="mt-1 text-[11px] leading-snug text-ink-500">El saldo de cada fila es la SUMA de estos rangos; si el archivo trae además una columna de total y no coincide, manda la suma y la diferencia se avisa.</p>
                {rangosCorridos && (
                  <p className="mt-1 text-[11px] leading-snug text-ink-500">
                    El archivo rotula los rangos una o dos columnas al lado de sus cifras: se leen en la columna de las cifras, la que indica cada rango.
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2 rounded-md border border-ink-150 bg-ink-50 px-3 py-2.5">
        <fieldset disabled={mapeoBloqueado} className="contents">
        {modo === "global" ? (
          <span className="text-[11.5px] leading-snug text-ink-600"><b>Clasificador global</b>: todo el archivo se carga bajo un único valor de {clasificadorEtiqueta.toLowerCase()}. En el consolidado le asignas una cuenta.</span>
        ) : !esNomina && (spec.columnas[clasificadorRol] ?? 0) < 1 ? (
          // El agrupador es obligatorio: sin columna (ni «Un único clasificador») no hay nada que
          // preguntar todavía. Nómina no entra aquí: sin código del concepto agrupa por el concepto.
          <span className="text-[11.5px] leading-snug text-err-700">
            <IconoEnTexto name="warn" />{mensajeAgrupadorObligatorio(clasificadorEtiqueta)} Con su columna, aquí se pregunta cómo viene.
          </span>
        ) : (
          <PreguntaModoClasificador
            familia={familia}
            etiqueta={etiquetaAgrupador(clasificadorEtiqueta)}
            valor={modo}
            onCambiar={(m) => { tocar("agrupador"); setModo(m); }}
            recomendado={modoRecomendado}
            pie={(spec.columnas[clasificadorRol] ?? 0) >= 1 && (
              <MuestraDeColumnas
                titulo={`En tu archivo, columna ${letraDe(spec.columnas[clasificadorRol] ?? 0)}:`}
                filas={muestraDe([spec.columnas[clasificadorRol] ?? 0])}
              />
            )}
          />
        )}
        {conNivelCartera && (
          <div className="flex min-w-0 flex-col gap-1 border-t border-ink-150 pt-2">
            <PreguntaModoTercero
              familia={familia}
              etiqueta={etiquetaNit}
              valor={modoTercero}
              onCambiar={(m: ModoTercero) => { tocar("tercero"); setSpec((s) => (s ? conModoTercero(s, m) : s)); }}
              recomendado={terceroPareceCabecera ? "cabecera" : null}
              pie={(spec.columnas.nit ?? 0) >= 1 && (
                <MuestraDeColumnas
                  titulo={(spec.columnas.documento ?? 0) >= 1
                    ? `En tu archivo, NIT (${letraDe(spec.columnas.nit ?? 0)}) | documento (${letraDe(spec.columnas.documento ?? 0)}):`
                    : `En tu archivo, NIT (${letraDe(spec.columnas.nit ?? 0)}):`}
                  filas={muestraDe([spec.columnas.nit ?? 0, ...((spec.columnas.documento ?? 0) >= 1 ? [spec.columnas.documento ?? 0] : [])])}
                />
              )}
            />
            {modoTercero === "cabecera" ? (
              (spec.columnas.documento ?? 0) < 1 ? (
                <span className="text-[11px] font-semibold leading-snug text-err-700">
                  <IconoEnTexto name="warn" />Mapea «Documento / factura»: sin esa columna no se distingue la fila del cliente de sus documentos.
                </span>
              ) : (
                <>
                  <span className="text-[11px] leading-snug text-ink-500">
                    Los documentos heredan «{etiquetaNit}» y el nombre de la fila del cliente, que no suma. Si el nombre comparte columna con otro campo (por ejemplo la fecha), en los documentos se toma el de esa fila.
                  </span>
                  {seccionTapaCabecera && (
                    <span className="text-[11px] font-semibold leading-snug text-err-700">
                      <IconoEnTexto name="warn" />«{clasificadorEtiqueta}» está en la misma columna, en renglones de sección: la fila del cliente se toma como sección y los documentos quedan sin «{etiquetaNit}». Lee «{clasificadorEtiqueta}» de otra columna, o elige un único clasificador para todo el archivo.
                    </span>
                  )}
                </>
              )
            ) : terceroPareceCabecera ? (
              <span className="text-[11px] font-semibold leading-snug text-warn-700">
                <IconoEnTexto name="warn" />En la muestra, «{etiquetaNit}» viene en filas sin documento y los documentos vienen sin él: parece una fila del cliente con sus documentos debajo. Así, los documentos quedarían sin tercero.
              </span>
            ) : null}
          </div>
        )}
        {/* Activos fijos: el grupo trae pegada la cuenta del cliente. Lo que sobra al inicio es del
            FORMATO, así que se declara aquí y viaja con el patrón; la lectura la extrae y el
            Consolidado la homologa como el balance, sin guardarla sola. */}
        {cuentaEnClasificador && (
          <label className="flex min-w-0 flex-col gap-1 border-t border-ink-150 pt-2">
            <span className="text-[11px] font-medium text-ink-600">
              ¿Cuántos caracteres hay ANTES de la cuenta contable dentro de ese código?
            </span>
            <input
              type="number"
              min={0}
              max={20}
              value={spec.prefijoClasificador ?? 0}
              onChange={(e) => {
                const n = Math.max(0, Math.min(20, Math.trunc(Number(e.target.value) || 0)));
                setSpec((s) => (s ? { ...s, prefijoClasificador: n > 0 ? n : undefined } : s));
              }}
              className={`${claseCampo} w-28 tabular-nums`}
            />
            <span className="text-[11px] leading-snug text-ink-500">
              0 si el código empieza por la cuenta («1524010500098»); 2 si viene con una marca delante («AF152805» → 1528).
              Lo que quede sin cuenta legible no se inventa: el renglón sale sin cuenta en el Consolidado y se asigna a mano.
            </span>
            {(() => {
              // Vista previa con la muestra: qué cuenta del cliente saldría de cada código.
              const col = spec.columnas[clasificadorRol] ?? 0;
              if (col < 1) return null;
              const valores = [...new Set((analisis.muestraFilas ?? []).map((f) => celdaTxt(f[col - 1] ?? null)).filter(Boolean))].slice(0, 4);
              if (valores.length === 0) return null;
              return (
                <span className="text-[11px] leading-snug text-ink-600">
                  {valores.map((v) => {
                    const cuenta = cuentaDelClasificador(v, spec.prefijoClasificador);
                    return `${v} → ${cuenta ?? "sin cuenta"}`;
                  }).join(" · ")}
                </span>
              );
            })()}
          </label>
        )}
        {/* Nómina: un solo «Valor» en positivo y sin columna de tipo (NOMINAI): qué códigos restan. */}
        {esNomina && !valorPorColumnasAparte && (
          <RangosCodigosNomina campo="codigosDeduccion" analisis={analisis} spec={spec} setSpec={setSpec} />
        )}
        {/* Nómina: qué códigos de concepto deja fuera el formato (ZARZAL: 500-1000). */}
        {esNomina && <RangosCodigosNomina campo="codigosExcluidos" analisis={analisis} spec={spec} setSpec={setSpec} />}
        {modo === "seccion" && (
          <label className="flex min-w-0 flex-col gap-1 border-t border-ink-150 pt-2">
            <span className="text-[11px] font-medium text-ink-600">¿Cómo se distingue el renglón de título de los renglones que agrupa?</span>
            <select value={valorSenal} onChange={(e) => setSenalSeccion(e.target.value)} className={claseCampo}>
              {!valorSenal && <option value="" disabled>— Elige una opción —</option>}
              {opcionesSenal.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
            </select>
            <span className="text-[11px] leading-snug text-ink-500">
              Si el título va en negrita y los renglones de abajo no, elige «Por la negrita». Elige una columna solo si en el título viene vacía y en todos los renglones de abajo trae dato: un renglón de abajo con esa columna vacía se tomaría como título. La negrita se reconoce siempre que el archivo la traiga; revisa el resultado en la prueba del mapeo.
            </span>
            {!valorSenal && (
              <span className="text-[11px] font-semibold leading-snug text-err-700">
                <IconoEnTexto name="warn" />Elige cómo se reconoce el renglón de título: sin esto el mapeo no se puede guardar.
              </span>
            )}
          </label>
        )}
        <div className="flex min-w-0 flex-col gap-1 border-t border-ink-150 pt-2">
          <PreguntaTotales
            familia={familia}
            etiqueta={<>¿El archivo trae subtotales o un total al pie?</>}
            valor={modoSubtotales}
            onCambiar={setModoSubtotales}
            recomendado={totalesRecomendados?.modo}
            pie={
              <span className="text-[11px] leading-snug text-ink-500">
                {totalesRecomendados && <b className="block font-semibold text-ink-700">{totalesRecomendados.motivo}</b>}
                Subtotales: uno por cliente, cuenta o grupo (por ejemplo «Total cliente»). Total al pie: el del final del archivo, que además se señala en la carga. Ninguno se carga como movimiento: el borrador los compara con la suma de los movimientos y avisa si no cuadran.
                {esCarga ? " El perfil recuerda el modo y la columna; la fila exacta se ubica de nuevo en cada archivo." : " El patrón recuerda el modo y la columna; la fila exacta se pide en cada carga."}
              </span>
            }
          />
          {totalSumado && (
            <Alerta nivel="accion" rotulo="Revisar" titulo={`La fila ${totalSumado.filaNum} dice «${totalSumado.texto}»`}>
              Está en {totalSumado.celda}: con «No trae totales» se lee como un renglón más y el total del archivo se suma dos veces. Elige «Solo las que dicen «Total»».
            </Alerta>
          )}
        </div>
        </fieldset>
        {modoSubtotales === "manual" && (
          <div className="flex flex-col gap-2 rounded-md border border-ink-200 bg-white px-3 py-2.5">
            <fieldset disabled={mapeoBloqueado} className="contents">
            <label className="flex min-w-0 flex-col gap-1">
              <span className="text-[11px] font-medium text-ink-600">Columna que marca los subtotales <span className="text-err-600">*</span></span>
              <select value={colSubtotales} onChange={(e) => setColumnaMarcaTotales(Number(e.target.value))} className={claseCampo}>
                <option value={0}>— elige —</option>
                {opciones.map((opcion) => (
                  <option key={opcion.index1} value={opcion.index1}>{opcion.label}</option>
                ))}
              </select>
            </label>
            </fieldset>
            {esCarga ? marcaTotalesCarga : (
              <label className="flex min-w-0 flex-col gap-1">
                <span className="text-[11px] font-medium text-ink-600">Texto que marca los subtotales (opcional)</span>
                <input
                  type="text"
                  maxLength={80}
                  value={spec.subtotalesTexto ?? ""}
                  onChange={(e) => { tocar("totales"); setSpec((s) => (s ? { ...s, subtotalesTexto: e.target.value || undefined } : s)); }}
                  placeholder="Vacío = cualquier valor en esa columna"
                  className={claseCampo}
                />
              </label>
            )}
            <fieldset disabled={mapeoBloqueado} className="contents">
            <label className="flex min-w-0 flex-col gap-1">
              <span className="text-[11px] font-medium text-ink-600">Columna con el importe de los subtotales (opcional)</span>
              <select
                value={spec.subtotalesImporteColumna ?? 0}
                onChange={(e) => {
                  const columna = Number(e.target.value);
                  tocar("totales");
                  setSpec((s) => (s ? { ...s, subtotalesImporteColumna: columna >= 1 ? columna : undefined } : s));
                }}
                className={claseCampo}
              >
                <option value={0}>— la suma de la misma fila —</option>
                {opciones.map((opcion) => (
                  <option key={opcion.index1} value={opcion.index1}>{opcion.label}</option>
                ))}
              </select>
              <span className="text-[11px] leading-snug text-ink-500">
                Si el subtotal trae su importe en otra columna (por ejemplo «Total Cliente» con el subtotal del cliente en la M), indícala. Solo se lee en los subtotales: ese importe se compara contra la suma de sus documentos y la de sus edades.
              </span>
            </label>
            </fieldset>
          </div>
        )}
      </div>
    </div>
  );
}
