const assert = require("node:assert/strict");
const {test} = require("node:test");

test("la validación nativa indica el requisito del campo en español",async ()=>{
  const {fieldValidationMessage} = await import("../scripts/form-validation.js");
  const field = {
    validity:{valueMissing:true}, dataset:{}, labels:[{textContent:"Código del sorteo"}]
  };
  assert.equal(fieldValidationMessage(field),"Completá el campo «Código del sorteo».");
  assert.equal(fieldValidationMessage({...field,validity:{patternMismatch:true},dataset:{format:"Escribí SORTEAR."}}),
    "Escribí SORTEAR.");
  assert.equal(fieldValidationMessage({...field,validity:{rangeOverflow:true},min:"2",max:"50"}),
    "Ingresá un número entre 2 y 50.");
});

test("los avisos de validación no entran al registrador de errores técnicos",async ()=>{
  const {isInputValidation,InputValidationError} = await import("../scripts/form-validation.js");
  const {createNotifier} = await import("../scripts/notifications.js");
  assert.equal(isInputValidation(new InputValidationError("Falta un dato")),true);
  assert.equal(isInputValidation({code:"P0001",message:"Ese correo ya está inscripto."}),true);
  assert.equal(isInputValidation({code:"P0001",message:"Error interno"}),false);
  assert.equal(isInputValidation({code:"42501",message:"Ese correo ya está inscripto."}),false);

  const messages = [];
  const elements = {};
  const notice = {
    dataset:{},
    querySelector: selector => elements[selector] ??= {
      setAttribute(name,value) { this[name] = value; },
      addEventListener(name,listener) { this[name] = listener; }
    }
  };
  global.document = {querySelectorAll:()=>[],body:{append(){}}};
  try {
    const notify = createNotifier(notice,message=>messages.push(message));
    notify("Completá el campo","validation");
    assert.equal(elements[".notice-text"].role,"alert");
    assert.equal(elements.p.textContent,"Completá el campo");
    assert.deepEqual(messages,[]);
    notify("Falló la consulta","error");
    assert.deepEqual(messages,["Falló la consulta"]);
    elements[".notice-close"].click();
    assert.equal(notice.hidden,true);
    notify("Sesión cerrada por inactividad.","info");
    assert.equal(notice.hidden,false);
    assert.equal(elements[".notice-text"].role,"status");
    assert.deepEqual(messages,["Falló la consulta"]);
    notify("");
  } finally { delete global.document; }
});
