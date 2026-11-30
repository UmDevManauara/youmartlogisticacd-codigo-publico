export type Demand = {
  simulation?: boolean;
  writeBlocked?: boolean;
  id: number;
  location: { id: number; name: string };
  supply_category?: { id: number; name: string };
  routes?: { id: number; name: string }[];
  created_at: string;
  separate_status: string;
  operation: {
    id: string;
    liberada: boolean;
    revisao: number;
    etapa: string;
    data_rota: string;
    rota?: string;
    rota_local_sessao?: string | null;
  } | null;
};
