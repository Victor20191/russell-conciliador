import { describe, expect, it } from "vitest";
import { cuerpoBinario } from "@/lib/modulos/respuesta-archivo";

describe("cuerpoBinario", () => {
  it("entrega solo los bytes del archivo aunque el Buffer viva en la memoria compartida de Node", () => {
    const vecino = Buffer.from("datos de otro archivo");
    const archivo = Buffer.from("contenido propio");
    // La premisa: Node guarda los Buffer pequeños en un bloque común más grande.
    expect(archivo.buffer.byteLength).toBeGreaterThan(archivo.byteLength);

    const cuerpo = cuerpoBinario(archivo);
    expect(cuerpo.byteLength).toBe(archivo.byteLength);
    expect(Buffer.from(cuerpo).toString()).toBe("contenido propio");
    expect(Buffer.from(cuerpo).includes(vecino)).toBe(false);
  });

  it("entrega una copia: cambiarla no toca el original", () => {
    const original = new Uint8Array([1, 2, 3]);
    new Uint8Array(cuerpoBinario(original))[0] = 9;
    expect([...original]).toEqual([1, 2, 3]);
  });
});
