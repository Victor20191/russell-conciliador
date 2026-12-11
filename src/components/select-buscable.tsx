"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icons";

export type OpcionBuscable = {
  value: string;
  label: string;
  sublabel?: string;
};

const LIMITE_OPCIONES = 50;

const soloDigitos = (valor: string) => valor.replace(/\D/g, "");

export const normalizarBusqueda = (valor: string) =>
  valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-CO")
    .trim();

export function coincideOpcionBuscable(opcion: OpcionBuscable, busqueda: string): boolean {
  const texto = normalizarBusqueda(busqueda);
  if (!texto) return true;
  if (normalizarBusqueda(opcion.label).includes(texto)) return true;
  if (opcion.sublabel) {
    if (normalizarBusqueda(opcion.sublabel).includes(texto)) return true;
    const digitos = soloDigitos(busqueda);
    if (digitos.length > 0 && soloDigitos(opcion.sublabel).includes(digitos)) return true;
  }
  return false;
}

/**
 * El texto que se ofrece agregar como opción nueva («Agregar "Itag" como municipio nuevo»): lo escrito,
 * sin espacios sobrantes, si no es vacío ni igual (sin tildes ni mayúsculas) a una opción que ya existe.
 */
export function textoParaAgregar(busqueda: string, opciones: readonly OpcionBuscable[]): string | null {
  const texto = busqueda.replace(/\s+/g, " ").trim();
  if (!texto) return null;
  const normalizado = normalizarBusqueda(texto);
  return opciones.some((opcion) => normalizarBusqueda(opcion.label) === normalizado) ? null : texto;
}

/** Opción al final de la lista para agregar lo escrito como un elemento nuevo. */
export type AgregarOpcionBuscable = {
  /** Lo que dice la opción: «Agregar "Itag" como municipio nuevo». */
  etiqueta: (texto: string) => string;
  alAgregar: (texto: string) => void;
};

