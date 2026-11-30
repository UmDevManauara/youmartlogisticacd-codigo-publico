/**
 * DADOS DEMONSTRATIVOS (mock) para a tela de Quebras e Sobras.
 *
 * Estrutura pensada para ser substituída no futuro por uma consulta ao banco
 * do Youmart Integração VM (visit_checkpoints.inventories). Nenhuma chamada de
 * rede é feita aqui — tudo é local e estático.
 */

export type StatusFacial =
  | "Com facial Youmart"
  | "Facial do condomínio"
  | "Empresas"
  | "Sem facial";

export type TipoLocal = "Condomínios" | "Empresas";

export type Metrica = "quebra" | "sobra" | "liquido";
export type BasePreco = "venda" | "custo";
export type Agrupamento = "Local" | "Tipo de local" | "Status facial";
export type OrdenarPor =
  | "Total do mês"
  | "Média diária"
  | "Impacto"
  | "Evolução"
  | "Nome do local";
export type BaseEvolucao = "Ciclo anterior" | "Média dos ciclos" | "Mês anterior";

export type Ciclo = {
  /** Data de fechamento do ciclo (ISO) */
  data: string;
  quebraVenda: number;
  quebraCusto: number;
  sobraVenda: number;
  sobraCusto: number;
};

export type ProdutoCiclo = {
  nome: string;
  categoria: string;
  quantidade: number;
  valorVenda: number;
  valorCusto: number;
};

export type Loja = {
  id: string;
  nome: string;
  tipo: TipoLocal;
  statusFacial: StatusFacial;
  /** Faturamento do mês (BRL) */
  faturamento: number;
  diasNoMes: number;
  /** 4 ciclos: [Ciclo -3, Ciclo -2, Ciclo -1, Mais recente] */
  ciclos: Ciclo[];
};

export const MES_REFERENCIA = "2026-09-01";

export const ATUALIZADO_EM = "14/09/2026 às 11:42";

const c = (
  data: string,
  quebraVenda: number,
  sobraVenda: number,
  fatorCusto = 0.62,
): Ciclo => ({
  data,
  quebraVenda,
  quebraCusto: Math.round(quebraVenda * fatorCusto * 100) / 100,
  sobraVenda,
  sobraCusto: Math.round(sobraVenda * fatorCusto * 100) / 100,
});

