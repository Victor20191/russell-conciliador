"use client";

import { useState, useTransition } from "react";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { editarConceptoNomina } from "@/app/actions/import-conceptos-nomina";
import { notifyError, notifyInfo, notifySuccess } from "@/lib/client-notifications";
import { GRUPOS_CONCEPTO_NOMINA } from "@/lib/modulos/nomina/grupos-concepto";
import type { CuentaEditada } from "@/lib/modulos/nomina/editar-concepto";
import type { ConceptoRow } from "./conceptos-nomina-client";

const CLASE_CAMPO =
  "w-full rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[12.5px] text-ink-700 outline-none placeholder:text-ink-400 focus:border-blue-400";
const CLASE_ETIQUETA = "text-[11.5px] font-medium text-ink-600";

/**
 * Edición a mano de un concepto de nómina: nombre, grupo, centro de costo y cuentas. El código
 * (la llave con que se lee el archivo de nómina) no se cambia aquí: para eso se elimina y se carga.
 */
export function EditarConceptoModal({
  concepto,
  cuentasRussell,
  onClose,
  onGuardado,
}: {
  concepto: ConceptoRow;
  /** Cuentas Russell de 6 de la cédula de Nómina, para elegir a mano. */
  cuentasRussell: { codigo: string; nombre: string }[];
  onClose: () => void;
  onGuardado: () => void;
}) {
  const [descripcion, setDescripcion] = useState(concepto.concepto ?? "");
  const [grupo, setGrupo] = useState(concepto.grupoId ?? "");
  const [agrupador, setAgrupador] = useState(concepto.agrupador);
  const [cuentas, setCuentas] = useState<CuentaEditada[]>(
    concepto.cuentas.map((c) => ({ cuentaCliente: c.cuentaCliente, russell: c.codigo })),
  );
  const [guardando, iniciarGuardado] = useTransition();

  // Una cuenta Russell que el concepto ya tiene y no está en la lista (cuenta antigua de 4 dígitos)
  // se ofrece igual, para que el selector la muestre y se conserve.
  const codigosLista = new Set(cuentasRussell.map((c) => c.codigo));
  const actualesFuera = [...new Set(concepto.cuentas.map((c) => c.codigo).filter((c) => c && !codigosLista.has(c)))];

  const cambiarCuenta = (i: number, cambio: Partial<CuentaEditada>) =>
    setCuentas((previas) => previas.map((c, j) => (j === i ? { ...c, ...cambio } : c)));

  const guardar = () => {
    iniciarGuardado(async () => {
      const res = await editarConceptoNomina({
        clienteId: concepto.clienteId,
        codigo: concepto.codigo,
        agruparPor: concepto.agruparPor,
        capa: concepto.capa,
        agrupadorActual: concepto.agrupador,
        agrupador,
        descripcion,
        grupo,
        cuentas,
      });
      if (!res.ok) {
        notifyError("No se pudo guardar el concepto.", res.message);
        return;
      }
      notifySuccess(res.message);
      if (res.avisos?.length) notifyInfo("Revisa las cuentas nuevas", res.avisos.join(" "));
      onGuardado();
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={concepto.capa === "manual" ? "Editar concepto · asignado en el Consolidado" : "Editar concepto · catálogo cargado"}
      size="2xl"
      footer={
        <button
          type="button"
          onClick={guardar}
          disabled={guardando}
          className="ml-auto rounded-md bg-navy-700 px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60"
        >
          {guardando ? "Guardando…" : "Guardar cambios"}
        </button>
      }
    >
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-md border border-ink-150 bg-ink-50 px-3 py-2 text-[12.5px] text-ink-600">
          <span>
            Cliente <span className="font-semibold text-ink-800">{concepto.clienteNombre}</span>
          </span>
          <span>
            {concepto.agruparPor === "codigo" ? "Código" : concepto.agruparPor === "cuenta" ? "Cuenta (llave)" : "Nombre (llave)"}{" "}
            <span className="font-semibold tabular-nums text-ink-800">{concepto.codigo}</span>
          </span>
          <span className="text-[11.5px] text-ink-500">
            La llave no se edita: es con la que se lee el archivo de nómina. Para cambiarla, elimina el concepto y cárgalo.
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 sm:col-span-2">
            <span className={CLASE_ETIQUETA}>Nombre del concepto</span>
            <input
              type="text"
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              maxLength={200}
              placeholder="Vacío = el Consolidado muestra el nombre que trae el archivo de nómina"
              className={CLASE_CAMPO}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={CLASE_ETIQUETA}>Grupo de cuenta contable</span>
            <select value={grupo} onChange={(e) => setGrupo(e.target.value)} className={CLASE_CAMPO}>
              <option value="">— sugerir por la subcuenta o el nombre —</option>
              {GRUPOS_CONCEPTO_NOMINA.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.etiqueta}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={CLASE_ETIQUETA}>Centro de costo / clase</span>
            <input
              type="text"
              value={agrupador}
              onChange={(e) => setAgrupador(e.target.value)}
              maxLength={120}
              placeholder="Vacío = aplica a todos los centros"
              className={CLASE_CAMPO}
            />
          </label>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className={CLASE_ETIQUETA}>Cuentas del concepto</span>
          <div className="overflow-hidden rounded-md border border-ink-150">
            <table className="w-full text-[12.5px]">
              <thead className="bg-ink-50 text-left text-[11px] uppercase tracking-wider text-ink-500">
                <tr>
                  <th className="px-2.5 py-1.5 font-semibold">Cuenta del cliente</th>
                  <th className="px-2.5 py-1.5 font-semibold">Cuenta Russell</th>
                  <th className="w-10 px-2.5 py-1.5" aria-label="Quitar" />
                </tr>
              </thead>
              <tbody>
                {cuentas.map((c, i) => (
                  <tr key={i} className="border-t border-ink-100">
                    <td className="px-2.5 py-1.5 align-top">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={c.cuentaCliente}
                        onChange={(e) => cambiarCuenta(i, { cuentaCliente: e.target.value })}
                        placeholder="51050601 (opcional)"
                        aria-label={`Cuenta del cliente ${i + 1}`}
                        className={`${CLASE_CAMPO} tabular-nums`}
                      />
                    </td>
                    <td className="px-2.5 py-1.5 align-top">
                      <select
                        value={c.russell}
                        onChange={(e) => cambiarCuenta(i, { russell: e.target.value })}
                        aria-label={`Cuenta Russell ${i + 1}`}
                        className={`${CLASE_CAMPO} tabular-nums`}
                      >
                        <option value="">— sin asignar · automática —</option>
                        {actualesFuera.map((codigo) => (
                          <option key={codigo} value={codigo}>
                            {codigo} · la que tiene hoy
                          </option>
                        ))}
                        {cuentasRussell.map((r) => (
                          <option key={r.codigo} value={r.codigo}>
                            {r.codigo} · {r.nombre}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2.5 py-1.5 text-right align-top">
                      <button
                        type="button"
                        onClick={() => setCuentas((previas) => previas.filter((_, j) => j !== i))}
                        title="Quitar esta cuenta"
                        aria-label={`Quitar la cuenta ${i + 1}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-ink-200 bg-white text-ink-600 transition hover:border-err-300 hover:bg-err-50 hover:text-err-700"
                      >
                        <Icon name="trash" size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
                {cuentas.length === 0 && (
                  <tr>
                    <td colSpan={3} className="px-2.5 py-3 text-center text-[12px] text-ink-400">
                      Sin cuentas. Agrega al menos una; para quitar el concepto, usa la papelera de la tabla.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <button
            type="button"
            onClick={() => setCuentas((previas) => [...previas, { cuentaCliente: "", russell: "" }])}
            className="inline-flex w-fit items-center gap-1.5 rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[12px] font-semibold text-ink-700 transition hover:bg-ink-50"
          >
            <Icon name="plus" size={12} /> Agregar cuenta
          </button>
          <p className="text-[11.5px] leading-relaxed text-ink-500">
            Las cuentas que no cambias se guardan como están. En una cuenta nueva con «sin asignar · automática», la
            plataforma la lleva a Russell como en la carga (homologación del balance o estructura PUC); las de control y
            las de clase «00» quedan sin cuenta Russell. La cuenta del cliente es opcional si eliges la cuenta Russell.
          </p>
        </div>
      </div>
    </Modal>
  );
}
