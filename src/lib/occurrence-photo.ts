export async function occurrencePhoto(file: File | null) {
  if (!file?.size) return null;
  if (file.size > 15_000_000 || !file.type.startsWith("image/"))
    throw Error("Selecione uma imagem de até 15 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas"),
      scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.75, 0.55, 0.35]) {
      const image = canvas.toDataURL("image/jpeg", quality);
      if (image.length <= 450000) return image;
    }
    throw Error("Imagem muito grande. Recorte o detalhe da avaria.");
  } finally {
    bitmap.close();
  }
}
