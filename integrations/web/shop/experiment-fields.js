export function fields(e){
 return e?.experimentId && ['A','B'].includes(e.variant)
   ? {experiment_id:e.experimentId,ab_variant:e.variant} : {};
}
export function shopFields(){
 const params=new URLSearchParams(location.search);
 const experimentId=params.get('experiment_id');
 if(!/^[a-f0-9-]{36}$/i.test(experimentId||'')||!/^([a-f0-9]{64})$/.test(params.get('experimentToken')||''))return {};
 return fields({experimentId,variant:params.get('ab_variant')});
}
