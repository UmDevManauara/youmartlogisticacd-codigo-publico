import type { RouteChecklist } from "@/lib/route-checklist";
export async function createRouteChecklistPdf(manifest: RouteChecklist) {
  if (!manifest.ready) throw Error("Finalize todos os pedidos antes de gerar a checagem.");
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const day = manifest.date.split("-").reverse().join("/");
  let y = 0;
  function header() {
    pdf.setTextColor(25, 42, 36);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(18);
    pdf.text("Youmart · Checagem do caminhão", 16, 19);
    pdf.setFontSize(12);
    const title = pdf.splitTextToSize(manifest.title, 178);
    pdf.text(title, 16, 29);
    y = 30 + title.length * 5;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    const driver = pdf.splitTextToSize(
      `${day} · Motorista: ${manifest.driver}${manifest.plate ? " · Placa: " + manifest.plate : ""}`,
      178,
    );
    pdf.text(driver, 16, y);
    y += driver.length * 5 + 2;
    pdf.text(
      `${manifest.stores.length} lojas · ${manifest.boxes} caixas · ${manifest.packs} packs`,
      16,
      y,
    );
    y += 9;
    pdf.setDrawColor(170);
    pdf.line(16, y - 3, 194, y - 3);
  }
  function room(height: number, continuation?: string) {
    if (y + height > 275) {
      pdf.addPage();
      header();
      if (continuation) {
        pdf.setFont("helvetica", "bold");
        const title = pdf.splitTextToSize(continuation + " (continuação)", 175);
        pdf.text(title, 16, y);
        y += title.length * 5 + 3;
        tableHeading();
      }
    }
  }
  function tableHeading() {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.text("OK", 17, y);
    pdf.text("Tipo", 31, y);
    pdf.text("Código da caixa / identificação do pack", 52, y);
    pdf.text("Qtd.", 191, y, { align: "right" });
    y += 6;
  }
  header();
  if (manifest.beverages?.length) {
    pdf.setFontSize(12);
    pdf.setFont("helvetica", "bold");
    pdf.text("Bebidas da rota · fardos soltos", 16, y);
    y += 8;
    for (const b of manifest.beverages) {
      const text = pdf.splitTextToSize(
        `${b.name} · ${Math.floor(b.units / b.unitsPerPack)} fardos${b.units % b.unitsPerPack ? ` + ${b.units % b.unitsPerPack} un. avulsas` : ""} · ${b.units} un.`,
        160,
      );
      room(text.length * 5 + 4);
      pdf.setFontSize(10);
      pdf.setFont("helvetica", "normal");
      pdf.rect(17, y - 3, 3.5, 3.5);
      pdf.text(text, 25, y);
      y += text.length * 5 + 4;
    }
    y += 6;
  }
  for (const store of manifest.stores) {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    const title = pdf.splitTextToSize(store.name, 175);
    room(title.length * 5 + 18);
    pdf.text(title, 16, y);
    y += title.length * 5 + 2;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.text(
      `${store.volumes.filter((v) => v.kind === "box").length} caixas · ${store.volumes.filter((v) => v.kind === "pack").reduce((s, v) => s + v.count, 0)} packs`,
      16,
      y,
    );
    y += 7;
    tableHeading();
    for (const volume of store.volumes) {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10);
      const text = pdf.splitTextToSize(volume.label, 118);
      const height = Math.max(9, text.length * 5 + 3);
      room(height, store.name);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10);
      pdf.setDrawColor(90);
      pdf.rect(17, y - 3, 3.5, 3.5);
      pdf.text(volume.kind === "box" ? "Caixa" : "Pack", 31, y);
      pdf.text(text, 52, y);
      pdf.text(String(volume.count), 191, y, { align: "right" });
      y += height;
      pdf.setDrawColor(225);
      pdf.line(16, y - 4, 194, y - 4);
    }
    y += 6;
  }
  room(20);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  pdf.text("Conferido por: __________________________________________", 16, y + 6);
  const pages = pdf.getNumberOfPages();
  const stamp = new Date(manifest.generatedAt).toLocaleString("pt-BR", {
    timeZone: "America/Manaus",
  });
  for (let n = 1; n <= pages; n++) {
    pdf.setPage(n);
    pdf.setFontSize(8);
    pdf.setTextColor(105);
    pdf.text(`Emitido em ${stamp} · Confira esta lista com a carga física.`, 16, 287);
    pdf.text(`${n}/${pages}`, 194, 287, { align: "right" });
  }
  pdf.setProperties({
    title: `Checagem · ${manifest.title} · ${day}`,
    subject: "Caixas e packs por loja da rota",
    creator: "Youmart Logística",
  });
  return new Uint8Array(pdf.output("arraybuffer"));
}
export async function downloadRouteChecklistPdf(manifest: RouteChecklist) {
  const bytes = await createRouteChecklistPdf(manifest);
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `checagem-${manifest.title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .toLowerCase()}-${manifest.date}.pdf`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
