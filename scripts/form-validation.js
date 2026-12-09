export class InputValidationError extends Error {}

const validationResponses = new Set([
  "Ingresá un correo electrónico válido.","Ingresá un celular válido o dejalo vacío.",
  "Ingresá un usuario de hasta 120 caracteres.","Ingresá un nombre de hasta 100 caracteres.",
  "Ingresá un título de hasta 100 caracteres.","Ese correo ya está inscripto.",
  "Las fechas nuevas deben ser desde hoy y el cierre debe ser anterior a la entrega.",
  "Para reabrir un sorteo realizado, confirmá que se anulen las asignaciones.",
  "Ajustá el cierre para cambiar el cupo de un sorteo cerrado o realizado. El cupo fijo debe cubrir a los inscriptos y no superar 50.",
  "La nueva contraseña no cumple la política de seguridad.",
  "Elegí un sorteo vigente en el que participes.",
  "Escribí ELIMINAR para confirmar.","Escribí SORTEAR para confirmar.","Escribí RESTAURAR para confirmar."
]);

export function isInputValidation(error) {
  return error instanceof InputValidationError ||
    (error?.code === "P0001" && validationResponses.has(error.message));
}

export function fieldValidationMessage(field) {
  const {validity} = field;
  if (validity.customError) return field.validationMessage;
  const label = field.labels?.[0]?.textContent.trim();
  if (validity.valueMissing) {
    return field.dataset.missing || (label ? "Completá el campo «" + label + "»." : "Completá el campo obligatorio.");
  }
  if (validity.typeMismatch && field.type === "email") return "Ingresá un correo válido, por ejemplo nombre@dominio.com.";
  if (validity.patternMismatch) return field.dataset.format || "Revisá el formato indicado en el campo.";
  if (validity.tooShort) return "Ingresá al menos " + field.minLength + " caracteres.";
  if (validity.tooLong) return "Ingresá hasta " + field.maxLength + " caracteres.";
  if (validity.badInput || validity.stepMismatch) return "Ingresá un número entero.";
  if (validity.rangeUnderflow || validity.rangeOverflow) {
    if (field.type === "date") return "Elegí una fecha dentro del rango indicado.";
    return "Ingresá un número entre " + field.min + " y " + field.max + ".";
  }
  return "Revisá el dato ingresado.";
}
