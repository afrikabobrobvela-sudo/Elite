import { expect, test, type Page } from "@playwright/test";
import { writeXlsx } from "../public/js/xlsx.js";

async function login(page: Page, password: string, view = "muestras") {
  await page.goto("/#" + view);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.locator("#liveTxt")).toHaveText("En vivo");
}

/** Abre una sección del menú lateral (en celular, primero se abre el menú). */
async function nav(page: Page, name: string) {
  const menu = page.locator("#menuBtn");
  if (await menu.isVisible()) {
    await menu.click();
    await expect(page.locator("#side")).toHaveCSS("transform", "none"); // espera a que termine de abrirse
  }
  await page.locator("#nav").getByRole("button", { name, exact: true }).click();
}

test("Rodrigo mueve una muestra y el jefe la ve cambiar sin recargar", async ({ browser }, info) => {
  const code = `M-E2E-${info.project.name}`;
  const rodrigo = await (await browser.newContext(info.project.use)).newPage();
  const jefe = await (await browser.newContext(info.project.use)).newPage();

  await login(rodrigo, "clave-editor");
  await rodrigo.getByRole("button", { name: "Nueva muestra" }).click();
  await rodrigo.getByLabel("Muestra", { exact: true }).fill(code);
  await rodrigo.getByLabel("Recibo", { exact: true }).fill("R-1234");
  await rodrigo.getByLabel("Prueba", { exact: true }).fill("FTIR");
  await rodrigo.getByLabel("Cliente", { exact: true }).fill("Cliente de prueba");
  await rodrigo.getByLabel("Recepción de probetas (fecha y hora)", { exact: true }).fill("2026-10-05T09:30");
  await rodrigo.getByLabel("Días hábiles comprometidos", { exact: true }).fill("7");
  await rodrigo.getByLabel("Días hábiles comprometidos", { exact: true }).blur();
  await expect(rodrigo.getByLabel("Fecha compromiso", { exact: true })).toHaveValue("2026-10-14");
  await rodrigo.getByRole("button", { name: "Agregar muestra", exact: true }).click();
  await expect(rodrigo.getByRole("heading", { name: code })).toBeVisible();
  await rodrigo.getByRole("button", { name: "Cerrar" }).click();

  await login(jefe, "clave-del-jefe");
  await expect(jefe.getByRole("button", { name: "Nueva muestra" })).toBeHidden();
  // Una muestra nueva empieza en el recibo de muestra (antes del VoBo del cliente), en "Por iniciar".
  await expect(jefe.getByRole("region", { name: "Por iniciar" }).locator(".card", { hasText: code })).toBeVisible();
  await expect(jefe.locator("#sampleBoard .card", { hasText: code })).toContainText("Recibo R-1234");
  await expect(jefe.locator("#sampleBoard .card", { hasText: code })).toContainText("Elaboración de recibo de muestra");

  // Rodrigo la pasa a VoBo con una nota.
  await rodrigo.locator("#sampleBoard .card", { hasText: code }).click();
  await rodrigo.getByLabel("Nota del cambio", { exact: true }).fill("VoBo del cliente recibido");
  await rodrigo.getByRole("button", { name: "Pasar a Pendiente de VoBo del cliente" }).click();
  await expect(rodrigo.getByRole("dialog").getByText("VoBo del cliente recibido")).toBeVisible();

  // El jefe lo ve en la siguiente consulta automática (cada 10 s), sin recargar.
  await expect(jefe.locator("#sampleBoard .card", { hasText: code })).toContainText("Pendiente de VoBo del cliente", { timeout: 15_000 });

  // El jefe abre el detalle: ve el historial pero no puede editar.
  await jefe.locator("#sampleBoard .card", { hasText: code }).click();
  await expect(jefe.getByRole("dialog").getByText("VoBo del cliente recibido")).toBeVisible();
  await expect(jefe.getByRole("button", { name: /Pasar a/ })).toHaveCount(0);
  await expect(jefe.getByLabel("Cliente", { exact: true })).toBeDisabled();
});

