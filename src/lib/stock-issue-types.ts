export type StockIssueSummary = {
  extras: number;
  contagem: number;
  pendentes: number;
  resolvidas: number;
  total: number;
};
export const stockIssueKey = (store: string, simulation: boolean) =>
  `${store}:${simulation ? "simulation" : "real"}`;
