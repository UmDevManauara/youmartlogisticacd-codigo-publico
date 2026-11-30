import { apply, initialState, resetState, type State, type Command } from "./domain";
const DB = "youmart-vmstock-emulator-v1";
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("state");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
export async function read(): Promise<State> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("state", "readonly");
    const r = tx.objectStore("state").get("current");
    let state: State;
    r.onsuccess = () => {
      state = r.result || initialState();
    };
    tx.oncomplete = () => {
      db.close();
      resolve(state);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}
export async function transact(command: Command | "reset"): Promise<State> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("state", "readwrite"),
      store = tx.objectStore("state"),
      r = store.get("current");
    let next: State;
    let failure: unknown;
    r.onsuccess = () => {
      try {
        next =
          command === "reset" ? resetState(r.result) : apply(r.result || initialState(), command);
        store.put(next, "current");
      } catch (e) {
        failure = e;
        tx.abort();
      }
    };
    tx.oncomplete = () => {
      db.close();
      resolve(next);
    };
    tx.onabort = () => {
      db.close();
      reject(failure || tx.error || Error("Não foi possível salvar."));
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}
