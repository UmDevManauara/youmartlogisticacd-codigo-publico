export type StockHistoryTarget = {
  storeId: string;
  storeName: string;
  simulation?: boolean | undefined;
};
const key = "youmart-stock-history-target";
export const stockHistoryEvent = "youmart-open-stock-divergences";
export function openStockHistory(target: StockHistoryTarget) {
  sessionStorage.setItem(key, JSON.stringify(target));
  window.dispatchEvent(new Event(stockHistoryEvent));
}
export function takeStockHistoryTarget(): StockHistoryTarget | undefined {
  try {
    const text = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    const value = text ? JSON.parse(text) : null;
    if (typeof value?.storeId === "string" && typeof value?.storeName === "string") return value;
  } catch {}
  return undefined;
}
