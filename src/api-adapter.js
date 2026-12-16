// The two endpoints belong to the user's own chat service. Its existing model
// credentials, persona, memories, tools and chat database stay there.
export function createApiAdapter({baseUrl,serviceToken,includePush=false}={}) {
  const base=new URL(baseUrl);
  const loopback=['localhost','127.0.0.1','[::1]'].includes(base.hostname);
  if((base.protocol!=='https:' && !(base.protocol==='http:' && loopback)) ||
      base.username || base.password || base.search || base.hash) throw Error('Use a private HTTPS host or loopback');
  if(typeof serviceToken!=='string' || !serviceToken.trim()) throw Error('Missing host authorization');
  if(!base.pathname.endsWith('/')) base.pathname+='/';
  async function post(path,key,body,signal) {
    const timeout=AbortSignal.timeout(path==='prepare'?600000:20000);
    const response=await fetch(new URL(path,base),{
      method:'POST',redirect:'error',signal:signal?AbortSignal.any([timeout,signal]):timeout,
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+serviceToken,'Idempotency-Key':key},
      body:JSON.stringify(body)
    });
    if(!response.ok) throw Error('Chat adapter rejected '+path+' ('+response.status+')');
    return response.json();
  }
  return {
    async onPrepare(job,{target,signal}) {
      const result=await post('prepare',job.attemptId,{target,job},signal);
      if(result.skip===true) return 'skip';
      return result;
    },
    async saveOnce(message) {
      const receipt=await post('deliver',message.id,message);
      if(receipt.persisted===false && receipt.deferMinutes) return {deferMinutes:receipt.deferMinutes};
      return receipt.persisted===true;
    },
    ...(includePush?{async notify(notice) {
      return (await post('notify',notice.giftId,notice)).accepted===true;
    }}:{})
  };
}
