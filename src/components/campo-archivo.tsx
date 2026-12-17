"use client";

import { useEffect, useRef, useState, type ComponentProps, type Ref } from "react";

/** Botón de la marca (azul): el de la mayoría de las cargas. */
export const BOTON_ARCHIVO_PRIMARIO = "bg-navy-700 px-3 py-2 text-[12.5px] font-semibold text-white group-hover:bg-navy-600";
/** Botón discreto (gris), para cargas dentro de un formulario más grande. */
export const BOTON_ARCHIVO_SUAVE = "rounded-md bg-ink-100 px-3 py-1.5 text-[12px] font-semibold text-ink-700 group-hover:bg-ink-200";

function describir(archivos: FileList | null | undefined): string {
  if (!archivos || archivos.length === 0) return "";
  return archivos.length === 1 ? archivos[0].name : `${archivos.length} archivos`;
}

/**
 * Campo para adjuntar archivos con el texto en español. El botón del `<input
 * type="file">` lo dibuja el navegador en SU idioma («Browse…», «Choose File»), sin
 * forma de cambiarlo; aquí el input sigue siendo el dueño del archivo —recibe el clic,
 * lo que se arrastra y se suelta, `name`, `required`, `onChange` y la `ref`— pero
 * queda transparente encima de un botón «Elegir archivo» y del nombre elegido.
 */
export function CampoArchivo({
  className = "",
  claseBoton = BOTON_ARCHIVO_PRIMARIO,
  nombre,
  textoVacio = "Ningún archivo seleccionado",
  ref,
  onChange,
  multiple,
  title,
  ...resto
}: Omit<ComponentProps<"input">, "type" | "ref"> & {
  /** Aspecto del contenedor (borde, fondo, letra). */
  className?: string;
  /** Aspecto del botón: `BOTON_ARCHIVO_PRIMARIO`, `BOTON_ARCHIVO_SUAVE` u otro. */
  claseBoton?: string;
  /** Lo que se muestra junto al botón; por defecto, el nombre de lo elegido. */
  nombre?: string;
  textoVacio?: string;
  ref?: Ref<HTMLInputElement>;
}) {
  const entrada = useRef<HTMLInputElement | null>(null);
  const [elegido, setElegido] = useState("");
  const [arrastrando, setArrastrando] = useState(false);

  // Quien lo usa a veces lo vacía a mano (`input.value = ""`) para volver a aceptar el
  // mismo archivo; eso no dispara eventos. Se envuelve el `value` de ESTE input
  // (encadenando el que ya puso React, que vigila los cambios) para que el nombre
  // mostrado lo siga. Un `reset` del formulario también lo limpia.
  useEffect(() => {
    const input = entrada.current;
    if (!input) return;
    const propio = Object.getOwnPropertyDescriptor(input, "value");
    const previo = propio ?? Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    if (previo?.get && previo.set && previo.configurable !== false) {
      const { get, set } = previo;
      Object.defineProperty(input, "value", {
        configurable: true,
        get() {
          return get.call(this);
        },
        set(valor: string) {
          set.call(this, valor);
          setElegido(describir(input.files));
        },
      });
    }
    const alReiniciar = () => setElegido("");
    const formulario = input.form;
    formulario?.addEventListener("reset", alReiniciar);
    return () => {
      formulario?.removeEventListener("reset", alReiniciar);
      if (propio) Object.defineProperty(input, "value", propio);
      else delete (input as { value?: string }).value;
    };
  }, []);

  const asignarRef = (nodo: HTMLInputElement | null) => {
    entrada.current = nodo;
    if (typeof ref === "function") ref(nodo);
    else if (ref) ref.current = nodo;
  };

  const texto = nombre ?? elegido;
  return (
    <span
      data-arrastrando={arrastrando || undefined}
      className={`group relative flex min-w-0 items-center gap-3 overflow-hidden has-[:disabled]:opacity-60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue-400 data-[arrastrando]:ring-2 data-[arrastrando]:ring-blue-400 ${className}`}
    >
      <span aria-hidden="true" className={`shrink-0 ${claseBoton}`}>
        {multiple ? "Elegir archivos" : "Elegir archivo"}
      </span>
      <span aria-hidden="true" className={`min-w-0 truncate pr-2 ${texto ? "" : "text-ink-500"}`}>
        {texto || textoVacio}
      </span>
      <input
        {...resto}
        ref={asignarRef}
        type="file"
        multiple={multiple}
        // Sin `title`, el navegador pone su propio aviso en inglés («No file chosen»).
        title={title ?? ""}
        onChange={(evento) => {
          setElegido(describir(evento.currentTarget.files));
          setArrastrando(false);
          onChange?.(evento);
        }}
        onDragEnter={() => setArrastrando(true)}
        onDragLeave={() => setArrastrando(false)}
        onDrop={() => setArrastrando(false)}
        // `opacity-0!`: `globals.css` devuelve la opacidad a 1 en todo input deshabilitado.
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0! disabled:cursor-not-allowed"
      />
    </span>
  );
}