export const LOJAS: Loja[] = [
  {
    id: "acacias-1",
    nome: "Acácias Um",
    tipo: "Condomínios",
    statusFacial: "Com facial Youmart",
    faturamento: 48250.9,
    diasNoMes: 30,
    ciclos: [
      c("2026-08-24", 1180.4, 210.3),
      c("2026-08-31", 1342.75, 188.9),
      c("2026-09-07", 1521.6, 264.5),
      c("2026-09-13", 1398.25, 302.1),
    ],
  },
  {
    id: "alphaville-3",
    nome: "Alphaville Manaus 3",
    tipo: "Condomínios",
    statusFacial: "Facial do condomínio",
    faturamento: 41890.3,
    diasNoMes: 30,
    ciclos: [
      c("2026-08-24", 980.1, 176.4),
      c("2026-08-31", 1120.5, 240.8),
      c("2026-09-07", 1042.35, 198.6),
      c("2026-09-13", 1288.9, 176.2),
    ],
  },
  {
    id: "manauara-3",
    nome: "Manauara 3",
    tipo: "Empresas",
    statusFacial: "Empresas",
    faturamento: 62110.75,
    diasNoMes: 30,
    ciclos: [
      c("2026-08-24", 1410.2, 320.9),
      c("2026-08-31", 1288.4, 288.15),
      c("2026-09-07", 1602.8, 344.6),
      c("2026-09-13", 1740.5, 298.4),
    ],
  },
  {
    id: "reserva-morada",
    nome: "Reserva Morada",
    tipo: "Condomínios",
    statusFacial: "Com facial Youmart",
    faturamento: 33420.6,
    diasNoMes: 30,
    ciclos: [
      c("2026-08-24", 742.9, 140.2),
      c("2026-08-31", 688.3, 122.7),
      c("2026-09-07", 812.45, 168.9),
      c("2026-09-13", 764.1, 155.4),
    ],
  },
  {
    id: "easy-residence",
    nome: "Easy Residence",
    tipo: "Condomínios",
    statusFacial: "Sem facial",
    faturamento: 21980.4,
    diasNoMes: 30,
    ciclos: [
      c("2026-08-24", 604.8, 88.6),
      c("2026-08-31", 712.2, 96.4),
      c("2026-09-07", 668.9, 112.3),
      c("2026-09-13", 590.35, 104.8),
    ],
  },
  {
    id: "indt",
    nome: "INDT",
    tipo: "Empresas",
    statusFacial: "Empresas",
    faturamento: 57640.2,
    diasNoMes: 30,
    ciclos: [
      c("2026-08-24", 1288.6, 268.4),
      c("2026-08-31", 1402.9, 244.1),
      c("2026-09-07", 1194.5, 302.7),
      c("2026-09-13", 1520.8, 276.3),
    ],
  },
  {
    id: "sidia-darcy",
    nome: "SIDIA Darcy Vargas",
    tipo: "Empresas",
    statusFacial: "Empresas",
    faturamento: 69880.5,
    diasNoMes: 30,
    ciclos: [
      c("2026-08-24", 1602.4, 355.2),
      c("2026-08-31", 1744.8, 402.6),
      c("2026-09-07", 1688.9, 366.4),
      c("2026-09-13", 1912.35, 388.1),
    ],
  },
  {
    id: "vila-nova-aleixo",
    nome: "Vila Nova Aleixo",
    tipo: "Condomínios",
    statusFacial: "Facial do condomínio",
    faturamento: 28740.9,
    diasNoMes: 30,
    ciclos: [
      c("2026-08-24", 512.3, 78.4),
      c("2026-08-31", 588.7, 92.1),
      c("2026-09-07", 640.2, 86.5),
      c("2026-09-13", 702.6, 118.9),
    ],
  },
  {
    id: "ponta-negra-office",
    nome: "Ponta Negra Office",
    tipo: "Empresas",
    statusFacial: "Empresas",
    faturamento: 39560.1,
    diasNoMes: 30,
    ciclos: [
      c("2026-08-24", 888.4, 164.2),
      c("2026-08-31", 812.6, 152.8),
      c("2026-09-07", 934.7, 188.6),
      c("2026-09-13", 902.15, 172.4),
    ],
  },
  {
    id: "parque-das-laranjeiras",
    nome: "Parque das Laranjeiras",
    tipo: "Condomínios",
    statusFacial: "Sem facial",
    faturamento: 19240.7,
    diasNoMes: 30,
    ciclos: [
      c("2026-08-24", 446.9, 62.4),
      c("2026-08-31", 502.1, 70.8),
      c("2026-09-07", 468.3, 58.9),
      c("2026-09-13", 524.6, 82.5),
    ],
  },
  {
    id: "torre-adrianopolis",
    nome: "Torre Adrianópolis",
    tipo: "Condomínios",
    statusFacial: "Com facial Youmart",
    faturamento: 35870.25,
    diasNoMes: 30,
    ciclos: [
      c("2026-08-24", 704.2, 132.6),
      c("2026-08-31", 766.5, 148.2),
      c("2026-09-07", 690.9, 126.4),
      c("2026-09-13", 812.4, 164.7),
    ],
  },
  {
    id: "distrito-industrial",
    nome: "Distrito Industrial II",
    tipo: "Empresas",
    statusFacial: "Empresas",
    faturamento: 52430.8,
    diasNoMes: 30,
    ciclos: [
      c("2026-08-24", 1042.7, 232.5),
      c("2026-08-31", 1180.3, 208.9),
      c("2026-09-07", 1266.8, 254.2),
      c("2026-09-13", 1108.4, 240.6),
    ],
  },
  {
    id: "cidade-nova-hub",
    nome: "Cidade Nova Hub",
    tipo: "Empresas",
    statusFacial: "Sem facial",
    faturamento: 24660.45,
    diasNoMes: 30,
    ciclos: [
      c("2026-08-24", 388.6, 54.2),
      c("2026-08-31", 442.9, 66.8),
      c("2026-09-07", 508.4, 72.4),
      c("2026-09-13", 476.15, 68.9),
    ],
  },
  {
    id: "eldorado-club",
    nome: "Eldorado Club",
    tipo: "Condomínios",
    statusFacial: "Facial do condomínio",
    faturamento: 30120.6,
    diasNoMes: 30,
    ciclos: [
      c("2026-08-24", 622.4, 104.8),
      c("2026-08-31", 588.9, 96.2),
      c("2026-09-07", 712.6, 132.5),
      c("2026-09-13", 668.3, 118.4),
    ],
  },
];

const CATEGORIAS = [
  "Bebidas",
  "Snacks",
  "Doces",
  "Salgados",
  "Congelados",
  "Higiene",
  "Mercearia",
];

const PRODUTOS = [
  "Coca-Cola Lata 350ml",
  "Água Mineral 500ml",
  "Red Bull 250ml",
  "Bala Halls Menta",
  "Chocolate Lacta 90g",
  "Batata Ruffles 57g",
  "Sanduíche Natural Frango",
  "Iogurte Grego 100g",
  "Café Expresso Cápsula",
  "Pão de Queijo Congelado",
  "Barra de Cereal Nutry",
  "Suco Del Valle 290ml",
  "Trident Hortelã",
  "Amendoim Japonês 60g",
  "Energético Monster 473ml",
];

/** Gera de forma determinística o "Top 10 produtos" mock de um ciclo. */
export function topProdutosMock(lojaId: string, cicloIndex: number): ProdutoCiclo[] {
  let seed = 0;
  for (const ch of `${lojaId}-${cicloIndex}`) seed += ch.charCodeAt(0);
  return Array.from({ length: 10 }, (_, i) => {
    const n = (seed + i * 37) % PRODUTOS.length;
    const quantidade = ((seed + i * 13) % 18) + 2;
    const valorVenda = Math.round((quantidade * (4.5 + ((seed + i) % 9))) * 100) / 100;
    return {
      nome: PRODUTOS[n]!,
      categoria: CATEGORIAS[(n + i) % CATEGORIAS.length]!,
      quantidade,
      valorVenda,
      valorCusto: Math.round(valorVenda * 0.62 * 100) / 100,
    };
  }).sort((a, b) => b.valorVenda - a.valorVenda);
}
