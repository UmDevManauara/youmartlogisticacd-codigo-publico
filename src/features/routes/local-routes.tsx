import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Truck, UserRound } from "lucide-react";
import { WeeklyPlanner } from "./weekly-planner";
export function LocalRoutes() {
  return (
    <Tabs defaultValue="caminhao" className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Gestão de Rotas</h1>
        <p className="mt-1 text-sm text-muted-foreground">Organize as rotas por equipe.</p>
      </div>
      <TabsList className="h-auto rounded-2xl border bg-background p-1.5">
        <TabsTrigger value="caminhao" className="gap-2 rounded-xl px-4 py-2.5">
          <Truck className="size-4" />
          Caminhão
        </TabsTrigger>
        <TabsTrigger value="repositores" className="gap-2 rounded-xl px-4 py-2.5">
          <UserRound className="size-4" />
          Repositores
        </TabsTrigger>
      </TabsList>
      <TabsContent value="caminhao" className="mt-0">
        <WeeklyPlanner type="caminhao" />
      </TabsContent>
      <TabsContent value="repositores" className="mt-0">
        <WeeklyPlanner type="repositor" />
      </TabsContent>
    </Tabs>
  );
}