export function SelectBuscable({
  opciones,
  value,
  onChange,
  placeholder = "Buscar…",
  sinResultados = "No se encontraron opciones.",
  className = "",
  permitirLimpiar = true,
  ariaLabel,
  cargando = false,
  agregar,
}: {
  opciones: OpcionBuscable[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  sinResultados?: string;
  className?: string;
  permitirLimpiar?: boolean;
  ariaLabel?: string;
  cargando?: boolean;
  /** Con esta opción, lo escrito que no está en la lista se ofrece al final para agregarlo. */
  agregar?: AgregarOpcionBuscable;
}) {
  const [seleccionLocal, setSeleccionLocal] = useState<string | null>(null);
  const [valorRecibido, setValorRecibido] = useState(value);
  const valorEfectivo = valorRecibido === value ? (seleccionLocal ?? value) : value;
  const seleccionada = opciones.find((opcion) => opcion.value === valorEfectivo) ?? null;
  const [busqueda, setBusqueda] = useState("");
  const [abierto, setAbierto] = useState(false);
  const [indiceActivoLocal, setIndiceActivo] = useState<number | null>(null);
  const contenedorRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const idBase = useId();
  const listboxId = `${idBase}-lista`;

  const coincidencias = useMemo(() => {
    if (!busqueda.trim()) return opciones;
    return opciones.filter((opcion) => coincideOpcionBuscable(opcion, busqueda));
  }, [busqueda, opciones]);

  const opcionesVisibles = useMemo(
    () => coincidencias.slice(0, LIMITE_OPCIONES),
    [coincidencias],
  );

  // Descarta la selección optimista antes de pintar un valor nuevo del padre.
  // El ajuste condicionado evita el render adicional de un efecto y conserva el foco.
  if (valorRecibido !== value) {
    setValorRecibido(value);
    setSeleccionLocal(null);
    setIndiceActivo(null);
  }
  const indiceSeleccionado = opcionesVisibles.findIndex((opcion) => opcion.value === valorEfectivo);
  // La opción «Agregar …» va después de las coincidencias y se recorre con el teclado como una más.
  const textoNuevo = agregar ? textoParaAgregar(busqueda, opciones) : null;
  const idAgregar = `${idBase}-agregar`;
  const totalItems = opcionesVisibles.length + (textoNuevo ? 1 : 0);
  const indiceActivo = Math.max(
    0,
    Math.min(indiceActivoLocal ?? indiceSeleccionado, totalItems - 1),
  );
  const activaEsAgregar = textoNuevo != null && indiceActivo === opcionesVisibles.length;

  useEffect(() => {
    const cerrarAlHacerClickAfuera = (event: PointerEvent) => {
      if (!contenedorRef.current?.contains(event.target as Node)) {
        setAbierto(false);
        setBusqueda("");
      }
    };
    document.addEventListener("pointerdown", cerrarAlHacerClickAfuera);
    return () => document.removeEventListener("pointerdown", cerrarAlHacerClickAfuera);
  }, []);

  useEffect(() => {
    if (!abierto) return;
    const opcion = opcionesVisibles[indiceActivo];
    const id = opcion ? `${idBase}-opcion-${opcion.value}` : activaEsAgregar ? idAgregar : null;
    if (id) document.getElementById(id)?.scrollIntoView({ block: "nearest" });
  }, [abierto, idBase, indiceActivo, opcionesVisibles, activaEsAgregar, idAgregar]);

  const agregarNuevo = (texto: string) => {
    setBusqueda("");
    setAbierto(false);
    setIndiceActivo(null);
    agregar?.alAgregar(texto);
  };

  const elegir = (opcion: OpcionBuscable) => {
    setBusqueda("");
    setAbierto(false);
    setIndiceActivo(null);
    setSeleccionLocal(opcion.value);
    onChange(opcion.value);
  };

  const limpiarSeleccion = () => {
    setBusqueda("");
    setAbierto(true);
    setIndiceActivo(0);
    if (permitirLimpiar) {
      setSeleccionLocal("");
      onChange("");
    }
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const actualizarBusqueda = (texto: string) => {
    setBusqueda(texto);
    setAbierto(true);
    setIndiceActivo(0);
  };

  return (
    <div
      ref={contenedorRef}
      className={`relative ${className}`}
      onBlur={(event) => {
        if (!contenedorRef.current?.contains(event.relatedTarget as Node)) {
          setAbierto(false);
          setBusqueda("");
        }
      }}
    >
      <div className="flex items-center rounded-md border border-ink-200 bg-white text-ink-400 transition focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100">
        <Icon name="search" size={14} className="ml-2.5 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-label={ariaLabel}
          aria-controls={listboxId}
          aria-expanded={abierto}
          aria-activedescendant={
            abierto && opcionesVisibles[indiceActivo]
              ? `${idBase}-opcion-${opcionesVisibles[indiceActivo].value}`
              : abierto && activaEsAgregar
                ? idAgregar
                : undefined
          }
          value={busqueda !== "" ? busqueda : (seleccionada?.label ?? "")}
          placeholder={placeholder}
          onFocus={() => {
            if (!abierto) setIndiceActivo(null);
            setAbierto(true);
            requestAnimationFrame(() => inputRef.current?.select());
          }}
          onClick={() => {
            if (busqueda === "") {
              inputRef.current?.select();
            }
          }}
          onChange={(event) => actualizarBusqueda(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setAbierto(true);
              if (totalItems > 0) {
                setIndiceActivo(Math.min(indiceActivo + 1, totalItems - 1));
              }
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setAbierto(true);
              if (totalItems > 0) {
                setIndiceActivo(Math.max(indiceActivo - 1, 0));
              }
            } else if (event.key === "Enter" && abierto && opcionesVisibles[indiceActivo]) {
              event.preventDefault();
              elegir(opcionesVisibles[indiceActivo]);
            } else if (event.key === "Enter" && abierto && activaEsAgregar && textoNuevo) {
              event.preventDefault();
              agregarNuevo(textoNuevo);
            } else if (event.key === "Escape") {
              setAbierto(false);
              setBusqueda("");
            }
          }}
          className="min-w-0 flex-1 bg-transparent px-2.5 py-2 text-[12.5px] text-ink-700 outline-none placeholder:text-ink-400"
        />

        {cargando && (
          <span
            role="status"
            aria-label="Cargando…"
            className="inline-flex shrink-0 items-center justify-center px-1 text-blue-600"
          >
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-blue-600 border-r-transparent motion-reduce:animate-none" />
          </span>
        )}

        {!cargando && (busqueda !== "" || (permitirLimpiar && valorEfectivo !== "")) && (
          <button
            type="button"
            onClick={limpiarSeleccion}
            aria-label="Limpiar selección"
            className="rounded p-1 text-ink-400 transition hover:bg-ink-50 hover:text-ink-700"
          >
            <Icon name="x" size={13} />
          </button>
        )}
        <button
          type="button"
          disabled={cargando}
          onClick={() => {
            if (cargando) return;
            if (!abierto) setIndiceActivo(null);
            setAbierto((actual) => !actual);
            inputRef.current?.focus();
          }}
          aria-label={abierto ? "Cerrar lista" : "Mostrar lista"}
          className="mr-1 rounded p-1 text-ink-400 transition hover:bg-ink-50 hover:text-ink-700 disabled:opacity-60"
        >
          <Icon name="chev-d" size={14} className={`transition ${abierto ? "rotate-180" : ""}`} />
        </button>
      </div>

      {abierto && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute top-full z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-md border border-ink-200 bg-white p-1 shadow-lg"
        >
          {opcionesVisibles.length > 0 ? (
            <>
              {opcionesVisibles.map((opcion, index) => (
                <div
                  key={opcion.value}
                  id={`${idBase}-opcion-${opcion.value}`}
                  role="option"
                  aria-selected={opcion.value === valorEfectivo}
                  onMouseEnter={() => setIndiceActivo(index)}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    elegir(opcion);
                  }}
                  className={`flex cursor-pointer items-center justify-between gap-3 rounded px-2.5 py-2 text-[12.5px] transition ${
                    index === indiceActivo ? "bg-blue-50 text-navy-800" : "text-ink-700 hover:bg-ink-50"
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                    <span className="min-w-0 truncate font-medium">{opcion.label}</span>
                    {opcion.sublabel && (
                      <span className="shrink-0 tabular-nums text-[11.5px] text-ink-500">
                        {opcion.sublabel}
                      </span>
                    )}
                  </div>
                  {opcion.value === valorEfectivo && <Icon name="check" size={13} className="ml-1 shrink-0 text-ok-600" />}
                </div>
              ))}
              {coincidencias.length > opcionesVisibles.length && (
                <p className="border-t border-ink-100 px-2.5 py-2 text-[11px] text-ink-500">
                  Mostrando 50 de {coincidencias.length} opciones. Escribe más para precisar la búsqueda.
                </p>
              )}
            </>
          ) : (
            !textoNuevo && <p className="px-2.5 py-3 text-center text-[12px] text-ink-500">{sinResultados}</p>
          )}
          {textoNuevo && agregar && (
            <div
              id={idAgregar}
              role="option"
              aria-selected={false}
              onMouseEnter={() => setIndiceActivo(opcionesVisibles.length)}
              onMouseDown={(event) => {
                event.preventDefault();
                agregarNuevo(textoNuevo);
              }}
              className={`flex cursor-pointer items-center gap-2 rounded border-t border-ink-100 px-2.5 py-2 text-[12.5px] font-semibold transition ${
                activaEsAgregar ? "bg-blue-50 text-navy-800" : "text-blue-700 hover:bg-ink-50"
              }`}
            >
              <Icon name="plus" size={13} className="shrink-0" />
              <span className="min-w-0 truncate">{agregar.etiqueta(textoNuevo)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
