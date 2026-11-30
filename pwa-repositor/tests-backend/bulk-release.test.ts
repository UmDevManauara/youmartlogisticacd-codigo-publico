import {describe,it,expect,vi} from 'vitest';
import {releasePicklists,type ReleaseCommand} from '../../src/features/picklist-cd/bulk-release';
const items=[{id:1,location:{name:'Loja A'},operation:{id:'a',revisao:2,data_rota:'2026-11-04'}},{id:2,location:{name:'Loja B'},operation:{id:'b',revisao:3,data_rota:'2026-11-04'}}];
describe('bulk separation release',()=>{
  it('releases several registered orders using their own revisions, without changing dates or routes',async()=>{
    const call=vi.fn(async()=>({}));const commands=new Map<number,ReleaseCommand>();
    expect(await releasePicklists(items,'device',call,commands,'2026-11-04')).toEqual({completed:[1,2],error:null});
    expect(call).toHaveBeenCalledTimes(2);
    expect(call.mock.calls[0]).toEqual(['command',expect.objectContaining({operationId:'a',revision:2,action:'liberar',released:true})]);
    expect(call.mock.calls[1]).toEqual(['command',expect.objectContaining({operationId:'b',revision:3})]);
    expect(commands.get(1)).not.toHaveProperty('date');expect(commands.get(1)).not.toHaveProperty('route');
  });
  it('stops after failure and reuses the identical command body on explicit retry',async()=>{
    const commands=new Map<number,ReleaseCommand>();
    const call=vi.fn(async(_path:string,body:any)=>{if(body.operationId==='b') throw Error('Resposta perdida');return {};});
    const result=await releasePicklists(items,'device',call,commands,'2026-11-04');
    expect(result.completed).toEqual([1]);expect(result.error).toMatch('Loja B');
    const uncertain=structuredClone(commands.get(2));
    const retry=vi.fn(async()=>({}));
    await releasePicklists([{...items[1]!,operation:{...items[1]!.operation,revisao:99}}],'device',retry,commands,'2026-11-04');
    expect(retry).toHaveBeenCalledExactlyOnceWith('command',uncertain);
  });
  it('imports an unregistered order before releasing and never auto-retries a failed request',async()=>{
    const call=vi.fn(async(path:string)=>path==='import' ? {id:'imported'} : {});
    await releasePicklists([{id:3,location:{name:'Loja C'},operation:null}],'device',call,new Map(),'2026-11-04');
    expect(call.mock.calls.map(c=>c[0])).toEqual(['import','command']);
    const failed=vi.fn(async()=>{throw Error('Sem conexão');});
    const result=await releasePicklists(items,'device',failed,new Map(),'2026-11-04');
    expect(result.completed).toEqual([]);expect(failed).toHaveBeenCalledTimes(1);
  });
});
