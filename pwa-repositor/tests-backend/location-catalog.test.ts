import {describe,it,expect,vi} from "vitest";
import {syncLocationCatalog} from "../../src/lib/local-operation.server";
import type {SupabaseClient} from "@supabase/supabase-js";
describe('route location catalog',()=>{
  it('loads all distinct VM identities without overwriting local maps or addresses',async()=>{
    const upsert=vi.fn(async()=>({error:null}));
    const db={from:vi.fn(()=>({upsert}))};
    await syncLocationCatalog(db as unknown as SupabaseClient,[{locationId:182548,name:'Youmart CD'},{locationId:99,name:'Outra loja'},{locationId:99,name:'Outra instalação'}]);
    expect(db.from).toHaveBeenCalledWith('cd_locais');
    expect(upsert).toHaveBeenCalledExactlyOnceWith([{vm_location_id:182548,nome:'Youmart CD'},{vm_location_id:99,nome:'Outra loja'}],{onConflict:'vm_location_id',ignoreDuplicates:true});
  });
  it('refuses invalid identities instead of guessing a store by name',async()=>{
    const from=vi.fn();
    await expect(syncLocationCatalog({from} as unknown as SupabaseClient,[{locationId:NaN,name:'Youmart CD'}])).rejects.toThrow('inválido');
    expect(from).not.toHaveBeenCalled();
  });
});
