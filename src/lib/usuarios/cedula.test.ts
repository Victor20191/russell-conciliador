import { expect, test } from "vitest";
import { UserCreateSchema, UserUpdateSchema } from "@/lib/definitions";
import { limpiarCedula, rolExigeCedula } from "./cedula";

const base = { id: 1, email: "a@b.co", name: "Ana", role: "Staff", active: true };
const errorCedula = (datos: object) =>
  UserUpdateSchema.safeParse(datos).error?.issues.some((i) => i.path[0] === "cedula") ?? false;

test("la cédula es obligatoria para el equipo activo", () => {
  expect(errorCedula(base)).toBe(true);
  expect(errorCedula({ ...base, cedula: " . " })).toBe(true);
  expect(errorCedula({ ...base, cedula: "1.020.429.217" })).toBe(false);
});

test("no se exige a cuentas administrativas ni inactivas", () => {
  expect(errorCedula({ ...base, role: "Administrador" })).toBe(false);
  expect(errorCedula({ ...base, active: false })).toBe(false);
});

test("también al crear", () => {
  const nuevo = { email: "a@b.co", name: "Ana", role: "Senior", initials: "AN", password: "Clave-Segura-2026*" };
  expect(UserCreateSchema.safeParse(nuevo).error?.issues.map((i) => i.path[0])).toContain("cedula");
});

test("limpia puntos, espacios y guiones", () => {
  expect(limpiarCedula("1.020.429-217")).toBe("1020429217");
  expect(limpiarCedula(null)).toBeNull();
  expect(rolExigeCedula("Consulta")).toBe(false);
});
