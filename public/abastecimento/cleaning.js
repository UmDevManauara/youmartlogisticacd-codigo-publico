(() => {
  const tasks = [
    ["chao", "Varrer o chão da loja", "Chão varrido"],
    ["lixo", "Retirar o lixo", "Lixo retirado"],
    ["prateleira", "Limpar as prateleiras", "Prateleiras limpas"],
  ];
  const esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );
  async function database() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open("ym-supply-cleaning", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("photos", { keyPath: "key" });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(Error("Não foi possível guardar a foto neste aparelho."));
    });
  }
  async function stored(method, key, value) {
    const db = await database();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("photos", method === "get" ? "readonly" : "readwrite");
        const req =
          method === "get"
            ? tx.objectStore("photos").get(key)
            : method === "delete"
              ? tx.objectStore("photos").delete(key)
              : tx.objectStore("photos").put(value);
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () =>
          reject(
            Error("Não foi possível guardar a foto. Libere espaço no aparelho e tente novamente."),
          );
        tx.onabort = () => reject(Error("Não foi possível guardar a foto."));
      });
    } finally {
      db.close();
    }
  }
  async function jpeg(file) {
    if (!file.type.startsWith("image/")) throw Error("Selecione uma foto.");
    const url = URL.createObjectURL(file),
      img = new Image();
    try {
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(Error("Não foi possível abrir a foto. Tire outra."));
        img.src = url;
      });
      const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.8);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const controller = { active: false, clear: async () => {} };
  controller.start = async ({ store, user, api, openSheet, sheet, onComplete }) => {
    controller.active = true;
    const pending = store.operations.filter((o) => o.stage !== "abastecido");
    const manifest = Object.fromEntries(
      pending.map((o) => [
        o.id,
        JSON.stringify(
          o.boxes
            .map((b) => [b.code, b.checkedAt, b.checkRevision])
            .sort((a, b) => a[0].localeCompare(b[0])),
        ),
      ]),
    );
    const identity = JSON.stringify(
      pending
        .map((o) => [
          o.id,
          o.boxes
            .map((b) => [b.code, b.checkedAt, b.checkRevision])
            .sort((a, b) => a[0].localeCompare(b[0])),
        ])
        .sort((a, b) => a[0].localeCompare(b[0])),
    );
    let index = 0,
      working = false;
    const photos = new Map();
    const key = (task) => `${user.id}:${store.id}:${identity}:${task}`;
    controller.clear = () => Promise.all(tasks.map(([task]) => stored("delete", key(task))));
    const fail = (e) => {
      const el = sheet.querySelector("[data-clean-error]");
      if (el) {
        el.hidden = false;
        el.textContent = e.message;
      }
    };
    const render = () => {
      const [task, title, caption] = tasks[index],
        photo = photos.get(task);
      openSheet(
        title,
        `<section class="cleaning-step"><p class="muted">${index + 1} de 3 · ${esc(store.name)}</p><p>Conclua esta tarefa e tire pelo menos uma foto do resultado.</p>${photo ? `<img class="cleaning-preview" src="${esc(photo.photo || photo.url)}" alt="${esc(caption)}">` : '<div class="cleaning-placeholder" aria-hidden="true">📷</div>'}<label class="cleaning-camera">${photo ? "Refazer foto" : "Tirar foto"}<input type="file" accept="image/*" capture="environment" aria-label="${photo ? "Refazer foto" : "Tirar foto"}"></label><p class="error" role="alert" data-clean-error hidden></p><footer class="cleaning-actions">${index ? '<button class="secondary" data-clean-back>Voltar</button>' : ""}<button data-clean-next ${photo ? "" : "disabled"}>${index === 2 ? "Revisar e finalizar loja" : "Continuar"}</button></footer></section>`,
      );
      sheet.querySelector('input[type="file"]').onchange = async (e) => {
        const file = e.target.files?.[0];
        if (!file || working) return;
        working = true;
        const end = window.ymPwaProgress.begin("Guardando foto no aparelho…");
        try {
          const row = { key: key(task), id: crypto.randomUUID(), task, photo: await jpeg(file) };
          await stored("put", row.key, row);
          photos.set(task, row);
          render();
        } catch (e) {
          fail(e);
        } finally {
          working = false;
          end();
        }
      };
      const back = sheet.querySelector("[data-clean-back]");
      if (back)
        back.onclick = () => {
          if (!working) {
            index--;
            render();
          }
        };
      sheet.querySelector("[data-clean-next]").onclick = async () => {
        if (working) return;
        if (index < 2) {
          index++;
          render();
          return;
        }
        working = true;
        const end = window.ymPwaProgress.begin("Enviando fotos da limpeza…");
        sheet.querySelectorAll("button,input").forEach((b) => (b.disabled = true));
        const prevent = (e) => e.preventDefault();
        sheet.addEventListener("cancel", prevent);
        sheet.querySelector(".close").disabled = true;
        try {
          for (const [task] of tasks) {
            const row = photos.get(task);
            if (row.photo)
              await api("cleaning", {
                storeId: store.id,
                id: row.id,
                task,
                photo: row.photo,
                manifest,
              });
          }
          const result = await api("cleaning?storeId=" + encodeURIComponent(store.id));
          if (result.missing.length)
            throw Error(
              "A conferência mudou. Volte às caixas e atualize a loja antes de continuar.",
            );
          controller.active = false;
          onComplete();
        } catch (e) {
          render();
          fail(e);
        } finally {
          working = false;
          sheet.removeEventListener("cancel", prevent);
          end();
        }
      };
    };
    openSheet("Preparando limpeza", '<p role="status">Recuperando suas fotos…</p>');
    try {
      for (const [task] of tasks) {
        const row = await stored("get", key(task));
        if (row) photos.set(task, row);
      }
      if (navigator.onLine) {
        try {
          const state = await api("cleaning?storeId=" + encodeURIComponent(store.id));
          for (const row of state.photos) if (!photos.has(row.task)) photos.set(row.task, row);
        } catch (e) {
          if (!photos.size) throw e;
        }
      }
      render();
    } catch (e) {
      openSheet(
        "Não foi possível abrir a limpeza",
        '<p class="error" role="alert">' +
          esc(e.message) +
          "</p><button data-clean-retry>Tentar novamente</button>",
      );
      sheet.querySelector("[data-clean-retry]").onclick = () =>
        controller.start({ store, user, api, openSheet, sheet, onComplete });
    }
  };
  window.ymSupplyCleaning = controller;
})();