test("cotización con su muestra y tiempo registrado", async ({ page }, info) => {
  const number = `C-E2E-${info.project.name}`;
  await login(page, "clave-editor");

  // Cronómetro: inicia una actividad, la pausa, la reanuda y la termina.
  const bar = page.getByRole("region", { name: "Actividad en curso" });
  await page.locator("#actType").selectOption("cotizacion");
  await page.getByRole("button", { name: "Iniciar" }).click();
  await expect(bar.getByText("Elaboración de cotizaciones")).toBeVisible();
  await bar.getByRole("button", { name: "Pausar" }).click();
  await expect(bar.getByText("En pausa:")).toBeVisible();
  await bar.getByRole("button", { name: "Reanudar" }).click();
  await expect(bar.getByRole("button", { name: "Pausar" })).toBeVisible();
  await bar.getByRole("button", { name: "Finalizar" }).click();
  await expect(page.getByRole("button", { name: "Iniciar" })).toBeVisible();

  // Cotización que se compra y de la que sale una muestra.
  await nav(page, "Cotizaciones");
  await page.getByRole("button", { name: "Nueva cotización" }).click();
  await page.getByLabel("Número de cotización", { exact: true }).fill(number);
  await page.getByLabel("Cliente", { exact: true }).fill("Cliente de prueba");
  // Partidas: una antes de crear la cotización y otra después; cada una con su cantidad.
  await page.getByLabel("Prueba de la partida").fill("Flamabilidad Horizontal");
  await page.getByLabel("Cantidad", { exact: true }).fill("5");
  await page.getByRole("button", { name: "Agregar partida" }).click();
  await expect(page.getByText("1 partida · 5 pruebas en total")).toBeVisible();
  await page.getByRole("button", { name: "Agregar cotización" }).click();
  await expect(page.getByRole("heading", { name: number })).toBeVisible();
  // El expediente abre en el Resumen; las partidas están en su pestaña.
  await page.getByRole("tab", { name: /^Partidas y servicios/ }).click();
  await expect(page.getByText("1 partida · 5 pruebas en total")).toBeVisible();
  await page.getByLabel("Prueba de la partida").fill("FTIR");
  await page.getByLabel("Prueba de la partida").press("Enter");
  await expect(page.getByText("2 partidas · 6 pruebas en total")).toBeVisible();
  await page.getByLabel("Cantidad de la partida 2").fill("2");
  await page.getByLabel("Cantidad de la partida 2").blur();
  await expect(page.getByText("2 partidas · 7 pruebas en total")).toBeVisible();
  await page.getByRole("tab", { name: "Resumen" }).click();
  // Al aceptarse la cotización, sus partidas pasan solas al Control maestro como servicios.
  await page.getByLabel("Elegir etapa", { exact: true }).selectOption("aceptada");
  await page.getByRole("button", { name: "Mover" }).click();
  await expect(page.getByRole("dialog").locator(".tag", { hasText: "Aceptada" }).first()).toBeVisible();
  await page.getByRole("tab", { name: /^Partidas y servicios/ }).click();

  // Una prueba que va para otro consultor, escrita a mano (no está en la lista).
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Prueba", { exact: true }).fill("Resistencia a sustancias químicas");
  await dialog.getByLabel("Consultor", { exact: true }).fill("Consultor B");
  await dialog.getByRole("button", { name: "Agregar prueba" }).click();
  await expect(dialog.getByRole("button", { name: "Resistencia a sustancias químicas" }).first()).toBeVisible();
  await dialog.getByRole("button", { name: "Resistencia a sustancias químicas" }).first().click();
  await expect(page.getByLabel("Reporte prometido para", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar" }).click();

  // Y una propia con todos los datos. La tarjeta muestra las partidas.
  await expect(page.locator("#quoteBoard .card", { hasText: number })).toContainText("Flamabilidad Horizontal ×5, FTIR ×2");
  await page.locator("#quoteBoard .card", { hasText: number }).click();
  await page.getByRole("tab", { name: /^Partidas y servicios/ }).click();
  await page.getByRole("button", { name: "Agregar con todos los datos" }).click();
  await page.getByLabel("Muestra", { exact: true }).fill(`M-${number}`);
  await page.getByLabel("Prueba", { exact: true }).fill("Flamabilidad Horizontal");
  await page.getByRole("button", { name: "Agregar muestra", exact: true }).click();
  await expect(page.getByRole("heading", { name: `M-${number}` })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar" }).click();

  // La línea del tiempo junta las dos cosas.
  await nav(page, "Mi productividad");
  await expect(page.locator("#timeline").getByText(number).first()).toBeVisible();
  await expect(page.locator("#chartTypes").getByText("Elaboración de cotizaciones")).toBeVisible();
});

test("cotización con fechas pasadas pide seguimiento a los 15 días", async ({ page }, info) => {
  const number = `C-OLD-${info.project.name}`;
  const local = (daysAgo: number) => {
    const d = new Date(Date.now() - daysAgo * 864e5);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`;
  };
  await login(page, "clave-editor");
  await nav(page, "Cotizaciones");
  await page.getByRole("button", { name: "Nueva cotización" }).click();
  await page.getByLabel("Número de cotización", { exact: true }).fill(number);
  await page.getByLabel("Emisión (o solicitud)", { exact: true }).fill(local(30));
  await page.getByLabel("Envío al cliente", { exact: true }).fill(local(20));
  await page.getByRole("button", { name: "Agregar cotización" }).click();
  await expect(page.getByRole("heading", { name: number })).toBeVisible();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".tag", { hasText: "Cotización enviada" }).first()).toBeVisible();
  await expect(dialog.getByText(/sin seguimiento/)).toBeVisible();
  await expect(page.locator("#remind")).toContainText(number);

  // Registrar el seguimiento quita el recordatorio.
  await page.getByRole("button", { name: "Registrar seguimiento" }).click();
  await expect(dialog.locator(".tag", { hasText: "Pendiente de seguimiento" }).first()).toBeVisible();
  await expect(page.locator("#remind")).not.toContainText(number);

  // Corregir la fecha del envío desde el historial.
  await page.getByRole("tab", { name: "Historial" }).click();
  await dialog.getByRole("button", { name: "Corregir fecha de Cotización enviada" }).click();
  await page.locator("#ev_at").fill(local(19));
  await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.locator("#ev_at")).toHaveCount(0);
});

test("modo demo: datos ficticios sin tocar la base real", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/#muestras");
  await page.getByRole("button", { name: "Ver demo con datos ficticios" }).click();
  await expect(page.getByRole("region", { name: "Modo demo" })).toBeVisible();
  await expect(page.locator("#sampleBoard .card").first()).toBeVisible();
  await expect(page).toHaveURL(/\?demo/);

  // Un cambio en el demo se ve en pantalla...
  await page.getByRole("button", { name: "Nueva muestra" }).click();
  await page.getByLabel("Muestra", { exact: true }).fill("DEMO-NUEVA");
  await page.getByRole("button", { name: "Agregar muestra", exact: true }).click();
  await expect(page.getByRole("heading", { name: "DEMO-NUEVA" })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar" }).click();

  // ...y la vista del jefe es de solo lectura.
  await page.getByRole("button", { name: "Ver como jefe" }).click();
  await expect(page.getByRole("button", { name: "Nueva muestra" })).toBeHidden();
  await nav(page, "Mi productividad");
  await expect(page.locator("#chartHours .bar").first()).toBeVisible();
  await expect(page.locator("#timeline .ti").first()).toBeVisible();

  // Al salir, la página pide contraseña y la base real no tiene esa muestra.
  await page.getByRole("button", { name: "Salir" }).click();
  await login(page, "clave-editor");
  await expect(page.locator("#sampleBoard").getByText("DEMO-NUEVA")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("contraseña incorrecta", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Contraseña", { exact: true }).fill("no-es");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("alert")).toHaveText("Contraseña incorrecta.");
});

test("tiempo pasado en una muestra, corrección y guardado automático", async ({ page }, info) => {
  const code = `M-AUTO-${info.project.name}`;
  await login(page, "clave-editor");
  await page.getByRole("button", { name: "Nueva muestra" }).click();
  await page.getByLabel("Muestra", { exact: true }).fill(code);
  // Cerrar sin guardar conserva lo capturado como borrador.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Nueva muestra" }).click();
  await expect(page.getByLabel("Muestra", { exact: true })).toHaveValue(code);
  await expect(page.getByText("Recuperé lo que habías capturado")).toBeVisible();
  await page.getByRole("button", { name: "Agregar muestra", exact: true }).click();
  await expect(page.getByRole("heading", { name: code })).toBeVisible();

  // Un dato editado se guarda solo, aunque se cierre el panel sin pulsar nada.
  await page.getByLabel("Cliente", { exact: true }).fill("Cliente guardado solo");
  await page.keyboard.press("Escape");
  await page.locator("#sampleBoard .card", { hasText: code }).click();
  await expect(page.getByLabel("Cliente", { exact: true })).toHaveValue("Cliente guardado solo");

  // Tiempo que se olvidó iniciar: se registra con inicio y fin, y luego se corrige.
  await page.getByRole("button", { name: "Registrar tiempo pasado" }).last().click();
  await page.getByLabel("Inicio", { exact: true }).fill("2026-10-05T09:00");
  await page.getByLabel("Fin", { exact: true }).fill("2026-10-05T11:00");
  await page.getByRole("button", { name: "Guardar registro" }).click();
  await expect(page.getByRole("heading", { name: code })).toBeVisible();
  await expect(page.getByRole("dialog").getByText("2 h", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: /^Corregir inicio y fin/ }).click();
  await page.getByLabel("Fin", { exact: true }).fill("2026-10-05T12:00");
  await page.getByLabel("Fin", { exact: true }).blur();
  await expect(page.getByText("Guardado", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: `Volver a ${code}` }).click();
  await expect(page.getByRole("dialog").getByText("3 h", { exact: false }).first()).toBeVisible();
});

test("una muestra que no es de tu cliente no pasa por VoBo", async ({ page }, info) => {
  const code = `M-SINVOBO-${info.project.name}`;
  await login(page, "clave-editor");
  await page.getByRole("button", { name: "Nueva muestra" }).click();
  await page.getByLabel("Muestra", { exact: true }).fill(code);
  await page.getByLabel(/La parte administrativa/).uncheck();
  const initial = page.getByLabel("Etapa inicial");
  await expect(initial).toHaveValue("recibido");
  await expect(initial.locator("option", { hasText: "VoBo" })).toHaveCount(0);
  await page.getByRole("button", { name: "Agregar muestra", exact: true }).click();
  await expect(page.getByRole("heading", { name: code })).toBeVisible();
  await expect(page.getByLabel("Elegir etapa").locator("option", { hasText: "VoBo" })).toHaveCount(0);
  await expect(page.locator("ol.steps").getByRole("button", { name: "Iniciar acondicionamiento" })).toBeVisible();
});

/** Cotización ficticia en PDF con el formato del laboratorio (posiciones en puntos, como la original). */
async function fakeQuotePdf(browser: import("@playwright/test").Browser) {
  const span = (x: number, top: number, s: string) => `<span style="position:absolute;left:${x}pt;top:${top}pt">${s}</span>`;
  const html = `<html><body style="margin:0;font:9pt sans-serif">
    ${span(444, 14, "Referencia:")}${span(525, 14, "C26 777")}
    ${span(462, 28, "Fecha :")}${span(536, 28, "2026/9/3")}
    ${span(53, 62, "Elabora:")}${span(90, 62, "Persona Que Cotiza")}
    ${span(49, 98, "Empresa:")}${span(93, 98, "Empresa Ficticia")}
    ${span(30, 166, "Partida")}${span(87, 166, "Cantidad")}${span(143, 166, "Descripción")}${span(419, 166, "P.Unitario")}
    ${span(58, 196, "1")}${span(87, 196, "3.00")}${span(144, 196, "Flamabilidad horizontal (*) según")}${span(439, 196, "1,000.00")}
    ${span(144, 208, "ISO 3795")}
    ${span(58, 260, "2")}${span(87, 260, "2.00")}${span(144, 260, "Índice de fluidez")}${span(439, 260, "900.00")}
    ${span(27, 640, "Observaciones :")}
  </body></html>`;
  const page = await browser.newPage();
  await page.setContent(html);
  const pdf = await page.pdf({ width: "8.5in", height: "11in" });
  await page.close();
  return pdf;
}

test("importar partidas desde una cotización en PDF", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "escritorio", "basta con un navegador");
  const pdf = await fakeQuotePdf(browser);
  await login(page, "clave-editor");
  await nav(page, "Cotizaciones");
  await page.getByRole("button", { name: "Nueva cotización" }).click();
  await page.locator("[data-quote-pdf]").setInputFiles({ name: "C26.777.pdf", mimeType: "application/pdf", buffer: pdf });
  await expect(page.getByText(/Leí 2 partidas \(5 pruebas\) de C26\.777/)).toBeVisible();
  await expect(page.getByLabel("Número de cotización", { exact: true })).toHaveValue("C26.777");
  await expect(page.getByLabel("Cliente", { exact: true })).toHaveValue("Empresa Ficticia");
  await expect(page.getByLabel("Vendedor", { exact: true })).toHaveValue("Persona Que Cotiza");
  await expect(page.getByLabel("Emisión")).toHaveValue("2026-09-03T09:00");
  await expect(page.getByText("Flamabilidad horizontal según ISO 3795")).toBeVisible();
  await page.getByRole("button", { name: "Agregar cotización" }).click();
  await expect(page.getByRole("heading", { name: "C26.777" })).toBeVisible();
  await page.getByRole("tab", { name: /^Partidas y servicios/ }).click();
  await expect(page.getByText("2 partidas · 5 pruebas en total")).toBeVisible();
});

test("importar el Excel de pendientes, editar en la tabla y reimportar sin duplicar", async ({ page }, info) => {
  const quote = `XL-E2E-${info.project.name}`;
  // Excel ficticio con las columnas del de pendientes; la cotización ocupa dos renglones combinados.
  const rows = [
    ["Cotización", "Cliente", "Partida", "Cantidad", "Descripción", "Recibo", "ID", "Piezas o Probetas", "Tamaño", "Responsable", "Informe", "Estatus", "Notas"],
    [quote, "Cliente E2E", "1", "2", "FTIR de prueba", "R99.1\nConfirmado 2026.10.14", "M99.1", "3", "", "OT99-1", "RS99.1", "Enviado 2026.10.30\nComprometido 2026.10.29", "Pagado, Con PO"],
    ["", "", "2", "1", "Flamabilidad de prueba", "", "M99.2", "", "", "", "", "Liberado", "Sin material"],
  ];
  const file = { name: "pendientes-e2e.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(writeXlsx([{ name: "Ensayos", rows }])) };

  await login(page, "clave-editor", "importar");
  await page.locator("#impFile").setInputFiles(file);
  await expect(page.getByLabel("Campo para Estatus")).toHaveValue("@status");
  await page.getByRole("button", { name: "Ver vista previa" }).click();
  await expect(page.locator("table.prev")).toContainText("Estado ambiguo");
  await page.getByRole("button", { name: "Importar 2 servicios" }).click();
  await expect(page.locator("#impReport")).toContainText("Creados");
  await expect(page.locator("#impReport .kpi").first()).toContainText("2");

  // En el Control maestro: agrupado por cotización, con los estados separados.
  await page.getByRole("button", { name: "Ir al Control maestro" }).click();
  await page.locator("#q").fill(quote);
  await page.locator("#q").press("Enter");
  const table = page.locator("#masterTable");
  await expect(table.locator("tr.grp", { hasText: quote })).toContainText("2 partidas");
  const first = table.locator("tr.svc", { hasText: "M99.1" });
  await expect(first).toContainText("Pagado");
  await expect(first).toContainText("Informe enviado");

  // Editar una celda y verlo en el historial de modificaciones.
  await first.locator('td[data-cell="nextAction"]').click();
  await page.locator("#cellInput").fill("Llamar al cliente");
  await page.locator("#cellInput").press("Enter");
  await expect(first).toContainText("Llamar al cliente");
  await first.getByRole("button", { name: "Abrir expediente" }).click();
  await page.getByRole("button", { name: "Ver quién cambió qué y cuándo" }).click();
  await expect(page.getByRole("dialog")).toContainText("Próxima acción");
  await page.getByRole("button", { name: "Cerrar" }).click();

  // Reimportar el mismo archivo no duplica.
  await nav(page, "Importación y exportación");
  await page.locator("#impFile").setInputFiles(file);
  await page.getByRole("button", { name: "Ver vista previa" }).click();
  await expect(page.locator("table.prev").getByText("Ya existe")).toHaveCount(2);
  await page.getByRole("button", { name: "Importar 2 servicios" }).click();
  await expect(page.locator("#impReport .kpi").first()).toContainText("0");
});

test("expediente: partidas a servicios, muestra compartida, informe, documento y Kanban", async ({ page }, info) => {
  test.skip(info.project.name !== "escritorio", "basta con un navegador");
  const number = `C-EXP-${Date.now()}`;
  await login(page, "clave-editor");
  await nav(page, "Cotizaciones");
  await page.getByRole("button", { name: "Nueva cotización" }).click();
  await page.getByLabel("Número de cotización", { exact: true }).fill(number);
  await page.getByLabel("Cliente", { exact: true }).fill("Cliente expediente");
  for (const test of ["FTIR", "Densidad"]) {
    await page.getByLabel("Prueba de la partida").fill(test);
    await page.getByRole("button", { name: "Agregar partida" }).click();
  }
  await page.getByRole("button", { name: "Agregar cotización" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: number })).toBeVisible();

  // Un servicio por partida, de un clic.
  await dialog.getByRole("tab", { name: /^Partidas y servicios/ }).click();
  await dialog.getByRole("button", { name: "Crear sus 2 servicios" }).click();
  await expect(dialog.locator("table.dtable tbody tr")).toHaveCount(2);
  await expect(dialog.getByRole("tab", { name: /^Partidas y servicios/ })).toContainText("2");

  // Una muestra que se usa en las dos partidas.
  await dialog.getByRole("tab", { name: /^Muestras y probetas/ }).click();
  await dialog.getByLabel("Identificación interna").fill(`M-${number}`);
  await dialog.getByRole("checkbox", { name: /Partida 1/ }).check();
  await dialog.getByRole("checkbox", { name: /Partida 2/ }).check();
  await dialog.getByRole("button", { name: "Agregar muestra" }).click();
  await expect(dialog.locator("details.rec-item", { hasText: `M-${number}` })).toContainText("2 partidas");

  // Un informe que cubre las dos partidas: su número y estado se ven en cada servicio.
  await dialog.getByRole("tab", { name: /^Informes/ }).click();
  await dialog.getByLabel("Número de informe").fill(`I-${number}`);
  await dialog.getByRole("checkbox", { name: /Partida 1/ }).check();
  await dialog.getByRole("checkbox", { name: /Partida 2/ }).check();
  await dialog.getByRole("button", { name: "Agregar informe" }).click();
  await expect(dialog.locator("details.rec-item", { hasText: `I-${number}` })).toContainText("En elaboración");

  // Un documento adjunto que se descarga igual.
  await dialog.getByRole("tab", { name: /^Documentos/ }).click();
  await dialog.locator("#docFile").setInputFiles({ name: "recibo.txt", mimeType: "text/plain", buffer: Buffer.from("recibo de prueba") });
  await dialog.getByLabel("Tipo", { exact: true }).selectOption("recibo");
  await dialog.getByRole("button", { name: "Subir archivo" }).click();
  await expect(dialog.getByRole("link", { name: "recibo.txt" })).toBeVisible();
  const link = dialog.getByRole("link", { name: "recibo.txt" });
  const download = page.waitForEvent("download");
  await link.click();
  expect((await download).suggestedFilename()).toBe("recibo.txt");
  expect(await (await page.request.get((await link.getAttribute("href"))!)).text()).toBe("recibo de prueba");

  // El historial junta todo.
  await dialog.getByRole("tab", { name: "Historial" }).click();
  await dialog.getByLabel("Texto", { exact: true }).fill("El cliente pidió el informe en inglés");
  await dialog.getByRole("button", { name: "Agregar", exact: true }).click();
  await expect(dialog.locator("ol.feed")).toContainText("El cliente pidió el informe en inglés");
  await dialog.getByRole("button", { name: "Incluir modificaciones de campos" }).click();
  await expect(dialog.locator("ol.feed")).toContainText("ID de muestra");
  await page.getByRole("button", { name: "Cerrar" }).click();

  // En el Kanban: los dos servicios en "Por iniciar" con su muestra e informe; agrupados por cotización.
  await nav(page, "Tablero Kanban");
  await page.getByRole("button", { name: "5 columnas" }).click();
  await page.getByLabel("Agrupar tablero por").selectOption("quote");
  await page.locator("#q").fill(number);
  const cards = page.locator("#sampleBoard .card", { hasText: number });
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText(`M-${number}`);
  await expect(page.locator("#sampleBoard .lane-h", { hasText: number })).toBeVisible();

  // Arrastrar a "Evaluación" la manda a la primera etapa de esa columna.
  await cards.first().dragTo(page.getByRole("region", { name: "Evaluación" }));
  await expect(page.getByRole("region", { name: "Evaluación" }).locator(".card", { hasText: number })).toHaveCount(1);
  await page.getByLabel("Agrupar tablero por").selectOption("");
  await page.locator("#q").fill("");
});

test("gestión comercial: cliente, embudo, órdenes de compra e indicadores", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const client = `Cliente Comercial ${info.project.name}`;
  const number = `C-COM-${info.project.name}`;
  await login(page, "clave-editor");
  const res = await page.request.post("/api/v1/quotes", {
    data: { number, client, stage: "pendiente_oc", currency: "MXN", amount: 1160, items: [{ test: "FTIR", quantity: 1 }] },
  });
  expect(res.ok()).toBe(true);
  const quote = (await res.json()).data;
  await page.request.post("/api/v1/purchase-orders", { data: { quoteId: quote.id, number: `OC-${info.project.name}`, amount: 1160 } });
  await page.reload();
  await expect(page.locator("#liveTxt")).toHaveText("En vivo");

  // La ficha del cliente se creó sola con el nombre de la cotización.
  await nav(page, "Clientes");
  await expect(page.locator("#comClientes").getByText(client)).toBeVisible();

  // La orden de compra movió la cotización a "Orden de compra recibida".
  await nav(page, "Seguimiento comercial");
  await expect(page.locator("#comPipeline").getByText(number).first()).toBeVisible();
  await nav(page, "Órdenes de compra");
  await expect(page.locator("#comOrdenes").getByText(`OC-${info.project.name}`).first()).toBeVisible();

  await nav(page, "Indicadores comerciales");
  await expect(page.locator("#comIndicadores").getByText("Ventas (importe aceptado)")).toBeVisible();
  expect(errors).toEqual([]);
});

test("planificación: equipo, actividades con dependencia, calendario, alertas y tareas", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const p = info.project.name;
  await login(page, "clave-editor");
  const eqRes = await page.request.post("/api/v1/equipment", { data: { name: `Cámara ${p}`, code: `EQ-${p}`, capacity: 1, nextCalibrationOn: "2020-01-01" } });
  expect(eqRes.ok()).toBe(true);
  const eq = (await eqRes.json()).data;
  const start = new Date(Math.ceil(Date.now() / 36e5) * 36e5 + 36e5);
  const end = new Date(start.getTime() + 24 * 36e5);
  const aRes = await page.request.post("/api/v1/schedule", {
    data: { kind: "acondicionamiento", title: `Acond ${p}`, equipmentId: eq.id, startsAt: start.toISOString(), endsAt: end.toISOString() },
  });
  expect(aRes.ok()).toBe(true);
  expect((await aRes.json()).data.continuous).toBe(true);
  await page.reload();
  await expect(page.locator("#liveTxt")).toHaveText("En vivo");

  // Programar un ensayo que depende del acondicionamiento: el inicio se mueve al fin de este.
  await nav(page, "Calendario de ensayos");
  await page.getByRole("button", { name: "Programar actividad" }).click();
  const sheet = page.locator("#sheetHost");
  await sheet.getByLabel("Actividad", { exact: true }).selectOption("ensayo");
  await sheet.getByLabel("Título (opcional)").fill(`Ensayo ${p}`);
  await sheet.getByLabel("Equipo", { exact: true }).selectOption(eq.id);
  const dep = sheet.getByLabel("Depende de (debe terminar antes)");
  await dep.selectOption({ label: (await dep.locator("option", { hasText: `Acond ${p}` }).first().textContent()) ?? "" });
  await sheet.getByRole("button", { name: "Programar", exact: true }).click();
  await expect(sheet.getByRole("heading", { name: `Ensayo ${p}` })).toBeVisible();

  // Moverlo antes de que termine el acondicionamiento no se guarda y dice por qué.
  const pad = (n: number) => String(n).padStart(2, "0");
  const local = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}T${pad(start.getHours())}:00`;
  await sheet.getByLabel("Inicio", { exact: true }).fill(local);
  await sheet.getByLabel("Inicio", { exact: true }).blur();
  await expect(sheet.locator(".sheet-error")).toContainText(`No puede empezar antes de que termine «Acond ${p}»`);
  await sheet.getByRole("button", { name: "Cerrar" }).click();

  // Vistas del calendario.
  await page.locator("#planCal").getByRole("button", { name: "Gantt" }).click();
  await expect(page.locator("#planCal .g-bar", { hasText: `Ensayo ${p}` }).first()).toBeAttached();
  await page.locator("#planCal").getByRole("button", { name: "Por equipo" }).click();
  await expect(page.locator("#planCal").getByRole("button", { name: `Cámara ${p}` })).toBeVisible();
  await page.locator("#planCal").getByRole("button", { name: "Semana", exact: true }).click();

  // Equipos: la calibración vencida se ve en la tabla y como alerta, que se convierte en tarea una sola vez.
  await nav(page, "Equipos de laboratorio");
  await expect(page.locator("#planEquip").getByText(`Cámara ${p}`)).toBeVisible();
  await nav(page, "Notificaciones");
  const row = page.locator("#planAlerts > ul.alerts .alert-row", { hasText: `Cámara ${p}: calibración vencida` });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Crear tarea" }).click();
  await expect(sheet.getByRole("heading", { name: `Cámara ${p}: calibración vencida` })).toBeVisible();
  await sheet.getByRole("button", { name: "Cerrar" }).click();
  await expect(row).toHaveCount(0);
  const dup = await page.request.post("/api/v1/tasks", { data: { title: "Otra", alertKey: `calibracion:${eq.id}` } });
  expect(dup.status()).toBe(422);
  await nav(page, "Mis actividades");
  await expect(page.locator("#planTasks").getByRole("button", { name: `Cámara ${p}: calibración vencida` })).toBeVisible();

  await nav(page, "Catálogo de servicios");
  await expect(page.locator("#planCatSvc").getByText("Flamabilidad Horizontal")).toBeVisible();
  await nav(page, "Catálogo de normas");
  await expect(page.locator("#planStd").getByRole("button", { name: "Nueva norma" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("modo demo: vistas de planificación", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/#calendario");
  await page.getByRole("button", { name: "Ver demo con datos ficticios" }).click();
  await expect(page.getByRole("region", { name: "Modo demo" })).toBeVisible();
  for (const mode of ["Día", "Semana", "Mes", "Gantt", "Por equipo", "Por consultor"]) {
    await page.locator("#planCal").getByRole("button", { name: mode, exact: true }).click();
  }
  await nav(page, "Notificaciones");
  await expect(page.locator("#planAlerts .alert-row").first()).toBeVisible();
  await nav(page, "Equipos de laboratorio");
  await page.locator("#planEquip tr.click").first().click();
  await expect(page.locator("#sheetHost").getByText("Ocupación (próximos 14 días)")).toBeVisible();
  await page.locator("#sheetHost").getByRole("button", { name: "Cerrar" }).click();
  await nav(page, "Mis actividades");
  await expect(page.locator("#planTasks").getByRole("heading", { name: "Tareas que me tocan" })).toBeVisible();
  await nav(page, "Configuración");
  await expect(page.locator("#cfgPlanning").getByText("Calendario del laboratorio")).toBeVisible();
  expect(errors).toEqual([]);
});

test("empezar desde cero pide escribir BORRAR y se puede cancelar", async ({ page }) => {
  await login(page, "clave-editor", "config");
  await page.locator("#wipeAsk").click();
  await expect(page.locator("#cfgWipe ul")).toContainText("Cotizaciones:");
  await page.locator("#wipeConfirm").fill("borrar");
  await expect(page.locator("#wipeGo")).toBeDisabled();
  await page.locator("#wipeConfirm").fill("BORRAR");
  await expect(page.locator("#wipeGo")).toBeEnabled();
  await page.locator("#wipeCancel").click();
  await expect(page.locator("#wipeAsk")).toBeVisible();
});

test("inicio, indicadores operativos y de productividad con sus registros", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const p = info.project.name;
  await login(page, "clave-editor");
  const due = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10);
  const svc = await page.request.post("/api/v1/samples", { data: { quote: `C-INI-${p}`, client: `Cliente Inicio ${p}`, test: "FTIR", consultant: "Consultor E2E", dueOn: due } });
  expect(svc.ok()).toBe(true);
  await page.request.post("/api/v1/activities", { data: { type: "prueba", sampleId: (await svc.json()).data.id, consultant: "Consultor E2E", startedAt: new Date(Date.now() - 2 * 36e5).toISOString(), endedAt: new Date(Date.now() - 36e5).toISOString() } });
  await page.reload();
  await expect(page.locator("#liveTxt")).toHaveText("En vivo");

  // Tablero: la tarjeta de vencidos abre sus registros.
  await nav(page, "Inicio / Dashboard");
  await page.locator("#dashHost").getByRole("button", { name: /Servicios que excedieron su fecha compromiso/ }).click();
  const sheet = page.locator("#sheetHost");
  await expect(sheet.getByRole("heading", { name: "Servicios que excedieron su fecha compromiso" })).toBeVisible();
  await expect(sheet.getByText(`Cliente Inicio ${p}`)).toBeVisible();
  const dl = page.waitForEvent("download");
  await sheet.getByRole("button", { name: "Descargar Excel" }).click();
  expect((await dl).suggestedFilename()).toMatch(/\.xlsx$/);
  await sheet.getByRole("button", { name: "Cerrar" }).click();

  // Personalizar: ocultar una tarjeta.
  await page.getByRole("button", { name: "Personalizar tarjetas" }).click();
  await page.getByRole("checkbox", { name: "Servicios activos" }).uncheck();
  await expect(page.locator("#dashHost .dash-cards").getByText("Servicios activos")).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Servicios activos" }).check();

  await nav(page, "Indicadores operativos");
  await page.locator("#opStatus").selectOption("en_proceso");
  await expect(page.locator("#opsHost").getByText("Principales causas de retraso")).toBeVisible();
  await page.locator("#opsHost figure", { hasText: "Servicios por cliente" }).getByRole("button", { name: new RegExp(`Cliente Inicio ${p}`) }).click();
  await expect(sheet.getByText(`C-INI-${p}`)).toBeVisible();
  await sheet.getByRole("button", { name: "Cerrar" }).click();

  await nav(page, "Mi productividad");
  await page.locator("#ppWho").selectOption("Consultor E2E");
  await expect(page.locator("#prodIndicators figure", { hasText: "Tiempo por actividad" }).getByText("Ejecución de ensayos")).toBeVisible();
  expect(errors).toEqual([]);
});

test("alta directa de una muestra para ensayo en Muestras y recibos", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const code = `M26.${info.project.name === "celular" ? "902" : "901"}`;
  await login(page, "clave-editor");
  await nav(page, "Muestras y recibos");
  // Aquí el cronómetro es de ensayo: no pide la actividad.
  await expect(page.locator("#actType")).toHaveCount(0);
  await expect(page.locator("#activityBar")).toContainText("Ejecución de ensayos");
  await page.locator("#regRecibos").getByRole("button", { name: "Nueva muestra" }).click();
  const sheet = page.locator("#sheetHost");
  await sheet.getByLabel("ID de la muestra").fill(code);
  await sheet.getByLabel("Cotización").fill("C26.900");
  await sheet.getByLabel("Cliente").fill("Cliente Alta Directa");
  await sheet.getByLabel("Consultor comercial").fill("Vendedor E2E");
  await sheet.getByLabel("Consultor que realiza la prueba").fill("Ensayista E2E");
  await sheet.getByRole("button", { name: "Registrar muestra" }).click();
  await expect(sheet.getByRole("heading", { name: code })).toBeVisible();
  await expect(sheet).toContainText("Recibido por consultor");
  await sheet.getByRole("button", { name: "Cerrar" }).click();
  await expect(page.locator("#regRecibos")).toContainText(code);
  // Repetir el ID no crea otra.
  await page.locator("#regRecibos").getByRole("button", { name: "Nueva muestra" }).click();
  await sheet.getByLabel("ID de la muestra").fill(code);
  await sheet.getByRole("button", { name: "Registrar muestra" }).click();
  await expect(sheet.locator("#qsMsg")).toContainText("ya está registrada");
  expect(errors).toEqual([]);
});

test("avance paso por paso: ensayo sin acondicionamiento, informe y revisión con su tiempo", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const code = `M26.${info.project.name === "celular" ? "912" : "911"}`;
  await login(page, "clave-editor");
  await nav(page, "Muestras y recibos");
  await page.locator("#regRecibos").getByRole("button", { name: "Nueva muestra" }).click();
  const sheet = page.locator("#sheetHost");
  await sheet.getByLabel("ID de la muestra").fill(code);
  await sheet.getByLabel("Ensayo (opcional)").fill("FTIR");
  await sheet.getByLabel("Entrega de probetas (fecha y hora)").fill("2026-12-07T09:00");
  await sheet.getByRole("button", { name: "Registrar muestra" }).click();
  await expect(sheet.getByRole("heading", { name: code })).toBeVisible();
  const steps = sheet.locator("ol.steps");
  const btn = await steps.getByRole("button", { name: "No lleva" }).count();
  if (btn) await steps.getByRole("button", { name: "No lleva" }).click();
  await expect(steps.locator("li.step-skip")).toContainText("No lleva acondicionamiento");
  const go = async (label: string, at: string) => {
    await sheet.locator("#sAt").fill(at);
    await steps.getByRole("button", { name: label }).first().click();
    await expect(steps.getByRole("button", { name: label })).toHaveCount(0);
  };
  await go("Iniciar ensayo", "2026-12-07T10:00");
  await go("Terminar ensayo", "2026-12-07T11:15");
  await go("Iniciar informe", "2026-12-07T12:00");
  await go("Pasar a revisión", "2026-12-07T14:30");
  await expect(steps.locator("li.step", { hasText: "Elaboración del informe" })).toContainText("tardó 2 h 30 min");
  await expect(steps.locator("li.step-actual")).toContainText("Revisión del informe");
  expect(errors).toEqual([]);
});
