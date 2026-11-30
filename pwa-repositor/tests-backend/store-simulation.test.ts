import {describe,it,expect,vi,afterEach} from "vitest";
import {assertVmWrite,realVmLocation} from "../../src/lib/cd/vm-write-policy";
import {createSimulation,simulationPreview} from "../../src/lib/cd/simulation.server";
import {applySupply} from "../../src/lib/abastecimento-vm.server";
import {synchronize} from "../../src/lib/cd/sync.server";
import type {DemandPreview} from "../../src/lib/cd/vm-demand.server";
import type {SupabaseClient} from "@supabase/supabase-js";
const preview:DemandPreview={machineId:10,installationId:20,categoryId:30,planogramId:40,fingerprint:'a'.repeat(64),mode:'par',excluded:[],lines:[{id:101,productId:501,name:'Produto',par:10,balance:5,quantity:5,available:50}]};
afterEach(()=>vi.unstubAllGlobals());
describe('per-store simulation pilot',()=>{
  it('blocks every real store including Youmart CD and never replays simulations into VM',()=>{
    expect(realVmLocation(182548)).toBe(false);
    expect(realVmLocation('182548')).toBe(false);
    for(const id of [182548,'182548',1,999,'Youmart CD','']) expect(()=>assertVmWrite(id)).toThrow('bloqueada');
    expect(()=>assertVmWrite(182548,true)).toThrow('bloqueada');
  });
  it('creates a local request with immutable simulation identity without any HTTP write',async()=>{
    const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
    const rpc=vi.fn(async()=>({data:{id:8000000000000,operationId:'local',simulation:true,recovered:false},error:null}));
    const result=await createSimulation({rpc} as unknown as SupabaseClient,{requestId:crypto.randomUUID(),fingerprint:preview.fingerprint,lines:[{id:101,quantity:2}]},preview,{locationId:999,name:'Loja fixture',place:'Rua fixture'},'Mercadoria',{id:'gestor',name:'Gestor'});
    expect(result.simulation).toBe(true);
    expect(rpc).toHaveBeenCalledWith('cd_simulacao_criar',expect.objectContaining({p_detail:expect.objectContaining({location:{id:999,name:'Loja fixture'}}),p_dados:expect.objectContaining({simulation:true})}));
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('uses the simulated balance in later demand previews without altering the VM snapshot',async()=>{
    const q={select:()=>q,eq:async()=>({data:[{produto_id:501,quantidade:8}],error:null})};
    const p=await simulationPreview({from:()=>q} as unknown as SupabaseClient,999,preview);
    expect(p.lines[0]).toMatchObject({balance:8,quantity:2});
    expect(preview.lines[0]!.balance).toBe(5);
    expect(p.fingerprint).not.toBe(preview.fingerprint);
  });
  it.each(['999','182548'])('finishes a simulation in store %s exclusively through the local transaction, ignoring VM credentials',async(localId)=>{
    const rpc=vi.fn(async()=>({error:null}));
    const q={select:()=>q,eq:()=>q,single:async()=>({data:{local_id:localId,simulacao:true},error:null})};
    const fetcher=vi.fn();
    const result=await applySupply({from:()=>q,rpc} as unknown as SupabaseClient,{id:'op',vm_id:8000000000000,teste:false},{id:'user',name:'Repositor'},'real-token-not-used',fetcher);
    expect(result).toEqual({status:'done',simulation:true});
    expect(rpc).toHaveBeenCalledExactlyOnceWith('cd_simulacao_abastecer',{p_op:'op',p_user:'user',p_nome:'Repositor'});
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('blocks an old client finishing a real order from a different store before any VM job or HTTP call',async()=>{
    const rpc=vi.fn();const fetcher=vi.fn();
    const q={select:()=>q,eq:()=>q,single:async()=>({data:{local_id:'999',simulacao:false},error:null})};
    await expect(applySupply({from:()=>q,rpc} as unknown as SupabaseClient,{id:'op',vm_id:42,teste:false},{id:'u',name:'R'},'token',fetcher)).rejects.toThrow('bloqueada');
    expect(rpc).not.toHaveBeenCalled();expect(fetcher).not.toHaveBeenCalled();
  });
  it('simulates separation without creating a VM adapter, while refusing real separation outside the pilot',async()=>{
    const rpc=vi.fn(async()=>({data:{simulacao:true},error:null}));const makeVm=vi.fn();
    await synchronize({rpc} as never,{id:'op',simulacao:true,local_id:'999'} as never,'token',makeVm);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('cd_simulacao_sincronizar',{p_op:'op'});
    expect(makeVm).not.toHaveBeenCalled();
    await expect(synchronize({rpc} as never,{id:'real',simulacao:false,local_id:'999'} as never,'token',makeVm)).rejects.toThrow('bloqueada');
    expect(makeVm).not.toHaveBeenCalled();
  });
});
