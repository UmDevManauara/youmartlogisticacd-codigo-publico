export type PickStatus = "disponivel" | "separacao" | "pronta" | "transporte" | "conferida";
export type BoxStatus = "aberta" | "fechada" | "coletada" | "transito" | "entregue" | "conferindo" | "conferida";
export type Product = { id: string; name: string; category: string; quantity: number };
export type Picklist = {
  id: string; store: string; neighborhood: string; route: string; driver: string;
  repositor: string; owner: string; status: PickStatus; time: string; products: Product[];
};
export type Box = { id: string; pickId: string; status: BoxStatus; items: Record<string, number>; time: string };
export type Issue = {
  id: string; pickId: string; boxId: string; type: string; product: string;
  expected: number; received: number; author: string; time: string; note: string;
  resolved: boolean; resolution?: string;
};
export const owners = ["Ana Costa", "Bruno Lima", "Carla Souza", "Diego Alves"] as const;
const grocery = (quantities: [number, number, number, number, number]): Product[] => [
  { id: "arroz", name: "Arroz branco 1 kg", category: "Mercearia", quantity: quantities[0] },
  { id: "feijao", name: "Feijão carioca 1 kg", category: "Mercearia", quantity: quantities[1] },
  { id: "cafe", name: "Café tradicional 250 g", category: "Mercearia", quantity: quantities[2] },
  { id: "leite", name: "Leite integral 1 L", category: "Bebidas", quantity: quantities[3] },
  { id: "agua", name: "Água mineral 500 ml", category: "Bebidas", quantity: quantities[4] },
];
export const initialPicklists: Picklist[] = [
  { id: "PL-1048", store: "Residencial Parque das Árvores", neighborhood: "Parque 10", route: "Rota A", driver: "Júnior", repositor: "João Silva", owner: "Ana Costa", status: "separacao", time: "08:42", products: grocery([12, 8, 6, 12, 24]) },
  { id: "PL-1049", store: "Condomínio Reserva do Parque", neighborhood: "Adrianópolis", route: "Rota A", driver: "Júnior", repositor: "Mariana Santos", owner: "", status: "disponivel", time: "08:46", products: grocery([6, 4, 3, 6, 12]) },
  { id: "PL-1050", store: "Residencial Vila Toscana", neighborhood: "Ponta Negra", route: "Rota B", driver: "Vitória", repositor: "Pedro Oliveira", owner: "Bruno Lima", status: "pronta", time: "08:51", products: grocery([8, 4, 4, 8, 16]) },
  { id: "PL-1051", store: "Condomínio Jardim Europa", neighborhood: "Flores", route: "Rota B", driver: "Vitória", repositor: "Mariana Santos", owner: "Carla Souza", status: "transporte", time: "08:55", products: grocery([6, 4, 3, 6, 12]) },
  { id: "PL-1052", store: "Residencial Vista do Rio", neighborhood: "São Jorge", route: "Rota C", driver: "Márcio", repositor: "João Silva", owner: "Diego Alves", status: "conferida", time: "09:02", products: grocery([4, 2, 2, 4, 8]) },
  { id: "PL-1053", store: "Condomínio Solar dos Bosques", neighborhood: "Chapada", route: "Rota A", driver: "Júnior", repositor: "Pedro Oliveira", owner: "", status: "disponivel", time: "09:08", products: grocery([8, 6, 4, 6, 18]) },
  ...[
    "Residencial Acqua", "Condomínio Belle Vue", "Residencial Morada do Sol",
    "Condomínio Jardins de Manaus", "Residencial Ilha Bela", "Condomínio Portal das Flores",
    "Residencial Mirante do Parque", "Condomínio Villa Residence", "Residencial Terra Nova",
  ].map((store, i): Picklist => ({
    id: `PL-${1054 + i}`, store, neighborhood: ["Parque 10", "Flores", "Ponta Negra"][i % 3] ?? "",
    route: ["Rota A", "Rota B", "Rota C"][i % 3] ?? "", driver: ["Júnior", "Vitória", "Márcio"][i % 3] ?? "",
    repositor: ["João Silva", "Mariana Santos", "Pedro Oliveira"][i % 3] ?? "",
    owner: i < 3 ? "" : owners[i % owners.length] ?? "", status: i < 3 ? "disponivel" : i < 6 ? "separacao" : "pronta",
    time: "09:15", products: grocery([6, 4, 3, 6, 12]),
  })),
];
export const initialBoxes: Box[] = [
  { id: "CX-001", pickId: "PL-1048", status: "fechada", items: { arroz: 12, feijao: 8, cafe: 6 }, time: "09:12" },
  { id: "CX-002", pickId: "PL-1048", status: "aberta", items: { leite: 6 }, time: "09:18" },
  { id: "CX-003", pickId: "PL-1050", status: "coletada", items: { arroz: 8, feijao: 4, cafe: 4 }, time: "09:20" },
  { id: "CX-004", pickId: "PL-1050", status: "fechada", items: { leite: 8, agua: 16 }, time: "09:26" },
  { id: "CX-005", pickId: "PL-1051", status: "conferida", items: { arroz: 6, feijao: 4, cafe: 3 }, time: "09:30" },
  { id: "CX-006", pickId: "PL-1051", status: "conferindo", items: { leite: 6, agua: 12 }, time: "09:34" },
  { id: "CX-007", pickId: "PL-1052", status: "conferida", items: { arroz: 4, feijao: 2, cafe: 2, leite: 4, agua: 8 }, time: "09:40" },
  ...[0, 1, 2].map((i): Box => ({ id: `CX-${String(8 + i).padStart(3, "0")}`, pickId: `PL-${1057 + i}`, status: "aberta", items: { arroz: 6, feijao: 4, cafe: 3 }, time: "09:45" })),
  ...[0, 1, 2].flatMap((i): Box[] => [
    { id: `CX-${String(11 + i * 2).padStart(3, "0")}`, pickId: `PL-${1060 + i}`, status: i === 0 ? "transito" : i === 1 ? "entregue" : "fechada", items: { arroz: 6, feijao: 4, cafe: 3 }, time: "09:50" },
    { id: `CX-${String(12 + i * 2).padStart(3, "0")}`, pickId: `PL-${1060 + i}`, status: i === 0 ? "transito" : i === 1 ? "entregue" : "fechada", items: { leite: 6, agua: 12 }, time: "09:52" },
  ]),
];
export const initialIssues: Issue[] = [
  { id: "DV-021", pickId: "PL-1051", boxId: "CX-005", type: "Falta de produto", product: "Café tradicional 250 g", expected: 3, received: 2, author: "Mariana Santos", time: "10:24", note: "Caixa recebida com o lacre intacto. Uma unidade de café não foi encontrada na conferência.", resolved: false },
  { id: "DV-022", pickId: "PL-1051", boxId: "CX-006", type: "Avaria", product: "Leite integral 1 L", expected: 6, received: 5, author: "Mariana Santos", time: "10:28", note: "Uma embalagem de leite chegou amassada e com vazamento. Separada dos demais produtos.", resolved: false },
  { id: "DV-020", pickId: "PL-1052", boxId: "CX-007", type: "Falta de produto", product: "Água mineral 500 ml", expected: 8, received: 7, author: "João Silva", time: "09:55", note: "Diferença identificada durante a conferência.", resolved: true, resolution: "Reposição de uma unidade programada para a próxima rota." },
];
export const pickLabels: Record<PickStatus, string> = { disponivel: "Disponível", separacao: "Em separação", pronta: "Pronta para coleta", transporte: "Em transporte", conferida: "Conferida" };
export const boxLabels: Record<BoxStatus, string> = { aberta: "Em montagem", fechada: "Aguardando coleta", coletada: "Aguardando início do trajeto", transito: "Em trânsito", entregue: "Aguardando repositor", conferindo: "Fazendo checagem", conferida: "Concluído" };
