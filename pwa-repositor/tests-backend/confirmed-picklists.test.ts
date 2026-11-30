import {describe,it,expect} from 'vitest';
import {mergeConfirmedRows,type ConfirmedRows} from '../../src/features/picklist-cd/confirmed-picklists';
import type {Demand} from '../../src/features/picklist-cd/picklist-row';
const row=(revision:number,released:boolean):Demand=>({id:1,location:{id:99,name:'Loja'},created_at:'2026-11-04T12:00:00Z',separate_status:'pending',operation:{id:'op',liberada:released,revisao:revision,etapa:'separacao',data_rota:'2026-11-04'}});
describe('confirmed picklist rendering',()=>{
  it('does not revert a confirmed release while an older list response arrives',()=>{
    const current=row(2,true);const pending:ConfirmedRows=new Map([[1,{row:current,at:1000}]]);
    expect(mergeConfirmedRows([row(1,false)],pending,2000)).toEqual([current]);
    expect(pending.size).toBe(1);
    expect(mergeConfirmedRows([current],pending,3000)).toEqual([current]);expect(pending.size).toBe(0);
  });
  it('keeps a newly created confirmed row until the full list observes it',()=>{
    const current=row(1,false);const pending:ConfirmedRows=new Map([[1,{row:current,at:1000}]]);
    expect(mergeConfirmedRows([],pending,2000)).toEqual([current]);
    expect(mergeConfirmedRows([],pending,122000)).toEqual([]);
  });
  it('accepts newer server changes instead of keeping a local acknowledgement forever',()=>{
    const pending:ConfirmedRows=new Map([[1,{row:row(2,true),at:1000}]]);
    expect(mergeConfirmedRows([row(3,false)],pending,2000)).toEqual([row(3,false)]);
    expect(pending.size).toBe(0);
  });
});
